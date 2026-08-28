from __future__ import annotations

import re
from urllib.parse import urlsplit

from .models import Candidate

MODEL_SUFFIXES = {".glb", ".gltf", ".obj", ".fbx", ".stl", ".ply", ".bin"}
MODEL_MIMES = {
    "model/gltf-binary": ".glb",
    "model/gltf+json": ".gltf",
    "model/obj": ".obj",
    "model/stl": ".stl",
    "application/json": ".gltf",
}


def suffix_from_url(url: str) -> str:
    path = urlsplit(url).path.lower()
    for suffix in MODEL_SUFFIXES:
        if path.endswith(suffix):
            return suffix
    return ""


def sniff_extension(body: bytes, url: str, content_type: str) -> str | None:
    if body[:4] == b"glTF":
        return ".glb"
    stripped = body.lstrip()
    if stripped.startswith(b"{") and b'"asset"' in stripped[:4096] and b'"version"' in stripped[:4096]:
        return ".gltf"
    suffix = suffix_from_url(url)
    if suffix:
        return suffix
    mime = content_type.split(";", 1)[0].strip().lower()
    return MODEL_MIMES.get(mime)


def make_candidate(url: str, content_type: str, body: bytes, min_bytes: int) -> Candidate | None:
    extension = sniff_extension(body, url, content_type)
    if not extension or len(body) < min_bytes:
        return None
    score = len(body)
    if extension in {".glb", ".gltf"}:
        score += 100_000_000
    if body[:4] == b"glTF":
        score += 200_000_000
    if re.search(r"(?:model|mesh|scene|asset|tripo)", url, re.IGNORECASE):
        score += 10_000_000
    return Candidate(url, content_type, body, extension, score)
