import os
import pytest
from fastapi.testclient import TestClient
from backend import data, analysis, storage, tasks
from backend.app import app, API

pytestmark = pytest.mark.skipif(
    os.getenv("TEST_DATABASE") != "disposable", reason="Needs isolated test database"
)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("MODEL_PROVIDER", "fake")
    with TestClient(app, base_url="http://localhost" + API + "/") as c:
        yield c


def test_flow(client):
    item = data.generate("checkout", 0)
    key = item["id"]
    response = client.post("incidents", json={"incident": item})
    assert response.status_code == 201, response.text
    report = response.json()["report"]
    assert report["severity"] == "critical"
    assert report["recommendation"]["citations"] == ["R01"]
    assert (
        client.post("incidents", json={"scenario": "checkout", "seed": 0}).status_code
        == 409
    )
    assert report["model"] == "fake"
    assert (
        client.patch("reports/" + report["id"], json={"reviewed": 1}).status_code == 422
    )
    changed = dict(item, occurred_at=item["occurred_at"].replace("Z", "+00:00"))
    assert client.post("incidents", json={"incident": changed}).status_code == 422
    for _ in range(2):
        assert client.patch("reports/" + report["id"], json={"reviewed": True}).json()[
            "reviewed"
        ]
    assert client.post(f"incidents/{key}/analyses").status_code == 201
    assert [
        r["reviewed"] for r in client.get("incidents/" + key).json()["reports"]
    ] == [False, True]
    assert client.get("incidents").json()["items"]
    assert client.get("incidents/no-such-item").status_code == 404
    item["observations"][0]["text"] = "Unrecognized input"
    assert client.post("incidents", json={"incident": item}).status_code == 422
    assert (
        client.post(
            "incidents", json={"scenario": "checkout", "seed": False}
        ).status_code
        == 422
    )
    result = client.post("incidents", json={"scenario": "telemetry", "seed": 0})
    assert result.json()["report"]["status"] == "abstained"


@pytest.mark.parametrize("status", [502, 503, 504])
def test_failure(client, monkeypatch, status):
    def fail(*args):
        raise analysis.AnalysisError("test_error", status)

    with monkeypatch.context() as patch:
        patch.setattr(analysis, "analyze", fail)
        res = client.post("incidents", json={"scenario": "checkout", "seed": status})
        assert res.status_code == status
    key = res.json()["incident_id"]
    assert client.get("incidents/" + key).json()["reports"] == []
    assert client.post(f"incidents/{key}/analyses").status_code == 201


def test_ranking(client):
    item = data.generate("checkout", 0)
    assert storage.retrieve(item) == storage.retrieve(item)
    assert not storage.retrieve(data.generate("telemetry", 0))


def test_catalog(client):
    templates = client.get("catalog").json()["templates"]
    assert len(templates) == 40
    for row in templates:
        assert set(row) == {
            "scenario",
            "variant",
            "event",
            "metric",
            "value",
            "unit",
            "log",
            "ticket",
        }
        observations = data.generate(row["scenario"], row["variant"])["observations"]
        assert observations[1]["value"] == row["value"]
        assert observations[2]["text"] == row["log"]


PLAN = dict(scenario="checkout", seed=5, suite="single", arms=["4b", "8b", "control"])


