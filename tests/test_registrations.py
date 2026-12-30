"""Local inventory and compatibility boundaries. No runtime or database required."""

import json
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from backend import registry, registrations, runner, tasks, categories
from backend.app import app

TAG = "example:tiny"
DIGEST = "a" * 64
ROW = dict(name=TAG, model=TAG, digest=DIGEST)
INFO = dict(
    capabilities=["completion"],
    template="{{ .Prompt }}",
    details={"family": "llama"},
    model_info={"general.architecture": "llama"},
)
PROFILE = registrations.profile(
    ("local-" + "b" * 32, TAG, DIGEST, "local-v1"), {TAG: DIGEST}
)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("MODEL_PROVIDER", "ollama")
    monkeypatch.setattr(registrations, "saved", lambda: [])
    return TestClient(app, base_url="http://localhost/api/v1/")


def test_candidates(client, monkeypatch):
    rows = [ROW]
    http = Mock()
    monkeypatch.setattr(registry, "HTTPConnection", http)
    conn = http.return_value
    resp = conn.getresponse.return_value
    resp.status = 200
    resp.read.side_effect = lambda size: json.dumps(dict(models=rows)).encode()

    def choices():
        return client.get("models/candidates").json()["candidates"]

    for tag in (
        "x/y:t",
        "../x:t",
        "https://other",
        "UPPER:t",
        "bad:cloud",
        "x:remote",
        "odd",
        "x:1;echo",
        "x:" + "y" * 49,
        "gpt-oss:1",
        "qwen3:4b-q4_k_m",
    ):
        rows[:] = [dict(ROW, name=tag, model=tag)]
        assert choices() == []
    for bad in (
        dict(model="other:t"),
        dict(remote_host="host"),
        dict(remote_model="model"),
        dict(digest="bad"),
        dict(digest=next(iter(registry.REFERENCE))),
    ):
        rows[:] = [dict(ROW, **bad)]
        assert choices() == []
    for other in (
        dict(ROW, digest="c" * 64),
        dict(ROW, name="x:y", model="x:y"),
        dict(ROW, name=registry.MODELS["4b"]["tag"]),
    ):
        rows[:] = [ROW, other]
        assert choices() == []
    rows[:] = [
        dict(name=f"test:{i}", model=f"test:{i}", digest=f"{i:064x}") for i in range(33)
    ]
    assert len(choices()) == 32 and client.get("models/candidates").json()["limited"]
    assert all(c.args == ("GET", "/api/tags") for c in conn.request.call_args_list)
    monkeypatch.setenv("MODEL_PROVIDER", "fake")
    conn.reset_mock()
    assert client.get("models/candidates").status_code == 409
    assert client.post("models/register", json={"candidate": DIGEST}).status_code == 409
    assert len(client.get("models").json()["profiles"]) == 9
    conn.request.assert_not_called()


def test_gate_and_stale_inventory(client, monkeypatch):
    rows = [ROW]
    runtime = Mock(
        side_effect=lambda name=None: dict(models=rows) if name is None else INFO
    )
    monkeypatch.setattr(registry, "local_request", runtime)
    (candidate,) = client.get("models/candidates").json()["candidates"]
    body = dict(candidate=candidate["candidate"])
    for bad in (
        dict(body, tag=TAG),
        dict(candidate=TAG),
        dict(url="url"),
        dict(body, action="pull"),
    ):
        response = client.post("models/register", json=bad)
        assert response.status_code == 422 and isinstance(
            response.json()["detail"], str
        )
    rows.clear()
    assert client.post("models/register", json=body).status_code == 409
    assert all(not c.args for c in runtime.call_args_list)
    runtime.side_effect = [dict(models=[ROW]), INFO, dict(models=[])]
    assert client.post("models/register", json=body).status_code == 409
    assert runtime.call_args_list[-2].args == (TAG,)
    monkeypatch.setattr(registrations, "saved", lambda: [()] * 8)
    assert client.post("models/register", json=body).status_code == 409


