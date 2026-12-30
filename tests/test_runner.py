import json
from copy import deepcopy

import pytest

from backend import analysis, data, runner


@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    monkeypatch.setenv("MODEL_CONTEXT", "4096")
    monkeypatch.setattr(
        analysis, "HTTPConnection", lambda *a, **kw: pytest.fail("network")
    )
    monkeypatch.setattr(data, "cases", lambda *a: pytest.fail("label access"))


def test_matched_requests(monkeypatch):
    incident = data.generate("checkout", 0)
    chunks = data.chunks()
    original = deepcopy((incident, chunks))
    requests = []

    def capture(request):
        requests.append(request)
        return analysis._fake(request)

    monkeypatch.setattr(analysis, "_ollama", capture)
    for arm in ("4b", "8b", "control"):
        trial = runner.execute(incident, chunks, arm, fake=False)
        assert trial["status"] == "done"
        assert trial["model"] == requests[-1].model == runner.TAGS[arm]
        assert trial["elapsed_ms"] >= 0
        assert trial["report"]["incident_id"] == incident["id"]
        assert requests[-1].observations == incident["observations"]
    small, large, control = requests
    assert small.model == control.model == "qwen3:4b-q4_K_M"
    assert large.model == "qwen3:8b-q4_K_M"
    assert small.documents and not control.documents
    assert small.prompt() == large.prompt()
    assert (
        small.payload()["options"]
        == large.payload()["options"]
        == control.payload()["options"]
    )
    assert original == (incident, chunks)


def test_fake_and_guard_are_distinct():
    incident = data.generate("checkout", 0)
    fake = runner.execute(incident, data.chunks(), "8b", fake=True)
    assert fake["model"] == "fake"
    assert fake["report"]["inspection"]["mode"] == "fake"
    guard = runner.execute(incident, [], "8b", fake=False)
    assert guard["status"] == "done"
    assert guard["report"]["status"] == "abstained"
    assert guard["report"]["inspection"]["mode"] == "guard"


@pytest.mark.parametrize(
    "code,status", [(502, "invalid"), (503, "invalid"), (504, "timeout")]
)
def test_failure_is_safe(monkeypatch, code, status):
    def fail(request):
        raise analysis.AnalysisError("excluded detail", code)

    monkeypatch.setattr(analysis, "_ollama", fail)
    trial = runner.execute(data.generate("checkout", 0), [], "control", False)
    assert trial["status"] == status
    assert trial["report"] is None
    if status == "invalid":
        assert trial["grade"]["verdict"] == "invalid"
    else:
        assert "grade" not in trial
        rule = trial["diagnostic"]["rule"]
        assert "model loading, prompt processing and generation" in rule
        assert "exact phase is unknown" in rule
        assert "No answer was graded" in rule
    assert "excluded detail" not in json.dumps(trial)


@pytest.mark.parametrize("fake", [True, False])
def test_arbitrary_tags_rejected(fake):
    with pytest.raises(ValueError):
        runner.execute({}, [], "custom", fake)


@pytest.mark.parametrize(
    "body,code",
    [
        ("{", "json"),
        ("{}", "field"),
        ("incomplete", "incomplete"),
        ("length", "incomplete"),
        ("citation", "citation"),
        ("status", "status"),
        ("bad envelope", "envelope"),
        ("offline", "unavailable"),
        ("timeout", "timeout"),
        ("secret", "json"),
    ],
)
def test_diagnostic(monkeypatch, body, code):
    from unittest.mock import Mock

    conn = Mock()
    monkeypatch.setattr(analysis, "HTTPConnection", lambda *a, **kw: conn)
    response = conn.getresponse.return_value
    response.status = {"offline": 503, "timeout": 504}.get(body, 200)
    if body in ("citation", "status"):
        candidate = analysis._gap(None)
        candidate.update(
            status="answered",
            reason="unknown" if body == "status" else None,
            classification_sources=["unknown"] if body == "citation" else [],
        )
        body = json.dumps(candidate)
    response.read.return_value = (
        b"bad envelope"
        if body == "bad envelope"
        else json.dumps(
            dict(
                done=body != "incomplete",
                done_reason="length" if body == "length" else "stop",
                response=body,
                eval_count=384,
                prompt_eval_count=750,
            )
        ).encode()
    )
    trial = runner.execute(data.generate("checkout", 0), data.chunks(), "4b", False)
    assert trial["report"] is None
    d = trial["diagnostic"]
    if body == "length":
        trace = trial["trace"]
        assert (
            trace["done_reason"] == "length"
            and trace["eval_count"] == trace["num_predict"]
        )
        assert trace["sections"] and trace["prompt_eval_count"] == 750
    assert d["code"] == code
    assert d["payload"] == json.loads(conn.request.call_args.args[2])
    if response.status != 200:
        response.read.assert_not_called()
        assert d["preview"] is None
    if body == "secret":
        assert d["redacted"] and not d["preview"]
    if body == "{":
        assert d["preview"] == "{"


@pytest.mark.parametrize("arm", ["4b", "8b", "control"])
def test_prompt_versions(monkeypatch, arm):
    incident = data.generate("checkout", 0)
    chunks = data.chunks()[:2]
    payloads = []

    def capture(request):
        payloads.append(request.payload())
        return analysis._fake(request)

    monkeypatch.setattr(analysis, "_ollama", capture)
    for args in ((), ("triage-v2",), ("triage-v3",)):
        trial = runner.execute(incident, chunks, arm, False, *args)
        assert trial["status"] == "done"
    default, baseline, clarified = payloads
    assert default == baseline
    assert baseline["prompt"].startswith("triage-v2.")
    source = "observation ID" if arm == "control" else "runbook chunk ID"
    suffix = (
        "\nIf status is answered, recommendation MUST be an object with nonempty "
        f"text and citations containing a matching {source}. Only abstained reports "
        "may have a null recommendation."
    )
    assert clarified == {**baseline, "prompt": baseline["prompt"] + suffix}
    with pytest.raises(ValueError, match="Unsupported prompt version"):
        runner.execute(incident, chunks, arm, False, "custom")

    budget = len(baseline["prompt"].encode()) + analysis.OUTPUT_CAP + 128
    monkeypatch.setenv("MODEL_CONTEXT", str(budget))
    guarded = runner.execute(incident, chunks, arm, False, "triage-v3")
    assert guarded["report"]["inspection"]["mode"] == "guard"
    assert "context budget" in guarded["report"]["reason"]
    assert len(payloads) == 3


@pytest.mark.parametrize("missing", [True, False])
def test_answer_requires_recommendation(monkeypatch, missing):
    def incomplete(request):
        candidate = analysis._fake(request)
        if missing:
            del candidate["recommendation"]
        else:
            candidate["recommendation"] = None
        return candidate

    monkeypatch.setattr(analysis, "_ollama", incomplete)
    trial = runner.execute(data.generate("checkout", 0), data.chunks(), "4b", False)
    assert trial["status"] == "invalid"
    assert ("Missing recommendation" if missing else "null recommendation") in trial[
        "diagnostic"
    ]["rule"]