def test_workbench(client, monkeypatch):
    preview = client.get("preview?scenario=checkout&seed=5").json()
    assert (
        len(preview["incident"]["observations"]) == 4
        and preview["library"][0]["revision"]
    )
    original = analysis.analyze
    seen = []

    def observe(incident, chunks, model, rag, prompt_version="triage-v2"):
        assert prompt_version == "triage-v2"
        assert incident == preview["incident"] and model == "fake"
        assert all("cause" not in c for c in chunks)
        seen.append(chunks)
        return original(incident, chunks, model, rag)

    monkeypatch.setattr(analysis, "analyze", observe)
    for arms in [[], ["4b", "4b"], ["external"]]:
        assert client.post("runs", json=dict(PLAN, arms=arms)).status_code == 422
    response = client.post("runs", json=PLAN)
    assert response.status_code == 202
    key = response.json()["id"]
    path = "runs/" + key
    result = client.get(path).json()
    assert result["prompt_version"] == "triage-v2"
    assert result["done"] == 3 and result["status"] == "completed"
    assert seen[0] == seen[1] and seen[0] and not seen[2]
    assert result["trials"][0]["expected"]["cause"] == "pool exhaustion"
    assert result["trials"][0]["grade"]["verdict"] == "pass"
    assert result["metrics"]["4b"]["pass"] == 1
    assert result["metrics"]["4b"]["fake"] == 1
    assert result["metrics"]["4b"]["ollama"] == 0
    assert client.patch(path, json={"title": "Pool test"}).status_code == 200
    assert client.get("runs").json()["items"][0]["title"] == "Pool test"
    assert (
        client.request("DELETE", path, json=dict(confirm=key, count=2)).status_code
        == 409
    )
    assert (
        client.request("DELETE", path, json=dict(confirm=key, count=3)).status_code
        == 200
    )
    assert client.get(path).status_code == 404


def test_frozen_run_and_legacy_rename(client, monkeypatch):
    from backend import scoring, workbench
    from psycopg.types.json import Jsonb

    monkeypatch.setenv("RETRIEVAL_TOP_K", "2")
    first = client.post("runs", json=PLAN).json()
    path = "runs/" + first["id"]
    original = client.get(path).json()
    assert original["snapshot_version"] == 1
    assert original["benchmark_version"] == "workbench-v1"
    assert original["scorer_version"] == "it-triage-v2"
    assert original["retrieval_version"] == "pgvector-cosine-v1"
    assert original["retrieval_top_k"] == 2
    assert all(p["digest"] is None for p in original["profiles"])

    monkeypatch.setenv("RETRIEVAL_TOP_K", "4")
    monkeypatch.setattr(data, "VERSION", "changed")
    monkeypatch.setattr(
        scoring, "grade", lambda *_: dict(verdict="fail", reason="changed scorer")
    )
    other = client.post("runs", json=PLAN).json()
    assert other["id"] != original["id"]
    rerun = client.get("runs/" + other["id"]).json()
    assert rerun["retrieval_top_k"] == 4
    assert rerun["fixture_version"] == "changed"
    assert rerun["trials"][0]["grade"]["verdict"] == "fail"
    assert original["trials"][0]["grade"]["verdict"] == "pass"
    assert client.get(path).json() == original

    monkeypatch.setattr(workbench, "summarize", lambda *_: pytest.fail("recomputed"))
    assert client.patch(path, json={"title": "Frozen"}).status_code == 200
    assert client.get(path).json() == dict(original, title="Frozen")

    legacy = dict(original)
    for field in (
        "snapshot_version",
        "benchmark_version",
        "scorer_version",
        "profiles",
        "retrieval_version",
        "retrieval_top_k",
        "prompt_version",
    ):
        legacy.pop(field)
    for trial in legacy["trials"]:
        trial.pop("prompt_version")
    with storage.connect() as db:
        db.execute(
            "UPDATE experiments SET snapshot=%s WHERE id=%s",
            (Jsonb(legacy), legacy["id"]),
        )
    assert client.get(path).json() == legacy
    assert client.patch(path, json={"title": "Legacy"}).status_code == 200
    assert client.get(path).json() == dict(legacy, title="Legacy")
    confirmation = dict(confirm=legacy["id"], count=3)
    assert client.request("DELETE", path, json=confirmation).status_code == 200
    assert client.get(path).status_code == 404
    assert client.get("runs/" + other["id"]).json() == rerun


