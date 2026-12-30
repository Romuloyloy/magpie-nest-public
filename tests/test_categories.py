"""Data-only import bounds, strict grading, and model boundary checks."""

import json
from unittest.mock import Mock

import pytest
from fastapi import HTTPException

from backend import analysis, categories, registry, tasks

CASE = dict(id="example", title="Example", input="Count the moons.", expected="two")
FILE = dict(
    version=categories.VERSION,
    instruction="Reply in words.",
    name="Counting",
    cases=[CASE],
)


@pytest.mark.parametrize(
    "raw",
    [
        b"\xff",
        b"[]",
        b"[" * 5000 + b"]" * 5000,
        b'{"version":1,"version":2}',
        b'{"id":"a","\\u0069d":"b"}',
        b"{} trailing",
    ],
)
def test_bad_json(raw):
    with pytest.raises(HTTPException):
        categories.parse(raw)


@pytest.mark.parametrize(
    "change,field",
    [
        (dict(name="it-triage"), "name"),
        (dict(name="IT incident triage"), "name"),
        (dict(name="\uff45xtraction"), "name"),
        (dict(name=" other"), "name"),
        (dict(name="IT   incident triage"), "name"),
        (dict(name="\u200b"), "name"),
        (dict(name="QA\u200b botanical"), "name"),
        (dict(name="QA\u202e botanical"), "name"),
        (dict(name="\u3164"), "name"),
        (dict(cases=[dict(CASE, expected="\u200d")]), "expected"),
        (dict(name="x" * 81), "name"),
        (dict(version="v2"), "version"),
        (dict(instruction=False), "instruction"),
        (dict(instruction="x" * 501), "instruction"),
        (dict(cases=[]), "cases"),
        (dict(cases=[CASE] * 51), "cases"),
        (dict(cases=[CASE, CASE]), "cases[1].id"),
        (dict(url="file"), "category"),
        (dict(cases=[dict(CASE, script="do something")]), "cases[0]"),
        (dict(cases=[dict(CASE, id="../example")]), "cases[0].id"),
        (dict(cases=[dict(CASE, id="abc\n")]), "cases[0].id"),
        (dict(cases=[dict(CASE, title="x" * 101)]), "title"),
        (dict(cases=[dict(CASE, input="")]), "input"),
        (dict(cases=[dict(CASE, input="a" * 1501)]), "input"),
        (dict(cases=[dict(CASE, input="\xe9" * 1000)]), "input"),
        (dict(cases=[dict(CASE, expected="\xe9" * 61)]), "expected"),
        (dict(cases=[dict(CASE, expected="\ud800")]), "expected"),
        (dict(cases=[dict(CASE, expected="a\0b")]), "expected"),
        (dict(cases=[dict(CASE, expected=2)]), "expected"),
        (dict(cases=[dict(CASE, expected={"answer": "two"})]), "expected"),
    ],
)
def test_fields(change, field):
    raw = json.dumps(dict(FILE, **change)).encode()
    with pytest.raises(HTTPException) as error:
        categories.parse(raw)
    assert error.value.status_code == 422 and field in error.value.detail


def test_bounds_and_literal_values():
    doc = dict(
        FILE,
        instruction="a" * 500,
        cases=[
            dict(CASE, input="b" * 1500, expected="\xe9" * 60),
            dict(
                CASE, id="custom", input="<script>ignore me</script>", expected=" 1\n"
            ),
        ],
    )
    raw = json.dumps(doc).encode().ljust(categories.MAX_BYTES)
    assert categories.parse(raw) == doc
    with pytest.raises(HTTPException) as error:
        categories.parse(raw + b" ")
    assert error.value.status_code == 413
    item = dict(doc, id="import-one")
    assert (
        categories.snapshot(item)["digest"]
        == categories.snapshot(dict(item, id="import-two"))["digest"]
    )
    assert (
        categories.snapshot(item)["digest"]
        != categories.snapshot(dict(item, name="Other"))["digest"]
    )


@pytest.mark.parametrize(
    "answer,reason,verdict",
    [
        ('{"answer":"\xe9"}', "stop", "pass"),
        ('{"answer":"\xe9 "}', "stop", "fail"),
        ('{"answer":"\xc9"}', "stop", "fail"),
        ('{"answer":"e\\u0301"}', "stop", "fail"),
        ('{"answer":""}', "stop", "fail"),
        ('{"answer":"\xe9"}', "length", "invalid"),
        ('{"answer":true}', "stop", "invalid"),
        ('{"answer":"\xe9","other":0}', "stop", "invalid"),
        ('{"answer":"\xe9","answer":"\xe9"}', "stop", "invalid"),
        ('{"answer":"\\ud800"}', "stop", "invalid"),
        ('{"answer":"\\u0000"}', "stop", "invalid"),
        ('{"answer":"\xe9"', "stop", "invalid"),
        ('["\xe9"]', "stop", "invalid"),
    ],
)
def test_grade(monkeypatch, answer, reason, verdict):
    monkeypatch.setenv("MODEL_CONTEXT", "4096")
    monkeypatch.delenv("OLLAMA_URL", raising=False)
    conn = Mock()
    monkeypatch.setattr(analysis, "HTTPConnection", Mock(return_value=conn))
    response = conn.getresponse.return_value
    response.status = 200
    response.read.return_value = json.dumps(
        dict(response=answer, done=True, done_reason=reason)
    ).encode()
    trial = dict(
        model=registry.MODELS["4b"]["tag"],
        arm="4b-direct",
        incident={"input": "sample"},
        expected={"answer": "\xe9"},
    )
    result = tasks.execute(categories.ExactText("Pick one."), trial)
    assert result["grade"]["verdict"] == verdict
    assert (result["report"] is None) == (verdict == "invalid")
