"""Opt-in profiles pinned to the manifest of a local Ollama model."""

import hashlib
import re
from collections import Counter
from uuid import uuid4

from fastapi import HTTPException

from . import registry, storage

POLICY = "local-v1"
LOCAL_ID = re.compile(r"local-[0-9a-f]{32}")
PART = r"[a-z0-9][a-z0-9._-]{0,47}"
TAG = re.compile(f"{PART}:{PART}")
DIGEST = re.compile("[0-9a-f]{64}")
RESERVED = {p["tag"].casefold() for p in registry.MODELS.values()}


def saved():
    with storage.connect() as db:
        return db.execute(
            "SELECT id, tag, digest, policy FROM registered_models ORDER BY sequence"
        ).fetchall()


def canonical(tag):
    return bool(
        TAG.fullmatch(tag)
        and ".." not in tag
        and tag not in RESERVED
        and not any(s in tag for s in ("cloud", "remote", "gpt-oss", "gptoss", "embed"))
    )


def local(row):
    return not any(
        row.get(k) for k in ("remote_host", "remote_model", "remote", "cloud")
    )


def digest_of(row):
    digest = row.get("digest")
    return digest.removeprefix("sha256:") if isinstance(digest, str) else ""


def inventory(rows):
    """An ambiguous name or artifact is never a selectable identity."""
    if rows is None:
        return None
    counts = Counter(digest_of(row).casefold() for row in rows)
    result = {}
    for row in rows:
        name = row["name"]
        key = name.casefold()
        digest = digest_of(row)
        if (
            key in result
            or not canonical(name)
            or row.get("model") != name
            or not local(row)
            or not DIGEST.fullmatch(digest)
            or counts[digest] != 1
            or digest in registry.REFERENCE
        ):
            result[key] = None
        else:
            result[key] = digest
    return result


def candidates(records):
    found = inventory(registry.local_rows())
    if found is None:
        raise HTTPException(
            503, "Cannot verify installed models. Check Ollama and retry."
        )
    tags = {r[1] for r in records}
    digests = {r[2] for r in records}
    choices = [
        dict(
            tag=tag,
            digest=digest,
            candidate=hashlib.sha256(f"{tag}:{digest}".encode()).hexdigest(),
        )
        for tag, digest in sorted(found.items())
        if digest and tag not in tags and digest not in digests
    ]
    return dict(candidates=choices[:32], limited=len(choices) > 32)


def profile(record, found):
    key, tag, digest, policy = record
    status = "unknown"
    if policy == POLICY and found is not None:
        if tag not in found:
            status = "missing"
        elif found[tag]:
            status = "installed" if found[tag] == digest else "changed"
    return dict(
        id=key,
        label=tag,
        tag=tag,
        digest=digest,
        policy=policy,
        registered=True,
        status=status,
        think=False,
        family="Local",
        size="Unknown",
        license="Unknown",
        quantization="Unknown",
        source="",
        download="Unmanaged",
        placement="Unknown hardware requirements. Verify resources before running.",
        experimental=True,
        runtime="Untested",
    )


def catalog(fake):
    records = [] if fake else saved()
    if not records:
        return registry.catalog(fake)
    rows = registry.local_rows()
    found = inventory(rows)
    return registry.curated_profiles(False, registry.curated_inventory(rows)) + [
        profile(record, found) for record in records
    ]