def test_between_trial_cancel(client, monkeypatch):
    from backend import runner, workbench

    actual = runner.execute

    def interrupt(*args):
        item = workbench.listing()["items"][0]
        assert item["status"] == "running"
        workbench.cancel(item["id"])
        return actual(*args)

    monkeypatch.setattr(runner, "execute", interrupt)
    key = client.post("runs", json=dict(PLAN, suite="dev")).json()["id"]
    run = client.get("runs/" + key).json()
    assert all(
        t["report"] is None and t["grade"] is None and "trace" not in t
        for t in run["trials"][1:]
    )
    assert run["status"] == "cancelled" and run["total"] == 9
    assert [t["status"] for t in run["trials"]] == ["done"] + ["cancelled"] * 8


def test_recovery_and_timeout(client, monkeypatch):
    from backend import workbench
    from fastapi import BackgroundTasks

    task = BackgroundTasks()
    run = workbench.start(workbench.Plan(**PLAN), task)
    try:
        assert client.post("runs", json=PLAN).status_code == 503
        conflict = client.post("incidents", json=dict(scenario="media", seed=7321))
        assert conflict.status_code == 503 and conflict.json()["incident_id"] is None
        assert (
            client.get("incidents/" + data.generate("media", 7321)["id"]).status_code
            == 404
        )
        workbench.recover()
        assert client.get("runs/" + run["id"]).json()["status"] == "failed"
    finally:
        workbench.gate.release()

    def timeout(*args, **kwargs):
        raise analysis.AnalysisError("timeout", 504)

    monkeypatch.setattr(analysis, "analyze", timeout)
    key = client.post("runs", json=PLAN).json()["id"]
    result = client.get("runs/" + key).json()
    assert result["status"] == "failed" and result["metrics"]["4b"]["timeout"] == 1
    assert result["metrics"]["8b"]["cancelled"] == 1


def test_incident_lifecycle(client):
    key = client.post("incidents", json=dict(scenario="checkout", seed=2510)).json()[
        "incident"
    ]["id"]
    path = "incidents/" + key
    before = client.get(path).json()
    assert client.patch(path, json={"title": "Pool trial"}).status_code == 200
    storage.setup(data.chunks())
    assert client.get(path).json() == before
    assert client.get("expected/" + key).json()["severity"] == "critical"
    assert (
        client.request("DELETE", path, json=dict(confirm="other", count=1)).status_code
        == 422
    )
    assert (
        client.request("DELETE", path, json=dict(confirm=key, count=0)).status_code
        == 409
    )
    assert client.get(path).json() == before
    assert (
        client.request("DELETE", path, json=dict(confirm=key, count=1)).status_code
        == 200
    )
    assert client.get(path).status_code == 404


def test_migrate_populated_v1(client, monkeypatch):
    """Exercise the actual original schema in an isolated namespace."""
    from uuid import uuid4
    from pathlib import Path

    schema = "upgrade" + uuid4().hex
    with storage.connect() as db:
        db.execute("CREATE SCHEMA " + schema)
    with monkeypatch.context() as patch:
        patch.setenv("PGOPTIONS", "-c search_path=" + schema + ",public")
        with storage.connect() as db:
            assert db.execute("SELECT current_schema()").fetchone()[0] == schema
            db.execute(Path(storage.__file__).with_name("001.sql").read_text())
            db.execute("INSERT INTO incidents(id,payload) VALUES ('sample','{}')")
            db.execute(
                "INSERT INTO reports(id,incident,payload,reviewed) VALUES ('prior','sample','{}',true)"
            )
            db.execute("INSERT INTO evaluation VALUES ('fixture',true,'dev','{}')")
        storage.setup(data.chunks())
        storage.setup(data.chunks())
        with storage.connect() as db:
            assert db.execute("SELECT id,title FROM incidents").fetchall() == [
                ("sample", "")
            ]
            assert db.execute("SELECT id,reviewed FROM reports").fetchall() == [
                ("prior", True)
            ]
            assert db.execute("SELECT model FROM evaluation").fetchall() == [
                ("fixture",)
            ]
            assert db.execute("SELECT count(*) FROM experiments").fetchone() == (0,)


def test_guard_pass_is_not_a_model_answer(client):
    key = client.post(
        "runs", json=dict(PLAN, scenario="telemetry", arms=["4b", "8b"])
    ).json()["id"]
    for m in client.get("runs/" + key).json()["metrics"].values():
        assert m["pass"] == m["abstain"] == m["guard"] == 1
        assert m["fake"] == m["ollama"] == 0


