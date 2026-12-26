"""Versioned fictional incidents and runbooks. Labels are loaded only by cases()."""

import csv
import json
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VERSION = "v1"
MAX_SEED = 2_147_483_647
_EPOCH = datetime(2025, 1, 1, tzinfo=timezone.utc)


def _read(name: str) -> list[dict]:
    with (ROOT / "fixtures" / name).open(encoding="utf-8", newline="") as source:
        return list(csv.DictReader(source, delimiter="|"))


_TEMPLATES = {
    (row["scenario"], int(row["variant"])): row for row in _read("templates.psv")
}
SCENARIOS = list(dict.fromkeys(name for name, _ in _TEMPLATES))


def _stamp(at: datetime) -> str:
    return at.isoformat().replace("+00:00", "Z")


def generate(scenario: str, seed: int) -> dict:
    """A seed selects a variant, timeline and bounded metric variation."""
    if scenario not in SCENARIOS or type(seed) is not int or not 0 <= seed <= MAX_SEED:
        raise ValueError("Invalid scenario or seed")
    row = _TEMPLATES[scenario, seed % 5]
    key = sha256(f"{VERSION}:{scenario}:{seed}".encode()).hexdigest()[:16]
    start = _EPOCH + timedelta(seconds=seed)
    observations = []
    for index, kind in enumerate(("event", "metric", "log", "ticket")):
        item = {
            "id": f"O{key}{index}",
            "at": _stamp(start + timedelta(seconds=index * 30)),
            "service": scenario,
            "kind": kind,
        }
        if kind == "metric":
            name, unit = row["metric"], row["unit"]
            value = int(row["value"])
            if value >= 10 and unit != "percent":
                value += (seed // 5) % 5
            item.update(name=name, value=value, unit=unit)
            item["text"] = f"{name.replace('_', ' ')} measured {value} {unit}."
        else:
            item["text"] = row[kind]
        observations.append(item)
    return {
        "id": f"I{key}",
        "occurred_at": _stamp(start),
        "service_candidates": [scenario],
        "observations": observations,
    }


def validate_import(incident: dict) -> bool:
    """Recover the seed from the timeline and accept only the canonical fixture."""
    try:
        start = datetime.fromisoformat(incident["occurred_at"])
        seed = int((start - _EPOCH).total_seconds())
        expected = generate(incident["service_candidates"][0], seed)
        return json.dumps(incident, sort_keys=True, allow_nan=False) == json.dumps(
            expected, sort_keys=True
        )
    except (KeyError, IndexError, TypeError, ValueError, OverflowError):
        return False


def chunks() -> list[dict]:
    """Parse one section per heading. Bind the revision to normalized book text."""
    book = (ROOT / "runbooks" / "operations.md").read_text(encoding="utf-8")
    revision = sha256(book.encode()).hexdigest()[:16]
    result = []
    for chapter in book.removeprefix("# ").split("\n# "):
        service, *sections = chapter.strip().split("\n## ")
        service = service.strip().lower()
        for section in sections:
            title, text = section.split("\n", 1)
            code, heading = title.split(" ", 1)
            result.append(
                {
                    "id": code,
                    "runbook_id": f"book-{service}",
                    "revision": revision,
                    "service": service,
                    "heading": heading,
                    "text": text.strip(),
                }
            )
    return result


def cases(split: str) -> list[dict]:
    """Evaluation only. Never join expected labels into a model request."""
    if split not in ("dev", "heldout"):
        raise ValueError("Unknown evaluation split")
    selected = []
    for row in _read("gold.psv"):
        if row.pop("split") == split:
            row["seed"] = int(row["seed"])
            row["abstain"] = {"yes": True, "no": False}[row["abstain"]]
            selected.append(row)
    return selected


def templates():
    """Expose only the generator's input columns, never scoring data."""
    return [
        dict(
            scenario=s,
            variant=v,
            value=int(row["value"]),
            **{key: row[key] for key in ("event", "metric", "unit", "log", "ticket")},
        )
        for (s, v), row in _TEMPLATES.items()
    ]


def case_suites():
    entries = [
        dict(
            id=f"{c['scenario']}-{c['seed'] % 5}",
            scenario=c["scenario"],
            seed=c["seed"],
            split=split,
        )
        for split in ("dev", "heldout")
        for c in cases(split)
    ]
    return [dict(id="it-triage", label="IT incident triage", cases=entries)]
