import json
from unittest.mock import Mock

import pytest

from backend import analysis, data, registry, runner, scoring


@pytest.fixture
def connection(monkeypatch):
    factory = Mock()
    monkeypatch.setenv("OLLAMA_URL", "http://ollama:11434")
    monkeypatch.setattr(registry, "HTTPConnection", factory)
    response = factory.return_value.getresponse.return_value
    response.status = 200
    return factory, response


def test_catalog(connection):
    factory, response = connection
    rows = [
        {"name": "qwen3:4b-q4_K_M", "digest": "a" * 64},
        {"name": "qwen3:8b-q4_K_M", "digest": "invalid"},
        {"name": "unrelated", "digest": "b" * 64},
        {"name": "qwen3.5:4b-q4_K_M", "remote_host": "remote", "digest": "c" * 64},
    ]
    response.read.return_value = json.dumps({"models": rows}).encode()
    profiles = registry.catalog(False)
    factory.assert_called_once_with("ollama", 11434, timeout=2)
    factory.return_value.request.assert_called_once_with("GET", "/api/tags")
    factory.return_value.close.assert_called_once()
    assert [p["status"] for p in profiles] == [
        "installed",
        "unknown",
        "unknown",
        "missing",
    ]
    assert [p["digest"] for p in profiles] == ["a" * 64, None, None, None]
    assert "unrelated" not in json.dumps(profiles)


@pytest.mark.parametrize(
    "body",
    [
        b"{",
        b"[]",
        b"{}",
        b'{"models":[{}]}',
        pytest.param(b"x" * 262145, id="oversize"),
    ],
)
def test_unavailable(connection, body):
    factory, response = connection
    response.read.return_value = body
    assert all(p["status"] == "unknown" for p in registry.catalog(False))
    factory.return_value.request.side_effect = TimeoutError()
    assert all(p["status"] == "unknown" for p in registry.catalog(False))


def test_no_network(connection, monkeypatch):
    factory, _ = connection
    assert all(p["status"] == "fake" for p in registry.catalog(True))
    monkeypatch.setenv("OLLAMA_URL", "https://example.invalid")
    assert all(p["status"] == "unknown" for p in registry.catalog(False))
    factory.assert_not_called()


def test_matrix(monkeypatch):
    assert list(registry.MODELS) == ["4b", "8b", "qwen35-4b", "ministral3-8b"]
    assert registry.arm("4b", False) == "control"
    assert len(registry.ARMS) == 8
    with pytest.raises(ValueError):
        registry.arm("custom", True)
    incident = data.generate("checkout", 0)
    capture = Mock(side_effect=analysis._fake)
    monkeypatch.setattr(analysis, "_ollama", capture)
    for key, (model, rag) in registry.ARMS.items():
        assert registry.arm(model, rag) == key
        trial = runner.execute(incident, data.chunks(), key, False)
        assert trial["status"] == "done"
        request = capture.call_args.args[0]
        assert request.model == registry.MODELS[model]["tag"]
        assert bool(request.documents) == rag
        assert request.observations == incident["observations"]
        grade = scoring.grade(scoring.expected(incident), trial["report"], key)
        assert ("No operational report" in grade["reason"]) == (not rag)


def test_reference_requires_matching_profile_and_digest(connection):
    _, response = connection
    digest = next(
        d for d, (key, _) in registry.REFERENCE.items() if key == "ministral3-8b"
    )
    response.read.return_value = json.dumps(
        {
            "models": [
                {"name": p["tag"], "digest": digest} for p in registry.MODELS.values()
            ]
        }
    ).encode()
    rows = registry.catalog(False)
    assert "6% CPU" in rows[-1]["runtime"]
    assert all(p["runtime"] == "Untested" for p in rows[:-1])
