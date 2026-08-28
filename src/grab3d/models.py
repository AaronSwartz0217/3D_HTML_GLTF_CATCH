from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path


@dataclass(slots=True)
class Candidate:
    url: str
    content_type: str
    body: bytes
    extension: str
    score: int

    @property
    def size(self) -> int:
        return len(self.body)


@dataclass(slots=True)
class CaptureResult:
    path: Path
    strategy: str
    source_url: str | None
    size: int
    candidates_seen: int = 0
    warnings: list[str] = field(default_factory=list)

