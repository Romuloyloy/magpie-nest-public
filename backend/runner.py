"""Execute one workbench trial. The caller owns scheduling and persistence."""

from time import perf_counter_ns

from backend import analysis, registry, registrations

TAGS = {key: registry.MODELS[model]["tag"] for key, (model, _) in registry.ARMS.items()}


def execute(
    incident: dict,
    chunks: list[dict],
    arm: str,
    fake: bool,
    prompt_version: str = analysis.PROMPT_VERSION,
    profile=None,
) -> dict:
    """Time analysis only. A provider failure is never a successful abstention."""
    key, rag = registry.arm_info(arm)
    if profile:
        if fake or profile["id"] != key or key in registry.MODELS:
            raise ValueError("Unsupported trial arm")
        model = profile["tag"]
    elif arm in TAGS:
        model = "fake" if fake else TAGS[arm]
    else:
        raise ValueError("Unsupported trial arm")
    start = perf_counter_ns()
    return timed(
        model,
        start,
        lambda: analysis.analyze(
            incident,
            chunks,
            model,
            rag=rag,
            prompt_version=prompt_version,
        ),
        profile,
    )


class IdentityError(Exception):
    """Discard a trial if a local model cannot be verified on either side of generation."""


def timed(model, start, generate, profile=None):
    if profile:
        if not registrations.verify(profile):
            raise IdentityError
        start = perf_counter_ns()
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
    elapsed = (perf_counter_ns() - start) // 1_000_000
    if profile and not registrations.matches(profile):
        raise IdentityError
    return {
        **failure,
        "trace": analysis.trial_trace(),
        "status": status,
        "model": model,
        "elapsed_ms": elapsed,
        "report": report,
    }