def test_prompt_version_round_trip(client, monkeypatch):
    import json
    from unittest.mock import MagicMock

    assert (
        client.post("runs", json=dict(PLAN, prompt_version="custom")).status_code == 422
    )
    from backend import registry

    installed = [dict(m, status="installed") for m in registry.catalog(True)]
    monkeypatch.setattr(registry, "catalog", lambda fake: installed)
    monkeypatch.setenv("MODEL_PROVIDER", "ollama")
    http = MagicMock()
    monkeypatch.setattr(analysis, "HTTPConnection", http)
    response = http.return_value.getresponse.return_value
    response.status = 200
    # Deliberately incomplete assessment lets us compare the exact diagnostic payload.
    response.read.return_value = b'{"done":true,"done_reason":"stop","response":"{}"}'
    previous = None
    for version in ("triage-v3", "triage-v2"):
        http.reset_mock()
        created = client.post("runs", json=dict(PLAN, prompt_version=version)).json()
        key = created["id"]
        run = client.get("runs/" + key).json()
        assert run["prompt_version"] == created["prompt_version"] == version
        assert client.get("runs").json()["items"][0]["prompt_version"] == version
        sent = http.return_value.request.call_args_list
        assert len(sent) == len(run["trials"]) == 3
        for trial, call in zip(run["trials"], sent, strict=True):
            assert trial["prompt_version"] == version and trial["status"] == "invalid"
            payload = json.loads(call.args[2])
            assert trial["diagnostic"]["payload"] == payload
            assert ("recommendation MUST" in payload["prompt"]) == (
                version == "triage-v3"
            )
        if previous:
            assert client.get("runs/" + previous["id"]).json() == previous
        previous = run


MATRIX = dict(
    scenario="checkout",
    seed=0,
    suite="single",
    models=["4b", "8b", "qwen35-4b", "ministral3-8b"],
    retrieval=[True, False],
)


def test_catalog_matrix(client, monkeypatch):
    from backend import registry

    catalog = client.get("catalog").json()
    assert catalog["max_trials"] == 12 and catalog["default_model"] == "8b"
    assert catalog["models"] == registry.catalog(True)
    assert [m["id"] for m in catalog["models"][:4]] == MATRIX["models"]
    assert all(m["status"] == "fake" for m in catalog["models"])
    requests = []
    orig = analysis._fake

    def capture(req):
        requests.append(req)
        return orig(req)

    monkeypatch.setattr(analysis, "_fake", capture)
    launch = client.post("runs", json=dict(MATRIX, prompt_version="triage-v3"))
    assert launch.status_code == 202
    run = client.get("runs/" + launch.json()["id"]).json()
    assert run["profiles"] == catalog["models"][:4]
    assert run["arms"] == [
        "4b",
        "control",
        "8b",
        "8b-plain",
        "qwen35-4b",
        "qwen35-4b-plain",
        "ministral3-8b",
        "ministral3-8b-plain",
    ]
    assert run["done"] == run["total"] == len(requests) == 8
    for trial, req in zip(run["trials"], requests, strict=True):
        _, rag = registry.ARMS[trial["arm"]]
        assert trial["status"] == "done"
        assert trial["incident"] == run["trials"][0]["incident"]
        assert req.prompt_version == "triage-v3"
        assert bool(req.documents) == rag
        assert req.prompt() == requests[0 if rag else 1].prompt()
        assert ("control" in trial["grade"]["reason"].lower()) != rag
    assert client.get("runs").json()["items"][0]["profiles"] == run["profiles"]


