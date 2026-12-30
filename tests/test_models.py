import json
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from backend import models, registry
from backend.app import app

client = TestClient(app, base_url="http://localhost/api/v1/")
pull = {"id": "4b", "action": "download"}
tag = registry.MODELS["4b"]["tag"]
digest = "a" * 64
remove = {"id": "4b", "action": "remove", "confirm_digest": digest}


@pytest.fixture
def runtime(monkeypatch):
    monkeypatch.setenv("MODEL_PROVIDER", "ollama")
    monkeypatch.setattr(models.registrations, "saved", lambda: [])
    monkeypatch.setattr(models, "job", None)
    monkeypatch.setattr(models, "queue", [])
    monkeypatch.setattr(models, "outcomes", {})
    monkeypatch.setattr(models, "gate", models.Lock())
    monkeypatch.setattr(
        models, "Thread", lambda target, args, daemon: Mock(start=lambda: target(*args))
    )
    inventory = Mock(return_value={})
    monkeypatch.setattr(registry, "_inventory", inventory)
    factory = Mock()
    monkeypatch.setattr(registry, "HTTPConnection", factory)
    conn = factory.return_value
    response = conn.getresponse.return_value
    response.status = 200
    response.readline.side_effect = [
        b'{"status":"pulling manifest"}',
        b'{"completed":3,"total":4}',
        b'{"status":"success"}',
    ]
    return inventory, conn


def test_allowlist(runtime, monkeypatch):
    inventory, conn = runtime
    for change in [
        dict(pull, id="unknown:tag"),
        dict(pull, url="remote"),
        dict(pull, action="push"),
    ]:
        assert client.post("models", json=change).status_code == 422
    assert (
        client.post(
            "models", json=pull, headers={"sec-fetch-site": "cross-site"}
        ).status_code
        == 422
    )
    assert client.post("models", content=json.dumps(pull)).status_code == 422
    with models.gate:
        assert client.post("models", json=pull).status_code == 409
    inventory.return_value = None
    assert client.post("models", json=pull).status_code == 503
    inventory.return_value = {tag: digest}
    for change in [
        pull,
        dict(remove, confirm_digest=None),
        dict(remove, confirm_digest="b" * 64),
    ]:
        assert client.post("models", json=change).status_code == 409
    monkeypatch.setenv("MODEL_PROVIDER", "fake")
    assert client.post("models", json=remove).status_code == 422
    assert all(p["status"] == "fake" for p in client.get("models").json()["profiles"])
    conn.request.assert_not_called()


@pytest.mark.parametrize("install", [True, False])
def test_change(runtime, install):
    inventory, conn = runtime
    states = [{}, {tag: digest}]
    inventory.side_effect = states if install else states[::-1]
    assert client.post("models", json=pull if install else remove).status_code == 202
    conn.request.assert_called_once_with(
        "POST" if install else "DELETE",
        "/api/pull" if install else "/api/delete",
        json.dumps({"model": tag}),
        {"Content-Type": "application/json"},
    )
    assert models.job["message"] == ("Installed" if install else "Removed")
    assert not models.gate.locked()


@pytest.mark.parametrize(
    "line",
    [
        b"",
        b"?",
        b"x" * 16385,
        b'{"error":"private"}',
        b'{"status":"success"}',
        TimeoutError(),
    ],
)
def test_interruption_or_no_verified_install(runtime, line):
    _, conn = runtime
    conn.getresponse.return_value.readline.side_effect = [line]
    assert client.post("models", json=pull).status_code == 202
    result = client.get("models")
    assert result.headers["cache-control"] == "no-store"
    assert "unverified" in result.json()["job"]["message"]
    assert "private" not in result.text and not models.gate.locked()


@pytest.mark.parametrize(
    "names", [[tag.lower()], [tag, tag.lower()], [tag.lower(), tag]]
)
def test_case_variant_is_never_a_pull_target(monkeypatch, names):
    factory = Mock()
    monkeypatch.setattr(registry, "HTTPConnection", factory)
    response = factory.return_value.getresponse.return_value
    response.status = 200
    response.read.return_value = json.dumps(
        {"models": [{"name": name, "digest": digest} for name in names]}
    ).encode()
    assert registry.catalog(False)[0]["status"] == "unknown"


def test_progress_and_exclusion(runtime, monkeypatch):
    inventory, conn = runtime
    inventory.side_effect = [{}, {tag: digest}]

    def events():
        yield b'{"completed":1000000,"total":3000000}'
        assert models.job["active"] and "1.0 / 3.0 MB" in models.job["message"]
        assert client.post("models", json=pull).status_code == 409
        yield b'{"status":"success"}'

    conn.getresponse.return_value.readline.side_effect = events()
    client.post("models", json=pull)
    assert models.job["message"] == "Installed"


