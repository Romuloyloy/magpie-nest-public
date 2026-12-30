"""Workbench allowlist and local inventory. Discovery never loads or pulls a model."""

import json
import os
import re
from contextlib import closing
from http.client import HTTPConnection, HTTPException
from urllib.parse import urlsplit


def _profile(
    model_id,
    family,
    size,
    tag,
    experimental=False,
    *,
    download=None,
    placement=None,
    quantization="Q4_K_M",
    think=False,
):
    return {
        "id": model_id,
        "label": f"{family} {size}",
        "tag": tag,
        "family": family,
        "size": size,
        "quantization": quantization,
        "download": download,
        "placement": placement,
        "think": think,
        "source": f"https://ollama.com/library/{tag}",
        "license": "Apache-2.0",
        "experimental": experimental,
        "runtime": "Untested",
    }


MODELS = {
    "4b": _profile(
        "4b",
        "Qwen3",
        "4B",
        "qwen3:4b-q4_K_M",
        download="2.6 GB",
        placement="Start here for lower memory use.",
    ),
    "8b": _profile(
        "8b",
        "Qwen3",
        "8B",
        "qwen3:8b-q4_K_M",
        download="5.2 GB",
        placement="Allow extra memory for context.",
    ),
    "qwen35-4b": _profile(
        "qwen35-4b",
        "Qwen3.5",
        "4B",
        "qwen3.5:4b-q4_K_M",
        True,
        download="3.3 GB",
        placement="Allow extra memory for vision layers.",
    ),
    "ministral3-8b": _profile(
        "ministral3-8b",
        "Ministral 3",
        "8B",
        "ministral-3:8b-instruct-2512-q4_K_M",
        True,
        download="6 GB",
        placement="Tight on 8 GB VRAM. CPU offload possible.",
    ),
    "qwen35-9b": _profile(
        "qwen35-9b",
        "Qwen3.5",
        "9B",
        "qwen3.5:9b-q4_K_M",
        True,
        download="6.6 GB",
        placement="Tight on 8 GB VRAM. CPU offload possible.",
    ),
    "gemma4-12b": _profile(
        "gemma4-12b",
        "Gemma 4",
        "12B",
        "gemma4:12b-it-q4_K_M",
        True,
        download="8.0 GB",
        placement="Expect CPU offload on 8 GB VRAM.",
    ),
    "qwen3-14b": _profile(
        "qwen3-14b",
        "Qwen3",
        "14B",
        "qwen3:14b-q4_K_M",
        True,
        download="9.3 GB",
        placement="Expect CPU offload on 8 GB VRAM.",
    ),
    "gpt-oss-20b": _profile(
        "gpt-oss-20b",
        "GPT-OSS",
        "20B",
        "gpt-oss:20b",
        True,
        download="14 GB",
        quantization="MXFP4",
        think="low",
        placement="Sparse MoE. Substantial CPU offload on 8 GB VRAM.",
    ),
    "qwen35-27b": _profile(
        "qwen35-27b",
        "Qwen3.5",
        "27B",
        "qwen3.5:27b-q4_K_M",
        True,
        download="17 GB",
        placement="High memory demand. Avoid on 8 GB VRAM with a 16 GB container budget.",
    ),
}

THINK_BY_TAG = {p["tag"]: p["think"] for p in MODELS.values()}


# Reference checks are valid only for the exact local artifact originally measured.
REFERENCE = {
    "f38aa0c53da5f8c49d08c43a99df24ff53167fe68e24664a7777288e7656fdfe": (
        "gpt-oss-20b",
        "One local extraction smoke passed at 4096 context with low reasoning. Mixed placement by reported bytes.",
    ),
    "bdbd181c33f2ed1b31c972991882db3cf4d192569092138a7d29e973cd9debe8": (
        "qwen3-14b",
        "One local extraction smoke passed at 4096 context. About 60% GPU and 40% CPU by resident bytes.",
    ),
    "6114515d63c17436a7c0417d82820ac65ad643e2806c5a3c89cb62846436ed0b": (
        "gemma4-12b",
        "One local extraction smoke passed at 4096 context with CPU offload (32/49 main layers on GPU).",
    ),
    "56671c2ab9385f9cfcb404638e32cd62d88e3501d44822208363c010179a3c90": (
        "qwen35-9b",
        "One local extraction smoke passed at 4096 context. All model bytes on GPU.",
    ),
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


def arm(model_id: str, rag: bool, profiles=MODELS) -> str:
    if model_id not in profiles or not isinstance(rag, bool):
        raise ValueError("Unsupported trial configuration")
    if rag:
        return model_id
    return "control" if model_id == "4b" else f"{model_id}-plain"


ARMS = {arm(key, rag): (key, rag) for key in MODELS for rag in (True, False)}


def arm_info(arm):
    # Decode a frozen arm for retrieval and grading. This does not authorize inference.
    if arm in ARMS:
        return ARMS[arm]
    if re.fullmatch(r"local-[0-9a-f]{32}(?:-plain)?", arm):
        return arm.removesuffix("-plain"), not arm.endswith("-plain")
    raise ValueError("Unknown arm")


_MAX_BYTES = 256 * 1024


def connection(timeout):
    url = urlsplit(os.getenv("OLLAMA_URL", "http://ollama:11434"))
    if url.scheme != "http" or url.hostname not in {"ollama", "localhost"}:
        raise ValueError("Unsupported runtime")
    return closing(HTTPConnection(url.hostname, url.port or 11434, timeout=timeout))


def local_request(tag=None):
    try:
        with connection(2) as conn:
            if tag is None:
                conn.request("GET", "/api/tags")
                limit = _MAX_BYTES
            else:
                conn.request(
                    "POST",
                    "/api/show",
                    json.dumps({"model": tag}),
                    {"Content-Type": "application/json"},
                )
                limit = 2 * 1024 * 1024
            response = conn.getresponse()
            if response.status != 200:
                return None
            body = response.read(limit + 1)
            if len(body) > limit:
                return None
            return json.loads(body)
    except (HTTPException, OSError, ValueError, RecursionError):
        return None


def local_rows():
    payload = local_request()
    if not isinstance(payload, dict) or not isinstance(payload.get("models"), list):
        return None
    rows = payload["models"]
    if any(
        not isinstance(row, dict) or not isinstance(row.get("name"), str)
        for row in rows
    ):
        return None
    return rows


def _inventory():
    return curated_inventory(local_rows())


def curated_inventory(rows):
    if rows is None:
        return None
    allowed = {p["tag"].casefold(): p["tag"] for p in MODELS.values()}
    found = {}
    for row in rows:
        tag = allowed.get(row["name"].casefold())
        if not tag:
            continue
        digest = row.get("digest")
        if (
            row["name"] != tag
            or tag in found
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
    return curated_profiles(fake, inventory)


def curated_profiles(fake, inventory):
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