def test_matrix_limits(client):
    for settings in [
        dict(models=[]),
        dict(retrieval=[]),
        dict(models=["4b", "4b"]),
        dict(models=["control"]),
        dict(models=["qwen3:4b-q4_K_M"]),
        dict(retrieval=[1]),
        dict(retrieval=[True, True]),
        dict(arms=["4b"]),
        dict(suite="dev"),
    ]:
        assert client.post("runs", json=dict(MATRIX, **settings)).status_code == 422
    for modes in ([True], [False]):
        created = client.post("runs", json=dict(MATRIX, suite="dev", retrieval=modes))
        assert created.status_code == 202
        assert created.json()["total"] == 12


def test_unverified_profiles(client, monkeypatch):
    from backend import registry

    monkeypatch.setenv("MODEL_PROVIDER", "ollama")
    monkeypatch.setenv("MODEL_TAG", "unlisted")
    assert client.get("incidents").status_code == 200
    assert (
        client.post("incidents", json=dict(scenario="checkout", seed=505)).status_code
        == 503
    )
    monkeypatch.setenv("MODEL_TAG", registry.MODELS["8b"]["tag"])
    for inventory in ({}, None):
        monkeypatch.setattr(registry, "_inventory", lambda: inventory)
        assert client.post("runs", json=MATRIX).status_code == 409
        assert (
            client.post(
                "incidents", json=dict(scenario="checkout", seed=505)
            ).status_code
            == 503
        )
        assert (
            client.get("incidents/" + data.generate("checkout", 505)["id"]).status_code
            == 404
        )


def test_custom_cases(client):
    suite = client.get("catalog").json()["case_suites"][0]
    entries = suite["cases"]
    assert len({c["id"] for c in entries}) == 40
    choices = [dict(id=c["id"], seed=c["seed"]) for c in entries[:5]]
    plan = dict(
        MATRIX, suite="custom", suite_id=suite["id"], models=["4b"], cases=choices
    )
    assert client.post("runs", json=dict(plan, suite_id="unknown")).status_code == 422
    assert all(set(c) == {"id", "scenario", "seed", "split"} for c in entries)
    for bad in [
        choices[:2],
        choices[:1] * 3,
        [dict(choices[0], id="unknown")],
        [dict(choices[0], seed=1)],
    ]:
        assert client.post("runs", json=dict(plan, cases=bad)).status_code == 422
    assert client.post("runs", json=dict(plan, models=["4b", "8b"])).status_code == 422
    created = client.post("runs", json=plan)
    assert created.status_code == 202
    run = client.get("runs/" + created.json()["id"]).json()
    assert run["cases"] == entries[:5]
    trials = run["trials"]
    assert len(trials) == 10
    assert [t["incident"] for t in trials[:5]] == [t["incident"] for t in trials[5:]]


@pytest.mark.parametrize("key", list(tasks.SUITES))
def test_direct_run(client, monkeypatch, key):
    monkeypatch.setattr(
        storage, "retrieve", lambda *a: pytest.fail("unexpected retrieval")
    )
    category = next(
        s for s in client.get("catalog").json()["case_suites"] if s["id"] == key
    )
    assert len(category["cases"]) == 6
    assert all("expected" not in c for c in category["cases"])
    plan = dict(
        suite="custom",
        suite_id=key,
        scenario=key,
        seed=0,
        models=["4b", "8b"],
        prompt_version=category["version"],
        cases=[dict(id=c["id"], seed=0) for c in category["cases"][:5]],
    )
    for patch in (
        dict(retrieval=[True]),
        dict(prompt_version="triage-v3"),
        dict(
            prompt_version=key + "-v1"
            if category["version"].endswith("-v2")
            else key + "-v0"
        ),
        dict(cases=[dict(id="checkout-0", seed=0)]),
    ):
        assert client.post("runs", json=plan | patch).status_code == 422
    created = client.post("runs", json=plan)
    assert created.status_code == 202
    run = client.get("runs/" + created.json()["id"]).json()
    assert run["status"] == "completed" and run["done"] == 10
    for arm in run["arms"]:
        m = run["metrics"][arm]
        assert m["fake"] == m["pass"] + m["fail"] == 5
    for t in run["trials"]:
        assert t["expected"] and t["report"]["output"]
        assert "expected" not in t["incident"]
    assert [t["incident"] for t in run["trials"][:5]] == [
        t["incident"] for t in run["trials"][5:]
    ]


