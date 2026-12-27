import pytest

from backend import grounded as qa


@pytest.mark.parametrize("case", qa.CASES.values())
def test_packet(case):
    text, gold = case["input"], case["expected"]
    assert qa.prompt(text).endswith(text)
    assert "expected" not in qa.prompt(text)
    qa.validate(gold, text)
    assert qa.score(gold, gold) == ""
    mock = qa.fake(text)
    qa.validate(mock, text)
    if gold["answer"] is None:
        guess = {"answer": text.split()[1], "citation": "A"}
        qa.validate(guess, text)
        assert "Abstention required" in qa.score(guess, gold)
    else:
        doc = text.splitlines()["AB".index(gold["citation"])]
        assert gold["answer"] in doc
        assert qa.score(mock, gold)
        wrong = dict(gold, citation="B" if gold["citation"] == "A" else "A")
        qa.validate(wrong, text)
        assert "cited document" in qa.score(wrong, gold)


def test_distractor_is_valid_but_incorrect():
    case = qa.CASES["returns"]
    result = {"answer": "7 days", "citation": "A"}
    qa.validate(result, case["input"])
    assert qa.score(result, case["expected"])


@pytest.mark.parametrize(
    "output",
    [
        None,
        {},
        {"answer": "30 days"},
        {"answer": "30 days", "citation": "C"},
        {"answer": "30 days", "citation": None},
        {"answer": None, "citation": "A"},
        {"answer": "10 days", "citation": "A"},
        {"answer": "window", "citation": "A"},
        {"answer": 7, "citation": "A"},
        {"answer": " ", "citation": "A"},
        {"answer": None, "citation": None, "extra": 1},
    ],
)
def test_invalid(output):
    with pytest.raises(ValueError):
        qa.validate(output, qa.CASES["returns"]["input"])


@pytest.mark.parametrize(
    "slug,fragment",
    [
        ("returns", "0 days"),
        ("storage", "8 degrees Celsius"),
        ("revision", "0 seats"),
        ("packing", "added envelopes"),
        ("returns", " 30 days"),
        ("returns", "30 days "),
    ],
)
def test_reject_fragments(slug, fragment):
    case = qa.CASES[slug]
    with pytest.raises(ValueError):
        qa.validate(dict(case["expected"], answer=fragment), case["input"])


@pytest.mark.parametrize("slug,phrase", [("revision", "60"), ("packing", "envelopes")])
def test_incomplete_but_valid_spans(slug, phrase):
    case = qa.CASES[slug]
    output = dict(case["expected"], answer=phrase)
    qa.validate(output, case["input"])
    assert qa.score(output, case["expected"])
