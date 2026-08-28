from __future__ import annotations

import asyncio
import base64
import json
import logging
from dataclasses import asdict, dataclass
from importlib.resources import files
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from playwright.async_api import (
    Browser,
    BrowserContext,
    Page,
    Response,
    async_playwright,
)
from playwright.async_api import (
    Error as PlaywrightError,
)
from playwright.async_api import (
    TimeoutError as PlaywrightTimeoutError,
)

from .detect import make_candidate
from .models import Candidate, CaptureResult

log = logging.getLogger("grab3d")
Strategy = Literal["auto", "network", "scene"]


@dataclass(slots=True)
class CaptureOptions:
    output: Path = Path("model.glb")
    strategy: Strategy = "auto"
    headed: bool = False
    timeout_ms: int = 60_000
    settle_ms: int = 10_000
    min_bytes: int = 1_024
    user_data_dir: Path | None = None
    user_agent: str | None = None
    exporter_url: str = "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/exporters/GLTFExporter.js"
    save_all: bool = False
    manifest: bool = True


def _validate_url(url: str) -> None:
    parsed = urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("URL must be an absolute http:// or https:// address")


async def _open_browser(playwright, options: CaptureOptions) -> tuple[Browser | None, BrowserContext]:
    launch = {"headless": not options.headed}
    if options.user_data_dir:
        if options.user_agent:
            launch["user_agent"] = options.user_agent
        context = await playwright.chromium.launch_persistent_context(
            str(options.user_data_dir), **launch
        )
        return None, context
    browser = await playwright.chromium.launch(**launch)
    context_args = {"accept_downloads": True}
    if options.user_agent:
        context_args["user_agent"] = options.user_agent
    return browser, await browser.new_context(**context_args)


async def _load(page: Page, url: str, options: CaptureOptions) -> None:
    await page.goto(url, wait_until="domcontentloaded", timeout=options.timeout_ms)
    try:
        await page.wait_for_load_state("networkidle", timeout=min(options.timeout_ms, 15_000))
    except PlaywrightTimeoutError:
        log.debug("networkidle was not reached; continuing")
    await page.wait_for_timeout(options.settle_ms)


def _output_for(candidate: Candidate, output: Path) -> Path:
    return output if output.suffix else output.with_suffix(candidate.extension)


def _write_manifest(result: CaptureResult) -> None:
    path = result.path.with_suffix(result.path.suffix + ".json")
    data = asdict(result)
    data["path"] = str(result.path)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


async def _network_capture(page: Page, url: str, options: CaptureOptions) -> tuple[Candidate | None, list[Candidate]]:
    candidates: list[Candidate] = []
    tasks: set[asyncio.Task] = set()

    async def inspect(response: Response) -> None:
        try:
            body = await response.body()
            candidate = make_candidate(
                response.url, response.headers.get("content-type", ""), body, options.min_bytes
            )
            if candidate:
                candidates.append(candidate)
                log.info("candidate %s (%s bytes)", candidate.url, candidate.size)
        except PlaywrightError as exc:
            log.debug("response skipped: %s", exc)

    def on_response(response: Response) -> None:
        task = asyncio.create_task(inspect(response))
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    page.on("response", on_response)
    await _load(page, url, options)
    if tasks:
        await asyncio.gather(*list(tasks), return_exceptions=True)
    candidates.sort(key=lambda item: item.score, reverse=True)
    return (candidates[0] if candidates else None), candidates


async def _scene_capture(page: Page, url: str, options: CaptureOptions) -> tuple[bytes | None, str | None]:
    await _load(page, url, options)
    source = files("grab3d").joinpath("exporter.js").read_text(encoding="utf-8")
    result = await page.evaluate(source, {"exporterUrl": options.exporter_url})
    if result.get("error"):
        return None, result["error"]
    return base64.b64decode(result["data"]), None


async def capture(url: str, options: CaptureOptions | None = None) -> CaptureResult:
    _validate_url(url)
    options = options or CaptureOptions()
    options.output = Path(options.output).expanduser().resolve()
    options.output.parent.mkdir(parents=True, exist_ok=True)
    warnings: list[str] = []

    async with async_playwright() as playwright:
        browser, context = await _open_browser(playwright, options)
        try:
            if options.strategy in {"auto", "network"}:
                page = await context.new_page()
                best, candidates = await _network_capture(page, url, options)
                await page.close()
                if best:
                    output = _output_for(best, options.output)
                    output.write_bytes(best.body)
                    if options.save_all:
                        folder = output.parent / f"{output.stem}_assets"
                        folder.mkdir(exist_ok=True)
                        for index, item in enumerate(candidates, 1):
                            (folder / f"{index:03d}{item.extension}").write_bytes(item.body)
                    result = CaptureResult(output, "network", best.url, best.size, len(candidates))
                    if options.manifest:
                        _write_manifest(result)
                    return result
                warnings.append("No model-like network response was found")
                if options.strategy == "network":
                    raise RuntimeError(warnings[-1])

            page = await context.new_page()
            body, error = await _scene_capture(page, url, options)
            await page.close()
            if body:
                output = options.output.with_suffix(".glb")
                output.write_bytes(body)
                result = CaptureResult(output, "scene", url, len(body), warnings=warnings)
                if options.manifest:
                    _write_manifest(result)
                return result
            warnings.append(error or "Scene extraction failed")
            raise RuntimeError("; ".join(warnings))
        finally:
            await context.close()
            if browser:
                await browser.close()