@pytest.mark.parametrize("installed", [True, False])
def test_cancel_transfer(runtime, installed):
    inventory, conn = runtime
    inventory.side_effect = [{}, {tag: digest} if installed else {}]

    def events():
        yield b'{"completed":1,"total":4}'
        op = models.job["operation"]
        assert models.job["completed"] == 1
        assert (
            client.request("DELETE", "models", json={"operation": "stale"}).status_code
            == 409
        )
        for _ in range(2):
            assert (
                client.request("DELETE", "models", json={"operation": op}).status_code
                == 202
            )
        assert models.gate.locked()
        assert models.job["total"] is None
        yield b""

    conn.getresponse.return_value.readline.side_effect = events()
    client.post("models", json=pull)
    conn.sock.shutdown.assert_called_once()
    conn.request.assert_called_once()
    assert not models.gate.locked()
    assert models.job["message"].startswith(
        "Installed before" if installed else "Download canceled"
    )
    assert (
        client.request(
            "DELETE", "models", json={"operation": models.job["operation"]}
        ).status_code
        == 409
    )


def test_fifo_handoff_and_stale_dequeue(runtime, monkeypatch):
    inventory, conn = runtime
    workers = []

    def spawn(target, args, daemon):
        return Mock(start=lambda: workers.append(lambda: target(*args)))

    monkeypatch.setattr(models, "Thread", spawn)
    first = client.post("models", json=pull).json()

    def add(_):
        return client.post("models", json=dict(pull, id="8b")).status_code

    with ThreadPoolExecutor(4) as pool:
        assert sorted(pool.map(add, range(4))) == [202, 409, 409, 409]
    (second,) = client.get("models").json()["queue"]

    def drop(entry, **kwargs):
        return client.request(
            "DELETE", "models/queue", json={"operation": entry["operation"]}, **kwargs
        ).status_code

    discard = client.post("models", json=dict(pull, id="qwen35-4b")).json()
    assert drop(discard, headers={"sec-fetch-site": "cross-site"}) == 422
    assert client.request("DELETE", "models/queue", content="{}").status_code == 422
    assert drop(discard) == 200
    assert drop(discard) == 409
    skip = client.post("models", json=dict(pull, id="gemma4-12b")).json()
    last = client.post("models", json=dict(pull, id="qwen3-14b")).json()
    assert client.get("models").json()["queue"] == [second, skip, last]
    inventory.return_value = {registry.MODELS[skip["id"]]["tag"]: digest}
    assert client.post("models", json=dict(remove, id=skip["id"])).status_code == 409
    assert len(workers) == 1
    observed = []

    def events():
        observed.append((models.job["operation"], models.gate.locked()))
        yield b'{"error":"private"}'
        observed.append((models.job["operation"], models.gate.locked()))
        observed.append(drop(second))
        observed.append(
            client.request(
                "DELETE", "models", json={"operation": first["operation"]}
            ).status_code
        )
        observed.append(
            client.request(
                "DELETE", "models", json={"operation": second["operation"]}
            ).status_code
        )
        yield b""
        observed.append((models.job["operation"], models.gate.locked()))
        inventory.return_value[registry.MODELS[last["id"]]["tag"]] = digest
        yield b'{"status":"success"}'

    conn.getresponse.return_value.readline.side_effect = events()
    workers[0]()
    assert observed == [
        (first["operation"], True),
        (second["operation"], True),
        409,
        409,
        202,
        (last["operation"], True),
    ]
    assert conn.request.call_count == 3
    conn.sock.shutdown.assert_called_once()
    status = client.get("models").json()
    assert not status["queue"] and not models.gate.locked()
    assert status["job"]["message"] == "Installed"
    results = status["outcomes"]
    assert "unverified" in results["4b"]["message"]
    assert "canceled" in results["8b"]["message"]
    assert "Skipped" in results[skip["id"]]["message"]
    assert results[discard["id"]]["message"] == "Removed from queue."


def test_delayed_duplicate_cannot_requeue_after_removal(runtime, monkeypatch):
    inventory, _ = runtime
    monkeypatch.setattr(models, "Thread", Mock())
    client.post("models", json=pull)
    duplicate = dict(pull, id="8b")

    def interleave():
        inventory.side_effect = None
        entry = client.post("models", json=duplicate).json()
        assert (
            client.request(
                "DELETE", "models/queue", json={"operation": entry["operation"]}
            ).status_code
            == 200
        )
        return {}

    inventory.side_effect = interleave
    assert client.post("models", json=duplicate).status_code == 409
    assert not models.queue


def test_refresh_if_completion_during_discovery(runtime, monkeypatch):
    def finish(fake):
        models.outcomes = {"4b": {"message": "Installed"}}
        return []

    monkeypatch.setattr(registry, "catalog", finish)
    assert client.get("models").json()["refresh"]
