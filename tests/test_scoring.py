import pytest

from backend import data
from backend.analysis import analyze
from backend.scoring import expected, grade


def test_all_reference_variants_and_custom_seeds():
    variants = set()
    for split in ("dev", "heldout"):
        for row in data.cases(split):
            service, seed = row["scenario"], row["seed"]
            variants.add((service, seed % 5))
            for custom in (seed, seed % 5, seed + 12345):
                incident = data.generate(service, custom)
                assert expected(incident) == dict(row, split=split)
                assert incident == data.generate(service, custom)
    assert variants == {(s, v) for s in data.SCENARIOS for v in range(5)}


def test_immutable_reference_and_reject_changed_evidence():
    incident = data.generate("checkout", data.MAX_SEED)
    expected(incident).clear()
    assert expected(incident)["seed"] == 1602
    incident["observations"][0]["text"] = "Different event"
    with pytest.raises(ValueError):
        expected(incident)


@pytest.mark.parametrize("arm", ["control", "4b", "8b"])
def test_classification_only(arm):
    gold = expected(data.generate("checkout", 0))
    report = dict(
        status="answered",
        severity="critical",
        affected_service="checkout",
        diagnosis={"text": "Unrelated claim"},
    )
    result = grade(gold, report, arm)
    assert result["verdict"] == "pass"
    assert "manually" in result["reason"]
    assert ("No operational report" in result["reason"]) == (arm == "control")
    for field, wrong in (
        ("severity", "low"),
        ("affected_service", "archive"),
        ("status", "abstained"),
    ):
        miss = grade(gold, {**report, field: wrong}, arm)
        assert miss["verdict"] == "fail"
        assert wrong in miss["reason"]
    for invalid in (
        None,
        {},
        dict(report, status="timeout"),
        dict(report, severity=None),
    ):
        assert grade(gold, invalid, arm)["verdict"] == "invalid"


def test_guard_abstention_is_distinct_from_fake_prediction():
    incident = data.generate("telemetry", 0)
    gold = expected(incident)
    report = analyze(incident, [], "fake")
    result = grade(gold, report, "8b")
    assert result["verdict"] == "pass"
    assert "Application guard" in result["reason"]
    assert grade(gold, dict(report, status="answered"), "8b")["verdict"] == "fail"
    assert grade(gold, dict(report, severity="low"), "8b")["verdict"] == "fail"
    incident = data.generate("checkout", 0)
    result = grade(expected(incident), analyze(incident, data.chunks(), "fake"), "4b")
    assert "Fake provider" in result["reason"]
