from __future__ import annotations

import argparse
import asyncio
import logging
import sys
from pathlib import Path

from .capture import CaptureOptions, capture


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="从网页 3D 预览中捕获 glTF/GLB 模型")
    parser.add_argument("url", help="包含 3D 预览的 http(s) URL")
    parser.add_argument("-o", "--output", type=Path, default=Path("model.glb"), help="输出路径")
    parser.add_argument("--strategy", choices=("auto", "network", "scene"), default="auto")
    parser.add_argument("--headed", action="store_true", help="显示浏览器，便于登录或调试")
    parser.add_argument("--timeout", type=float, default=60, help="页面超时秒数")
    parser.add_argument("--settle", type=float, default=10, help="页面加载后额外等待秒数")
    parser.add_argument("--min-bytes", type=int, default=1024, help="候选响应最小字节数")
    parser.add_argument("--user-data-dir", type=Path, help="持久化 Chromium 用户目录（可保留登录）")
    parser.add_argument("--user-agent", help="自定义 User-Agent")
    parser.add_argument("--save-all", action="store_true", help="同时保存所有候选资源")
    parser.add_argument("--no-manifest", action="store_true", help="不生成捕获元数据 JSON")
    parser.add_argument("-v", "--verbose", action="store_true")
    return parser


async def _run(args: argparse.Namespace) -> int:
    options = CaptureOptions(
        output=args.output,
        strategy=args.strategy,
        headed=args.headed,
        timeout_ms=max(1, int(args.timeout * 1000)),
        settle_ms=max(0, int(args.settle * 1000)),
        min_bytes=max(1, args.min_bytes),
        user_data_dir=args.user_data_dir,
        user_agent=args.user_agent,
        save_all=args.save_all,
        manifest=not args.no_manifest,
    )
    try:
        result = await capture(args.url, options)
    except (ValueError, RuntimeError) as exc:
        logging.getLogger("grab3d").error("捕获失败：%s", exc)
        return 1
    print(f"完成: {result.path} ({result.size:,} bytes, strategy={result.strategy})")
    return 0


def main() -> None:
    args = build_parser().parse_args()
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(levelname)s %(message)s",
    )
    raise SystemExit(asyncio.run(_run(args)))


if __name__ == "__main__":
    main()

