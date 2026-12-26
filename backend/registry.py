"""Workbench allowlist and local inventory. Discovery never loads or pulls a model."""

import json
import os
import re
from contextlib import closing
from http.client import HTTPConnection, HTTPException
from urllib.parse import urlsplit


def _profile(model_id, family, size, tag, experimental=False):
    return {
        "id": model_id,
        "label": f"{family} {size}",
        "tag": tag,
        "family": family,
        "size": size,
        "quantization": "Q4_K_M",
        "source": f"https://ollama.com/library/{tag}",
        "license": "Apache-2.0",
        "experimental": experimental,
        "runtime": "Untested",
    }


MODELS = {
    "4b": _profile("4b", "Qwen3", "4B", "qwen3:4b-q4_K_M"),
    "8b": _profile("8b", "Qwen3", "8B", "qwen3:8b-q4_K_M"),
    "qwen35-4b": _profile("qwen35-4b", "Qwen3.5", "4B", "qwen3.5:4b-q4_K_M", True),
    "ministral3-8b": _profile(
        "ministral3-8b",
        "Ministral 3",
        "8B",
        "ministral-3:8b-instruct-2512-q4_K_M",
        True,
    ),
}


# Reference checks are valid only for the exact local artifact originally measured.
REFERENCE = {
    "d8b0f5e9760cd1682034f292d7ef72ec46f432149be0df7574bf2d6e92e38c04": (
        "qwen35-4b",
        "One checkout test on an 8 GB GPU at 4096 context: 100% GPU, 45.48 s cold.",
    ),
    "1922accd5827ebe6829e536369195db25eaf664528dc66206d646ea3bb386b71": (
        "ministral3-8b",
        "One checkout test on an 8 GB GPU at 4096 context: 94% GPU / 6% CPU, 10.29 s cold.",
    ),
    "2bfd38a7daaf4b1037efe517ccb73d1a3bbd4822cf89f1a82be1569050a114e0": (
        "4b",
        "Qwen3 baseline. See the saved evaluation for earlier comparisons.",
    ),
    "500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41": (
        "8b",
        "Qwen3 baseline. See the saved evaluation for earlier comparisons.",
    ),
}


def arm(model_id: str, rag: bool) -> str:
    if model_id not in MODELS or not isinstance(rag, bool):
        raise ValueError("Unsupported trial configuration")
    if rag:
        return model_id
    return "control" if model_id == "4b" else f"{model_id}-plain"


ARMS = {arm(key, rag): (key, rag) for key in MODELS for rag in (True, False)}
_MAX_BYTES = 256 * 1024


def _inventory():
    try:
        url = urlsplit(os.getenv("OLLAMA_URL", "http://ollama:11434"))
        if url.scheme != "http" or url.hostname not in {"ollama", "localhost"}:
            return None
        with closing(
            HTTPConnection(url.hostname, url.port or 11434, timeout=2)
        ) as conn:
            conn.request("GET", "/api/tags")
            response = conn.getresponse()
            if response.status != 200:
                return None
            body = response.read(_MAX_BYTES + 1)
            if len(body) > _MAX_BYTES:
                return None
            payload = json.loads(body)
    except (HTTPException, OSError, ValueError, RecursionError):
        return None
    if not isinstance(payload, dict) or not isinstance(payload.get("models"), list):
        return None
    allowed = {profile["tag"] for profile in MODELS.values()}
    found = {}
    for row in payload["models"]:
        if not isinstance(row, dict) or not isinstance(row.get("name"), str):
            return None
        tag = row["name"]
        if tag not in allowed:
            continue
        digest = row.get("digest")
        if (
            tag in found
            or row.get("remote_host")
            or row.get("remote_model")
            or not isinstance(digest, str)
            or not re.fullmatch(r"(?:sha256:)?[a-f0-9]{64}", digest)
        ):
            found[tag] = None
        else:
            found[tag] = digest
    return found


def catalog(fake: bool) -> list[dict]:
    inventory = None if fake else _inventory()
    result = []
    for profile in MODELS.values():
        tag = profile["tag"]
        digest = (inventory or {}).get(tag)
        status = "fake" if fake else "unknown"
        if inventory is not None:
            if tag not in inventory:
                status = "missing"
            elif digest:
                status = "installed"
        row = dict(profile, status=status, digest=digest)
        reference = REFERENCE.get((digest or "").removeprefix("sha256:"))
        if reference and reference[0] == profile["id"]:
            row["runtime"] = reference[1]
        result.append(row)
    return result
