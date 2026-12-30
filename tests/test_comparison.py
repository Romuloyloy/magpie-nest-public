"""Matched Workbench runs through the real serializer, with no live DB or model."""

import json
from unittest.mock import MagicMock, Mock

import pytest

from backend import analysis, data, registry, scoring, storage, tasks, workbench


@pytest.fixture
def run_matrix(monkeypatch):
    monkeypatch.setenv("MODEL_CONTEXT", "4096")
    monkeypatch.delenv("MODEL_PROVIDER", raising=False)
    monkeypatch.delenv("OLLAMA_URL", raising=False)
    monkeypatch.setattr(storage, "connect", MagicMock())
    profiles = [dict(m, status="installed") for m in registry.MODELS.values()]
    monkeypatch.setattr(workbench.registrations, "catalog", lambda fake: profiles)
    conn = Mock()
    monkeypatch.setattr(analysis, "HTTPConnection", Mock(return_value=conn))

    def run(answer, verdict, **setup):
        conn.reset_mock()
        response = conn.getresponse.return_value
        response.status = 200
        response.read.return_value = json.dumps(
            dict(done=True, done_reason="stop", response=json.dumps(answer))
        ).encode()

        background = Mock()
        plan = workbench.Plan(seed=0, models=list(registry.MODELS), **setup)
        snapshot = workbench.start(plan, background)
        monkeypatch.setattr(workbench, "read", lambda db, key: snapshot)
        function, *args = background.add_task.call_args.args
        function(*args)
        assert snapshot["status"] == "completed"
        trials = snapshot["trials"]
        assert len(trials) == len(registry.MODELS)
        assert {t["grade"]["verdict"] for t in trials} == {verdict}
        assert conn.request.call_count == len(trials)
        bodies = {}
        for call, trial in zip(conn.request.call_args_list, trials, strict=True):
            method, path, body, _ = call.args
            assert (method, path) == ("POST", "/api/generate")
            payload = json.loads(body)
            assert payload["model"] == trial["model"]
            assert payload == trial["report"]["inspection"]["payload"]
            if "observations" in trial["incident"]:
                coverage = trial["coverage"]
                if trial["trace"]["sections"]:
                    if trial["expected"]["chunk_id"] == "R01":
                        assert coverage["matched"] == ["R01"]
                    else:
                        assert coverage["missed"] == ["R02"]
                else:
                    assert coverage["state"] == "disabled"
            else:
                assert "coverage" not in trial
            bodies[payload["model"]] = body

        # Only the tag and the mandatory GPT-OSS reasoning level may differ.
        assert set(bodies) == {p["tag"] for p in profiles}
        first = json.loads(next(iter(bodies.values())))
        for tag, body in bodies.items():
            assert json.loads(body) == {
                **first,
                "model": tag,
                "think": "low" if tag == "gpt-oss:20b" else False,
            }
        return bodies

    return run


@pytest.mark.parametrize("rag", [True, False])
@pytest.mark.parametrize("version", ["triage-v2", "triage-v3", "triage-v4"])
def test_triage_wire(monkeypatch, run_matrix, rag, version):
    incident = data.generate("checkout", 0)
    ticket = incident["observations"][-1]["id"]
    guide = data.chunks()[0]
    retrieve = Mock(return_value=[guide])
    monkeypatch.setattr(storage, "retrieve", retrieve)
    setup = dict(
        scenario="checkout", suite="single", retrieval=[rag], prompt_version=version
    )
    answer = dict(
        status="answered",
        affected_service="checkout",
        severity="critical",
        classification_sources=[ticket],
        diagnosis=dict(text="Checkout unavailable.", citations=[ticket]),
        recommendation=dict(
            text="Review impact.", citations=[guide["id"] if rag else ticket]
        ),
        reason=None,
    )
    before = run_matrix(answer, "pass", **setup)
    reference = scoring.expected(incident)
    monkeypatch.setattr(
        scoring, "expected", lambda item: dict(reference, severity="low")
    )
    assert run_matrix(answer, "fail", **setup) == before
    monkeypatch.setattr(
        scoring, "expected", lambda item: dict(reference, chunk_id="R02")
    )
    assert run_matrix(answer, "pass", **setup) == before
    assert retrieve.call_count == (3 if rag else 0)
    for call in retrieve.call_args_list:
        assert call.args == (incident,)
    prompt = json.loads(next(iter(before.values())))["prompt"]
    assert prompt.startswith("triage-v4." if version == "triage-v4" else "triage-v2.")
    assert ("recommendation MUST be an object" in prompt) == (version != "triage-v2")
    if version == "triage-v4":
        assert "Full outage. No orders" not in prompt
        assert "No orders can be submitted." in prompt
    else:
        assert all(o["text"] in prompt for o in incident["observations"])
    assert (guide["text"] in prompt) is rag


