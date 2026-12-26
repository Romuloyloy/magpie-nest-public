"""Execute one workbench trial. The caller owns scheduling and persistence."""

from time import perf_counter_ns

from backend import analysis, registry

TAGS = {key: registry.MODELS[model]["tag"] for key, (model, _) in registry.ARMS.items()}


def execute(
    incident: dict,
    chunks: list[dict],
    arm: str,
    fake: bool,
    prompt_version: str = analysis.PROMPT_VERSION,
) -> dict:
    """Time analysis only. A provider failure is never a successful abstention."""
    if arm not in TAGS:
        raise ValueError("Unsupported trial arm")
    model = "fake" if fake else TAGS[arm]
    start = perf_counter_ns()
    return timed(
        model,
        start,
        lambda: analysis.analyze(
            incident,
            chunks,
            model,
            rag=registry.ARMS[arm][1],
            prompt_version=prompt_version,
        ),
    )


def timed(model, start, generate):
    failure = {}
    try:
        report = generate()
        status = "done"
    except analysis.AnalysisError as error:
        status = "timeout" if error.status == 504 else "invalid"
        failure["diagnostic"] = analysis.failure_detail(error.status)
        report = None
        if status == "invalid":
            reason = (
                "Response failed validation. No answer was accepted."
                if error.status == 502
                else "Local model or configuration unavailable. Check the installed tag."
            )
            failure["grade"] = {"verdict": "invalid", "reason": reason}
    return {
        **failure,
        "trace": analysis.trial_trace(),
        "status": status,
        "model": model,
        "elapsed_ms": (perf_counter_ns() - start) // 1_000_000,
        "report": report,
    }
