import pytest

from backend import extraction


@pytest.mark.parametrize("case", extraction.CASES.values(), ids=extraction.CASES)
def test_fixtures(case):
    text = case["input"]
    expected = case["expected"]
    extraction.validate(expected, text)
    extraction.validate(extraction.fake(text), text)
    assert extraction.score(expected, expected) == ""
    assert extraction.prompt(text) == extraction.prompt("") + text
    assert set(expected) == set(extraction.SCHEMA["required"])


def test_valid_distractors_are_wrong_not_invalid():
    case = extraction.CASES["correction"]
    answer = {"item": "clips", "quantity": 18, "urgent": True}
    extraction.validate(answer, case["input"])
    assert (
        extraction.score(answer, case["expected"])
        == "Incorrect fields: quantity, urgent"
    )


def test_unknown_is_distinct_from_false():
    expected = extraction.CASES["inventory"]["expected"]
    assert (
        extraction.score({**expected, "urgent": False}, expected)
        == "Incorrect fields: urgent"
    )


@pytest.mark.parametrize(
    "bad",
    [
        {"item": "untrusted"},
        {"quantity": True},
        {"quantity": 0},
        {"quantity": 100},
        {"quantity": 3.5},
        {"urgent": 1},
        {"urgent": "false"},
        {"extra": None},
    ],
)
def test_reject_invalid_values(bad):
    with pytest.raises(ValueError):
        extraction.validate({**extraction.fake("bolts"), **bad}, "bolts")


@pytest.mark.parametrize("bad", [None, [], {"item": "clips", "urgent": True}])
def test_require_object_and_explicit_nulls(bad):
    with pytest.raises(ValueError):
        extraction.validate(bad, "clips")