@pytest.mark.parametrize(
    "suite,fields,verdict",
    [
        ("extraction", dict(note="Dispatch clips."), "ungraded"),
        (
            "extraction",
            dict(
                note="Dispatch clips.",
                expected=dict(item="clips", quantity=None, urgent=None),
            ),
            "pass",
        ),
        ("grounded", dict(a="Red box", b="Blue box", question="How many?"), "ungraded"),
        (
            "grounded",
            dict(
                a="Red box",
                b="Blue box",
                question="How many?",
                expected=dict(answer=None, citation=None),
            ),
            "pass",
        ),
        (
            "grounded",
            dict(
                a="Red box",
                b="Blue box",
                question="Which colour first?",
                expected=dict(answer="Red", citation="A"),
            ),
            "fail",
        ),
    ],
)
def test_custom_input(client, suite, fields, verdict):
    plan = dict(
        suite="custom",
        suite_id=suite,
        scenario=suite,
        seed=0,
        models=["4b", "8b"],
        prompt_version=tasks.SUITES[suite].VERSION,
        cases=[dict(id="custom", seed=0)],
        custom_input=fields,
    )
    for patch in (
        dict(cases=[dict(id="standard", seed=0)]),
        dict(custom_input={}),
        dict(custom_input=dict(note="a" * 1201)),
        dict(suite_id="it-triage", prompt_version="triage-v2"),
    ):
        assert client.post("runs", json=plan | patch).status_code == 422
    created = client.post("runs", json=plan)
    assert created.status_code == 202
    key = created.json()["id"]
    path = "runs/" + key
    detail = client.get(path)
    assert detail.headers["cache-control"] == "no-store"
    run = detail.json()
    assert run["status"] == "completed" and run["custom_input"] == fields
    assert run["trials"][0]["incident"] == run["trials"][1]["incident"]
    for trial in run["trials"]:
        assert trial["expected"] == fields.get("expected")
        assert trial["grade"]["verdict"] == verdict
        metrics = run["metrics"][trial["arm"]]
        assert metrics["eligible"] == int(verdict != "ungraded")
        assert metrics[verdict] == 1
    row = next(r for r in client.get("runs").json()["items"] if r["id"] == key)
    assert "custom_input" not in row and "input" not in row["cases"][0]
    assert (
        client.request("DELETE", path, json=dict(confirm=key, count=2)).status_code
        == 200
    )
    assert client.get(path).status_code == 404


def test_library(client, monkeypatch):
    monkeypatch.setattr(analysis, "_ollama", lambda *_: pytest.fail("inference"))
    monkeypatch.setattr(storage, "retrieve", lambda *_: pytest.fail("retrieval"))
    suites = client.get("catalog").json()["case_suites"]
    assert sum(len(s["cases"]) for s in suites) == 94
    for suite in suites:
        for c in suite["cases"]:
            url = f"library/{suite['id']}/{c['id']}"
            item = client.get(url).json()
            assert item["expected"]
            if suite["id"] == "it-triage":
                assert item["incident"] == data.generate(c["scenario"], c["seed"])
                assert all(r["service"] == c["scenario"] for r in item["library"])
                assert item["expected"]["scenario"] == c["scenario"]
            else:
                assert item["input"] == c["input"]
    for invalid in [
        "it-triage/custom",
        "grounded/custom",
        "extraction/returns",
        "unknown/standard",
    ]:
        assert client.get("library/" + invalid).status_code == 404
    for old in ("incidents", "evaluation"):
        assert (
            client.get("http://localhost/" + old, follow_redirects=False).headers[
                "location"
            ]
            == "/#" + old
        )


def test_nine_model_snapshot(client):
    models = client.get("catalog").json()["models"]
    assert len(models) == 9
    plan = dict(MATRIX, models=[m["id"] for m in models])
    assert client.post("runs", json=plan).status_code == 422
    launch = client.post("runs", json=dict(plan, retrieval=[True]))
    assert launch.status_code == 202
    saved = client.get("runs/" + launch.json()["id"]).json()
    assert saved["profiles"] == models
    assert saved["done"] == saved["total"] == 9
    assert all(t["incident"] == saved["trials"][0]["incident"] for t in saved["trials"])
    assert all(t["model"] == "fake" for t in saved["trials"])


