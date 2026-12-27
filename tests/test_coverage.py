"""IT section recall measures the request independently of the answer."""

import json
from unittest.mock import Mock

import pytest

from backend import analysis, data, runner, scoring


@pytest.mark.parametrize(
    "reference,matched,missed",
    [("R01", ["R01"], []), ("R01,R02", ["R01"], ["R02"]), ("R02", [], ["R02"])],
)
def test_recall(reference, matched, missed):
    result = {"trace": {"sections": ["R01", "R03"]}}
    coverage = scoring.coverage({"chunk_id": reference}, result, True, [])
    assert coverage["matched"] == matched
    assert coverage["missed"] == missed
    assert coverage["total"] == len(matched + missed)
    assert scoring.coverage({}, result, True, [])["state"] == "ungraded"


def test_labels_and_absent_calls():
    book = data.chunks()
    mapping = {section["id"]: section["service"] for section in book}
    cases = data.cases("dev") + data.cases("heldout")
    assert len(cases) == 40
    for row in cases:
        fake = {"model": "fake"}
        c = scoring.coverage(row, fake, True, book)
        assert c["state"] == "fake" and "total" not in c
        if row["scenario"] == "telemetry":
            assert c["label"] == "no_relevant"
        elif row["abstain"]:
            assert c["label"] == "ambiguous"
        else:
            assert mapping[row["chunk_id"]] == row["scenario"]
            assert c["label"] == "supported"
    guard = {"report": {"inspection": {"mode": "guard"}}}
    assert scoring.coverage({}, guard, True, [])["state"] == "missing"
    assert scoring.coverage({}, guard, True, book)["state"] == "guard"
    assert scoring.coverage({}, {}, True, book)["state"] == "unconfirmed"
    assert scoring.coverage({}, {}, False, [])["state"] == "disabled"


def test_after_trim_on_rejected_output(monkeypatch):
    monkeypatch.setenv("MODEL_CONTEXT", "4096")
    monkeypatch.delenv("OLLAMA_URL", raising=False)
    conn = Mock()
    monkeypatch.setattr(analysis, "HTTPConnection", Mock(return_value=conn))
    conn.getresponse.return_value.status = 200
    conn.getresponse.return_value.read.return_value = b'{"done":true,"response":"{}"}'
    incident = data.generate("checkout", 0)
    reference = scoring.expected(incident)
    first, second = data.chunks()[:2]
    candidates = [second, dict(first, text="oversized" * 600)]
    result = runner.execute(incident, candidates, "4b", False)
    body = conn.request.call_args.args[2]
    prompt = json.loads(body)["prompt"]
    assert "R02" in prompt and "R01" not in prompt
    assert result["trace"]["trimmed"] == 1
    assert result["status"] == "invalid"
    saved = json.dumps(result)
    c = scoring.coverage(reference, result, True, candidates)
    assert c["missed"] == ["R01"] and not c["matched"]
    assert json.dumps(result) == saved
