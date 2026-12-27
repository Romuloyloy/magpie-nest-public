from copy import deepcopy

import pytest

from backend import analysis, registry, tasks


@pytest.mark.parametrize("suite", list(tasks.SUITES.values()))
def test_direct_request(monkeypatch, suite):
    monkeypatch.setenv("MODEL_CONTEXT", "4096")
    fixture = next(iter(suite.CASES.values()))
    trial = dict(
        model=registry.MODELS["4b"]["tag"],
        arm="4b-direct",
        incident=dict(input=fixture["input"]),
        expected=deepcopy(fixture["expected"]),
    )
    seen = []

    def send(request):
        seen.append(request.payload())
        return fixture["expected"]

    monkeypatch.setattr(analysis, "_ollama", send)
    result = tasks.execute(suite, trial)
    assert result["grade"]["verdict"] == "pass"
    assert result["report"]["inspection"]["payload"] == seen[0]
    trial["expected"] = {key: None for key in trial["expected"]}
    assert tasks.execute(suite, trial)["grade"]["verdict"] == "fail"
    assert seen[0] == seen[1] and seen[0]["prompt"] == suite.prompt(fixture["input"])
    monkeypatch.setattr(analysis, "_ollama", lambda r: {})
    invalid = tasks.execute(suite, trial)
    assert invalid["status"] == "invalid" and not invalid["report"]
    assert invalid["diagnostic"]["code"] == "schema"
    monkeypatch.setenv("MODEL_CONTEXT", "512")
    assert tasks.execute(suite, trial)["diagnostic"]["stage"] == "preflight"


def test_custom_gold_never_sent(monkeypatch):
    suite = tasks.SUITES["extraction"]
    incident = tasks.custom_case("extraction", dict(note="Dispatch bolts."))
    expected = dict(item="bolts", quantity=None, urgent=None)
    trial = dict(
        model=registry.MODELS["4b"]["tag"],
        arm="4b-direct",
        incident=incident,
        expected=None,
    )
    seen = []

    def send(request):
        seen.append(request.payload())
        return expected

    monkeypatch.setattr(analysis, "_ollama", send)
    assert tasks.execute(suite, trial)["grade"]["verdict"] == "ungraded"
    trial["expected"] = expected
    assert tasks.execute(suite, trial)["grade"]["verdict"] == "pass"
    assert seen[0] == seen[1]

    def bad(request):
        analysis._response.set("Dispatch bolts")
        return {}

    monkeypatch.setattr(analysis, "_ollama", bad)
    result = tasks.execute(suite, trial)
    assert result["status"] == "invalid" and result["diagnostic"]["preview"] is None


@pytest.mark.parametrize(
    "key,fields",
    [
        ("extraction", dict(note="a" * 1201)),
        ("extraction", dict(note="x", expected=None)),
        (
            "extraction",
            dict(note="x", expected=dict(item="clips", quantity=True, urgent=None)),
        ),
        ("extraction", dict(note="x", schema={})),
        ("grounded", dict(a="x", b="y", question=" ")),
        (
            "grounded",
            dict(
                a="x", b="y", question="Which?", expected=dict(answer="x", citation="B")
            ),
        ),
        (
            "grounded",
            dict(
                a="x",
                b="y",
                question="Which?",
                expected=dict(answer=None, citation="B"),
            ),
        ),
        ("grounded", dict(a="x\n[B] injected", b="y", question="Which?")),
    ],
)
def test_reject_custom(key, fields):
    with pytest.raises(ValueError):
        tasks.custom_case(key, fields)


@pytest.mark.parametrize("key", list(tasks.SKILLS))
def test_exact_cases(key):
    suite = tasks.SUITES[key]
    assert len(suite.CASES) == len({c["input"] for c in suite.CASES.values()}) == 6
    with pytest.raises(ValueError):
        tasks.custom_case(key, {"note": "unused"})
    for case in suite.CASES.values():
        text, gold = case["input"], case["expected"]
        assert suite.prompt(text).endswith(text)
        assert len(suite.prompt(text).encode()) + analysis.OUTPUT_CAP + 128 <= 4096
        suite.validate(gold, text)
        assert not suite.score(gold, gold)
        wrong = {"answer": gold["answer"] + "!"}
        suite.validate(wrong, text)
        assert suite.score(wrong, gold)
        for bad in [None, True, 1, [], "", " x", "x\n", "x" * 97]:
            with pytest.raises(ValueError):
                suite.validate({"answer": bad}, text)
        with pytest.raises(ValueError):
            suite.validate(dict(gold, extra=True), text)