@pytest.mark.parametrize("key", ["extraction", "grounded"])
@pytest.mark.parametrize("custom", [True, False])
def test_direct_wire(monkeypatch, run_matrix, key, custom):
    suite = tasks.SUITES[key]
    slug, fixture = next(iter(suite.CASES.items()))
    if key == "extraction":
        fields = dict(note="Dispatch 12 bolts urgently.")
        answer = dict(item="bolts", quantity=12, urgent=True)
        alternate = dict(answer, quantity=11)
    else:
        fields = dict(a="No returns.", b="Returns within 30 days.", question="When?")
        answer = dict(answer="30 days", citation="B")
        alternate = dict(answer=None, citation=None)
    setup = dict(
        suite="custom",
        suite_id=key,
        scenario=key,
        prompt_version=suite.VERSION,
        cases=[dict(id="custom" if custom else slug, seed=0)],
    )
    if custom:
        setup["custom_input"] = dict(fields, expected=answer)
    before = run_matrix(answer, "pass", **setup)
    if custom:
        assert (
            run_matrix(answer, "ungraded", **dict(setup, custom_input=fields)) == before
        )
        setup["custom_input"] = dict(fields, expected=alternate)
        source = tasks.custom_case(key, fields)["input"]
    else:
        monkeypatch.setitem(fixture, "expected", alternate)
        source = fixture["input"]
    assert run_matrix(answer, "fail", **setup) == before
    assert json.loads(next(iter(before.values())))["prompt"] == suite.prompt(source)


@pytest.mark.parametrize(
    "key,slug", [(key, slug) for key, s in tasks.SUITES.items() for slug in s.CASES]
)
def test_every_fixed_payload(monkeypatch, run_matrix, key, slug):
    suite = tasks.SUITES[key]
    case = suite.CASES[slug]
    setup = dict(
        suite="custom",
        suite_id=key,
        scenario=key,
        prompt_version=suite.VERSION,
        cases=[dict(id=slug, seed=0)],
    )
    answer = case["expected"]
    sent = run_matrix(answer, "pass", **setup)
    monkeypatch.setitem(case, "expected", None)
    assert run_matrix(answer, "ungraded", **setup) == sent
    assert json.loads(next(iter(sent.values())))["prompt"] == suite.prompt(
        case["input"]
    )


@pytest.mark.parametrize("guided", [True, False])
def test_masked_tickets_and_guards(monkeypatch, guided):
    monkeypatch.setenv("MODEL_CONTEXT", "4096")
    original = analysis._fake
    seen = []

    def inspect(request):
        seen.append(request)
        return original(request)

    monkeypatch.setattr(analysis, "_fake", inspect)
    guides = data.chunks()
    for row in data.case_suites()[0]["cases"]:
        incident = data.generate(row["scenario"], row["seed"])
        ticket = incident["observations"][-1]
        text = ticket["text"]
        report = analysis.analyze(
            incident, guides, "fake", rag=guided, prompt_version="triage-v4"
        )
        assert ticket["text"] == text
        excerpt = next(
            s["excerpt"] for s in report["sources"] if s["id"] == ticket["id"]
        )
        assert excerpt == text.split(". ", 1)[1]
        if report["inspection"]["mode"] == "guard":
            assert text.startswith("Conflicting signals.") or (
                guided and row["scenario"] == "telemetry"
            )
            continue
        request = seen[-1]
        assert request.observations[-1] == dict(ticket, text=text.split(". ", 1)[1])
        schema = request.payload()["format"]["properties"]["classification_sources"]
        assert schema["items"]["enum"] == [ticket["id"]]
    assert len(seen) == (33 if guided else 36)


def test_imported_wire(monkeypatch, run_matrix):
    from backend import categories

    key = "import-" + "1" * 32
    case = dict(
        id="hidden-id",
        title="Hidden title",
        input="visible text",
        expected="gold-sentinel",
    )
    doc = dict(
        id=key,
        version=categories.VERSION,
        name="Hidden category",
        instruction="Visible instruction",
        cases=[case],
    )
    monkeypatch.setattr(categories, "get", lambda id: doc)
    setup = dict(
        suite="custom",
        scenario=key,
        suite_id=key,
        prompt_version=categories.VERSION,
        cases=[dict(id=case["id"], seed=0)],
    )
    answer = dict(answer="gold-sentinel")
    before = run_matrix(answer, "pass", **setup)
    case["expected"] = "different"
    assert run_matrix(answer, "fail", **setup) == before
    for payload in before.values():
        assert all(
            text.encode() not in payload
            for text in (key, doc["name"], case["title"], case["id"], answer["answer"])
        )
        assert all(
            text in json.loads(payload)["prompt"]
            for text in (doc["instruction"], case["input"])
        )