def test_category_lifecycle(client):
    from backend import categories, workbench

    doc = dict(
        version=categories.VERSION,
        name="Moon counts",
        instruction="Count the moons.",
        cases=[
            dict(id=key, title="Count " + key, input="Moon " * n, expected=str(n))
            for n, key in enumerate(("custom", "two", "three", "four", "five"), 1)
        ],
    )

    def catalog():
        return client.get("catalog").json()["case_suites"]

    def remove(key):
        return client.request("DELETE", "categories/" + key, json={})

    core = catalog()
    assert len(core) == 10 and sum(len(s["cases"]) for s in core) == 94
    assert all(remove(s["id"]).status_code == 404 for s in core)
    assert client.post("categories/validate", json=doc).json() == doc
    assert catalog() == core
    response = client.post("categories", json=doc)
    assert response.status_code == 201
    key = response.json()["id"]
    assert client.get("categories/" + key).json() == dict(doc, id=key)
    for endpoint in ("categories", "categories/validate"):
        assert (
            client.post(endpoint, json=dict(doc, name="\uff2doon COUNTS")).status_code
            == 409
        )
    suite = catalog()[-1]
    assert suite["imported"] and suite["id"] == key
    assert all("expected" not in c for c in suite["cases"])
    choices = [dict(id=c["id"], seed=0) for c in doc["cases"]]
    plan = dict(
        suite="custom",
        scenario=key,
        suite_id=key,
        prompt_version=categories.VERSION,
        seed=0,
        cases=choices,
        models=["4b", "8b"],
    )
    for change in (
        dict(retrieval=[False]),
        dict(arms=["4b-direct"]),
        dict(custom_input={}),
        dict(prompt_version="triage-v2"),
        dict(seed=1),
        dict(scenario="checkout"),
        dict(cases=choices[:2]),
        dict(cases=[choices[0]] * 3),
        dict(cases=[dict(id="absent", seed=0)]),
        dict(cases=[dict(id="custom", seed=1)]),
    ):
        assert client.post("runs", json=dict(plan, **change)).status_code == 422
    with workbench.gate:
        assert remove(key).status_code == 503
    for count in (1, 3, 5):
        created = client.post("runs", json=dict(plan, cases=choices[:count]))
        assert created.status_code == 202, created.text
        path = "runs/" + created.json()["id"]
        run = client.get(path).json()
        assert run["status"] == "completed" and run["total"] == count * 2
        assert run["scorer_version"] == "exact-text-v1"
        assert run["imported_category"] == categories.snapshot(dict(doc, id=key))
        for trial, case in zip(run["trials"], doc["cases"][:count] * 2, strict=True):
            assert trial["incident"]["input"] == case["input"]
            assert trial["expected"] == {"answer": case["expected"]}
            assert trial["report"]["output"] == {"answer": "simulation"}
            assert trial["grade"]["verdict"] == "fail"
    assert remove(key).json() == {"deleted": True}
    assert catalog() == core
    assert client.get("categories/" + key).status_code == 404
    new = client.post("categories", json=doc).json()["id"]
    assert new != key and remove(key).status_code == 404
    assert client.post("runs", json=plan).status_code == 404
    assert client.get(path).json() == run
    assert remove(new).status_code == 200


def test_category_upload_transport(client):
    for endpoint in ("categories", "categories/validate"):
        assert client.post(endpoint, content=b"{}").status_code == 415
        headers = {"Content-Type": "application/json"}
        assert (
            client.post(endpoint, headers=headers, content=b" " * 49153).status_code
            == 413
        )
        assert (
            client.post(
                endpoint, headers=headers, content=b'{"id":"a","id":"b"}'
            ).status_code
            == 422
        )
        assert (
            client.post(
                endpoint, headers={"Sec-Fetch-Site": "cross-site"}, json={}
            ).status_code
            == 422
        )