def accepts_input(template):
    """Heuristic for common output expressions, not proof of template behavior."""
    if len(template) > 65536:
        return False
    template = re.sub(r"{#.*?#}|{{-?\s*/\*.*?\*/\s*-?}}", "", template, flags=re.S)
    loop = False
    go_blocks = []
    for kind, body in re.findall(r"{([{%])([^{}]{1,2048}?)(?:}}|%})", template):
        if kind == "%":
            if re.match(r"-?\s*for\s+message\s+in\s+messages\b", body):
                loop = True
            elif re.match(r"-?\s*endfor\b", body):
                loop = False
            continue
        # Ignore literal text in concatenated output expressions.
        # Normalize Jinja key access only outside string literals.
        expr = re.sub(
            r"""'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\[\s*(?:'content'|"content")\s*\]""",
            lambda m: ".content" if m[0].startswith("[") else " ",
            body,
        )
        action = expr.strip("- \t\n")
        if re.match(r"(?:range|if|with|define|block)\b", action):
            # A range alone may print only roles. Track its message binding.
            match = re.match(
                r"range\s+(?:(?:\$\w+\s*,\s*)?(\$\w+)\s*:=\s*)?\$?\.Messages\b", action
            )
            go_blocks.append((match.group(1) or "") if match else None)
            continue
        if action == "end":
            if go_blocks:
                go_blocks.pop()
            continue
        # Go assignments do not emit text. Accept only direct Go outputs
        # and common Jinja concatenations with an optional trim filter.
        if re.fullmatch(r"\$?\.Prompt", action):
            return True
        if re.search(r":=|=|\|(?!\s*trim\b)", action):
            continue
        content = re.fullmatch(r"(\$\w+)?\.Content", action)
        if content and (content.group(1) or "") in go_blocks:
            return True
        if re.search(
            r"(?<![\w.])(?:prompt|messages\[-?\d+\]\.content)\b",
            expr,
        ):
            return True
        if loop and re.search(r"(?<![\w.])message\.content\b", expr):
            return True
    return False


def compatible(info):
    if not isinstance(info, dict) or not local(info):
        return False
    caps = info.get("capabilities")
    template = info.get("template")
    details = info.get("details")
    metadata = info.get("model_info")
    if not isinstance(details, dict) or not isinstance(metadata, dict):
        return False
    family = details.get("family")
    architecture = metadata.get("general.architecture")
    return (
        isinstance(caps, list)
        and "completion" in caps
        and all(
            c in ("completion", "tools", "thinking", "vision", "insert") for c in caps
        )
        and isinstance(template, str)
        and accepts_input(template)
        and not info.get("system")
        and not info.get("messages")
        and all(
            isinstance(s, str)
            and s.strip()
            and not re.search("gpt[-_]?oss|embed|bert|remote|cloud", s, re.I)
            for s in (family, architecture)
        )
    )


def matches(p):
    found = inventory(registry.local_rows())
    return (
        found is not None and bool(p["digest"]) and found.get(p["tag"]) == p["digest"]
    )


def verify(p):
    # Resolve from the server inventory before show, then check for replacement.
    return (
        p["policy"] == POLICY
        and matches(p)
        and compatible(registry.local_request(p["tag"]))
        and matches(p)
    )


def register(token):
    records = saved()
    if len(records) >= 8:
        raise HTTPException(
            409, "Up to eight local profiles are supported. Unregister one first."
        )
    choice = next(
        (c for c in candidates(records)["candidates"] if c["candidate"] == token), None
    )
    if not choice:
        raise HTTPException(
            409, "Model changed or already registered. Refresh and select again."
        )
    tag, digest = choice["tag"], choice["digest"]
    record = ("local-" + uuid4().hex, tag, digest, POLICY)
    if not compatible(registry.local_request(tag)):
        raise HTTPException(
            422,
            "Cannot verify local text generation, template or compatible settings. Choose another model.",
        )
    found = inventory(registry.local_rows())
    if not found or found.get(tag) != digest:
        raise HTTPException(
            409, "Model changed during verification. Refresh and retry."
        )
    with storage.connect() as db:
        db.execute(
            "INSERT INTO registered_models(id,tag,digest,policy) VALUES (%s,%s,%s,%s)",
            record,
        )
    return profile(record, found)


def unregister(key):
    if LOCAL_ID.fullmatch(key):
        with storage.connect() as db:
            if db.execute("DELETE FROM registered_models WHERE id=%s", (key,)).rowcount:
                return {"deleted": True}
    raise HTTPException(404, "Registration missing. Refresh Models.")
