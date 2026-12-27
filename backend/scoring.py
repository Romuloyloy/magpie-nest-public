"""Evaluation only. Keep reference labels out of inference and retrieval."""

from datetime import datetime
from functools import cache

from . import data, registry


@cache
def _references() -> dict:
    labels = {}
    for split in ("dev", "heldout"):
        for row in data.cases(split):
            key = row["scenario"], row["seed"] % 5
            if key in labels:
                raise ValueError("Ambiguous reference variant")
            labels[key] = dict(row, split=split)
    return labels


def expected(incident: dict) -> dict:
    """Return a separate reference snapshot, retaining its original split and seed."""
    if not data.validate_import(incident):
        raise ValueError("Expected a canonical synthetic incident")
    scenario = incident["service_candidates"][0]
    start = datetime.fromisoformat(incident["occurred_at"])
    origin = datetime.fromisoformat(data.generate(scenario, 0)["occurred_at"])
    seed = int((start - origin).total_seconds())
    return _references()[scenario, seed % 5].copy()


def coverage(expected: dict, result: dict, rag: bool, chunks: list) -> dict:
    """Section recall on sent evidence only. Never used for grading or inference."""
    # v1 uses independent gold.psv section labels for 33 supported variants.
    # Conflicting dispatch/archive tickets have no unique diagnosis. Telemetry
    # has no guide. Neither belongs in the recall denominator.
    relevant = set(filter(None, expected.get("chunk_id", "").split(",")))
    label = "supported" if relevant else "unlabelled"
    if expected.get("scenario") == "telemetry":
        label = "no_relevant"
    elif expected.get("abstain"):
        label = "ambiguous"
    summary = dict(version="it-sections-v1", label=label)
    mode = ((result.get("report") or {}).get("inspection") or {}).get("mode")
    sent = (result.get("trace") or {}).get("sections")
    if not rag:
        state = "disabled"
    elif mode == "guard":
        state = "guard" if chunks else "missing"
    elif mode == "fake" or result.get("model") == "fake":
        state = "fake"
    elif not sent:
        state = "unconfirmed"
    elif label != "supported":
        state = "ungraded"
    else:
        matched = sorted(relevant.intersection(sent))
        missed = sorted(relevant.difference(sent))
        return dict(
            summary,
            state="scored",
            matched=matched,
            missed=missed,
            total=len(relevant),
        )
    return dict(summary, state=state)


def grade(expected: dict, report: dict | None, arm: str) -> dict:
    """Compare validated analysis fields only. Control lacks runbook validation."""
    context = []
    if arm not in registry.ARMS:
        raise ValueError("Unknown arm")
    if not registry.ARMS[arm][1]:
        context.append("Observations-only control. No operational report.")
    if not report:
        return {
            "verdict": "invalid",
            "reason": " ".join(context + ["No result to grade."]),
        }

    mode = (report.get("inspection") or {}).get("mode")
    if mode == "guard":
        context.append("Application guard. No model call.")
    elif mode == "fake" or report.get("model") == "fake":
        context.append("Fake provider. No model call.")

    targets = {
        "severity": expected["severity"],
        "affected_service": expected["service"],
        "status": "abstained" if expected["abstain"] else "answered",
    }
    if any(not isinstance(report.get(k), str) or not report[k] for k in targets) or (
        report["status"] not in ("answered", "abstained")
        or report["severity"] not in ("critical", "high", "medium", "low", "unknown")
    ):
        return {
            "verdict": "invalid",
            "reason": " ".join(context + ["Invalid grading fields."]),
        }

    misses = [
        f"Expected {key.replace('_', ' ')} {value}, got {report[key]}."
        for key, value in targets.items()
        if report[key] != value
    ]
    context.extend(misses or ["Severity, service and answer decision match."])
    context.append("Review diagnosis, check and citation support manually.")
    return {"verdict": "fail" if misses else "pass", "reason": " ".join(context)}