def test_registration_lifecycle(client, monkeypatch):
    from backend import categories, registry, workbench

    monkeypatch.setenv("MODEL_PROVIDER", "ollama")
    tag = "sample:1b"
    row = dict(name=tag, model=tag, digest="b" * 64)
    rows = [row]
    info = dict(
        capabilities=["completion"],
        template="{{ .Prompt }}",
        details={"family": "llama"},
        model_info={"general.architecture": "llama"},
    )

    def local(name=None):
        if name is None:
            return {"models": rows}
        assert name == tag
        return info

    monkeypatch.setattr(registry, "local_request", local)

    def remove(key):
        return client.request("DELETE", "models/registrations/" + key, json={})

    def run(plan):
        result = client.post("runs", json=plan)
        assert result.status_code == 202, result.text
        return client.get("runs/" + result.json()["id"]).json()

    (candidate,) = client.get("models/candidates").json()["candidates"]
    payload = {"candidate": candidate["candidate"]}
    profile = client.post("models/register", json=payload).json()
    key = profile["id"]
    assert key.startswith("local-") and profile["digest"] == row["digest"]
    assert profile == client.get("catalog").json()["models"][-1]
    assert profile == client.get("models").json()["profiles"][-1]
    assert client.post("models/register", json=payload).status_code == 409
    assert client.get("models/candidates").json()["candidates"] == []
    assert remove("4b").status_code == 404
    with workbench.gate:
        assert remove(key).status_code == 409
        assert client.post("models/register", json=payload).status_code == 409

    monkeypatch.setattr(analysis, "_ollama", analysis._fake)
    plan = dict(MATRIX, models=[key])
    result = run(plan)
    assert result["arms"] == [key, key + "-plain"]
    assert all(
        t["status"] == "done" and t["model"] == tag and t["grade"]
        for t in result["trials"]
    )
    assert result["profiles"][0]["policy"] == "local-v1"

    doc = dict(
        version=categories.VERSION,
        name="Letter quiz",
        instruction="Capitalize the letter.",
        cases=[dict(id="letter", title="One letter", input="z", expected="Z")],
    )
    category = client.post("categories", json=doc).json()["id"]
    direct = dict(
        suite="custom",
        scenario=category,
        suite_id=category,
        prompt_version=categories.VERSION,
        seed=0,
        cases=[dict(id="letter", seed=0)],
        models=[key],
    )
    sent = []

    def generate(request):
        sent.append(request.payload())
        return {"answer": "Z"}

    monkeypatch.setattr(analysis, "_ollama", generate)
    frozen = run(direct)
    assert frozen["trials"][0]["grade"]["verdict"] == "pass"
    assert sent[0]["options"] == frozen["profiles"][0]["options"]
    assert sent[0]["model"] == tag and sent[0]["think"] is False
    assert "Z" not in sent[0]["prompt"]

    def replace(request):
        row["digest"] = "c" * 64
        return {"answer": "Z"}

    monkeypatch.setattr(analysis, "_ollama", replace)
    failed = run(direct)
    trial = failed["trials"][0]
    assert failed["status"] == "failed" and trial["grade"]["verdict"] == "invalid"
    assert trial["report"] is None
    assert client.get("models").json()["profiles"][-1]["status"] == "changed"
    assert client.post("runs", json=plan).status_code == 409
    rows.clear()
    assert client.get("models").json()["profiles"][-1]["status"] == "missing"
    assert remove(key).json() == {"deleted": True}
    row["digest"] = profile["digest"]
    rows.append(row)
    new = client.post("models/register", json=payload).json()["id"]
    assert new != key and remove(key).status_code == 404
    assert client.post("runs", json=direct).status_code == 409
    assert remove(new).status_code == 200
    assert (
        client.request("DELETE", "categories/" + category, json={}).status_code == 200
    )
    assert client.get("runs/" + frozen["id"]).json() == frozen
