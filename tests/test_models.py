import json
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
    monkeypatch.setattr(models, "job", None)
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