@pytest.mark.parametrize(
    "bad",
    [
        dict(template=" "),
        dict(template="constant"),
        dict(template="{{ .Response }}"),
        dict(details={"family": " "}),
        dict(capabilities=[]),
        dict(capabilities=["embedding"]),
        dict(capabilities=["completion", "embedding"]),
        dict(capabilities="completion"),
        dict(model_info={"general.architecture": "gptoss"}),
        dict(details={"family": "bert"}),
        dict(system="Override"),
        dict(messages=[{"role": "system"}]),
        dict(remote_host="remote"),
        dict(remote_model="remote"),
        dict(model_info={}),
    ],
)
def test_incompatible_show(client, monkeypatch, bad):
    runtime = Mock(
        side_effect=[dict(models=[ROW]), dict(models=[ROW]), dict(INFO, **bad)]
    )
    monkeypatch.setattr(registry, "local_request", runtime)
    (candidate,) = client.get("models/candidates").json()["candidates"]
    assert (
        client.post(
            "models/register", json=dict(candidate=candidate["candidate"])
        ).status_code
        == 422
    )


def test_no_grade_on_drift(monkeypatch):
    suite = categories.ExactText("Match the letter.")
    trial = dict(
        model=TAG,
        arm=PROFILE["id"] + "-direct",
        incident={"input": "x"},
        expected={"answer": "x"},
    )
    generate = Mock(return_value=dict(output={"answer": "x"}))
    monkeypatch.setattr(tasks, "generate", generate)
    score = Mock()
    monkeypatch.setattr(categories.ExactText, "score", score)
    runtime = Mock(
        side_effect=[None, dict(models=[ROW]), INFO, dict(models=[ROW]), None]
    )
    monkeypatch.setattr(registry, "local_request", runtime)
    with pytest.raises(runner.IdentityError):
        tasks.execute(suite, trial, PROFILE)
    generate.assert_not_called()
    with pytest.raises(runner.IdentityError):
        tasks.execute(suite, trial, PROFILE)
    generate.assert_called_once()
    score.assert_not_called()


@pytest.mark.parametrize(
    "template",
    [
        "{% for message in messages %}{{ message['content'] }}{% endfor %}",
        '{{ messages[0]["content"] }}',
        "{{- prompt | trim }}",
        "{{ messages[-1].content }}",
        "{%- for message in messages %}{{- 'user' + message.content + 'end' }}{% endfor %}",
        "{{ range .Messages }}{{ .Content }}{{ end }}",
        "{{ $.Prompt }}",
        "{{ range $i, $message := .Messages }}{{ if $message.Role }}{{ $message.Content }}{{ end }}{{ end }}",
    ],
)
def test_input_template(template):
    assert registrations.compatible(dict(INFO, template=template))


@pytest.mark.parametrize(
    "template",
    [
        "{# {{ prompt }} #}constant",
        "{{/* .Prompt */}}",
        "{{ 'prompt' }}",
        "{{ $ignored := .Prompt }}STATIC",
        "{{ range .Messages }}{{ .Content | len }}{{ end }}",
        "{{ len .Prompt }}",
        "{% for message in messages %}{{ message['content'] | length }}{% endfor %}",
        """{% for message in messages %}{{ "message['content']" }}{% endfor %}""",
        "{{ other.prompt }}",
        "{{ range .Messages }}{{ .Role }}{{ end }}",
        "{{ range .Messages }}{{ if .Content }}constant{{ end }}{{ end }}",
        "{{ range .Messages }}{{ end }}{{ .Content }}",
        "{% if messages[0].role %}hello{% endif %}",
        "{% for message in unrelated %}{{ message.content }}{% endfor %}",
        "{% for message in messages %}{{ message.role }}{% endfor %}",
    ],
)
def test_non_input_template(template):
    assert not registrations.compatible(dict(INFO, template=template))
