"""Fixed-input benchmarks. Only the source text enters generation."""

import os
from time import perf_counter_ns
from dataclasses import dataclass

from . import analysis, extraction, grounded, runner, registry

from .skills import SKILLS

SUITES = {"extraction": extraction, "grounded": grounded, **SKILLS}


def custom_case(key, fields):
    """Resolve one local input. Never interpolate expected fields into the source."""
    if key in SKILLS:
        raise ValueError
    limits = {
        "extraction": {"note": 1200},
        "grounded": {"a": 600, "b": 600, "question": 240},
    }[key]
    if fields.keys() - {"expected"} != limits.keys():
        raise ValueError
    for name, limit in limits.items():
        value = fields[name]
        if (
            not isinstance(value, str)
            or not value
            or len(value) > limit
            or not value.isprintable()
            or value.strip() != value
        ):
            raise ValueError
    if key == "extraction":
        text = fields["note"]
    else:
        text = f"[A] {fields['a']}\n[B] {fields['b']}\nQuestion: {fields['question']}"
    if len(text.encode()) > 2400:
        raise ValueError
    if "expected" in fields:
        expected = fields["expected"]
        SUITES[key].validate(expected, text)
        if key == "grounded" and expected["answer"] is not None:
            if not grounded.contains_phrase(
                fields[expected["citation"].lower()], expected["answer"]
            ):
                raise ValueError
    return dict(
        id="custom",
        scenario=key,
        seed=0,
        title=f"Custom case / {SUITES[key].LABEL}",
        input=text,
    )


def catalog():
    return [
        dict(
            id=key,
            label=s.LABEL,
            version=s.VERSION,
            cases=[
                dict(id=slug, scenario=key, seed=0, title=c["title"], input=c["input"])
                for slug, c in s.CASES.items()
            ],
        )
        for key, s in SUITES.items()
    ]


@dataclass
class Direct:
    body: dict
    timeout: int = 120
    documents: tuple = ()

    def payload(self):
        return self.body


def generate(suite, text, model):
    analysis.reset_trace()
    try:
        ctx = int(os.getenv("MODEL_CONTEXT", "4096"))
        if ctx <= 0:
            raise ValueError
    except ValueError:
        raise analysis.AnalysisError("invalid_provider_configuration", 503) from None
    prompt = suite.prompt(text)
    analysis._trace.set(dict(num_ctx=ctx, num_predict=analysis.OUTPUT_CAP))
    if len(prompt.encode()) > ctx - analysis.OUTPUT_CAP - 128:
        analysis._rule.set(
            (
                "preflight",
                "budget",
                "The input exceeds the application budget. No inference was attempted.",
            )
        )
        raise analysis.AnalysisError("budget", 502)
    fake = model == "fake"
    request = Direct(analysis.payload(model, ctx, prompt, suite.SCHEMA))
    value = suite.fake(text) if fake else analysis._ollama(request)
    try:
        suite.validate(value, text)
    except ValueError as exc:
        analysis._rule.set(("validation", "schema", str(exc)))
        raise analysis.AnalysisError("invalid_model_output", 502) from None
    return dict(
        status="abstained"
        if suite is grounded and value["answer"] is None
        else "answered",
        output=value,
        inspection=dict(
            mode="fake" if fake else "ollama", payload=None if fake else request.body
        ),
    )


def execute(suite, trial, profile=None):
    model = trial["model"]
    key = trial["arm"].removesuffix("-direct")
    if profile:
        if profile["id"] != key or model != profile["tag"] or key in registry.MODELS:
            raise ValueError("Unsupported model")
    elif model != "fake" and registry.MODELS[key]["tag"] != model:
        raise ValueError("Unsupported model")
    result = runner.timed(
        model,
        perf_counter_ns(),
        lambda: generate(suite, trial["incident"]["input"], model),
        profile,
    )
    if trial["incident"].get("id") == "custom" and result.get("diagnostic"):
        result["diagnostic"].update(preview=None, redacted=True, truncated=False)
    if result["report"] and trial["expected"] is None:
        result["grade"] = dict(
            verdict="ungraded",
            reason="No expected output was supplied. Only format was checked.",
        )
    elif result["report"]:
        reason = suite.score(result["report"]["output"], trial["expected"])
        result["grade"] = dict(
            verdict="fail" if reason else "pass",
            reason=reason or "All required values match.",
        )
    return result
