"""Extractive questions over small synthetic document packets."""

import re

LABEL = "Grounded document Q&A"
VERSION = "grounded-v2"


def _case(title, question, a, b, answer=None, citation=None):
    return {
        "title": title,
        "input": f"[A] {a}\n[B] {b}\nQuestion: {question}",
        "expected": {"answer": answer, "citation": citation},
    }


CASES = {
    "returns": _case(
        "Return window",
        "How long is the return window for sealed kits?",
        "Opened kits can be exchanged within 7 days.",
        "Sealed kits can be returned within 30 days.",
        "30 days",
        "B",
    ),
    "storage": _case(
        "Storage temperature",
        "What temperature is required for dry storage?",
        "Dry storage requires 18 degrees Celsius.",
        "Cold storage requires 4 degrees Celsius.",
        "18 degrees Celsius",
        "A",
    ),
    "shipping": _case(
        "Delivery schedule",
        "Which weekday does express delivery arrive?",
        "Express parcels depart on Tuesday.",
        "Standard delivery arrives on Friday.",
    ),
    "revision": _case(
        "Revised capacity",
        "How many seats are allowed under the current rule?",
        "Retired rule: the hall allows 80 seats.",
        "Current rule: the hall allows 60 seats.",
        "60 seats",
        "B",
    ),
    "packing": _case(
        "Packing exception",
        "What packaging is required for fragile items?",
        "Fragile items require padded envelopes.",
        "Use paper sleeves for all other items.",
        "padded envelopes",
        "A",
    ),
    "cutoff": _case(
        "Booking deadline",
        "How far in advance must a new booking be made?",
        "Cancellations require 48 hours of notice.",
        "Booking changes require 24 hours of notice.",
    ),
}

SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["answer", "citation"],
    "properties": {
        "answer": {"type": ["string", "null"], "minLength": 1, "maxLength": 64},
        "citation": {"enum": ["A", "B", None]},
    },
}


def prompt(text: str) -> str:
    return (
        "Use only documents A and B. Return JSON with answer and citation. "
        "Copy the shortest exact phrase that answers the question. Use whole words, including units, counted nouns and required modifiers. Preserve "
        "case and omit punctuation. Cite its supporting document as A or B. "
        "If neither document states the answer, set both fields to null.\n" + text
    )


def contains_phrase(document: str, answer: str) -> bool:
    """Only complete words can support a reference or response."""
    return answer == answer.strip() and bool(
        re.search(r"(?<!\w)" + re.escape(answer) + r"(?!\w)", document)
    )


def validate(value: object, text: str) -> None:
    if not isinstance(value, dict) or set(value) != {"answer", "citation"}:
        raise ValueError("Expected exactly answer and citation.")
    answer, citation = value["answer"], value["citation"]
    if answer is None and citation is None:
        return
    if citation not in ("A", "B"):
        raise ValueError("Cite A or B for an answer, or return two nulls.")
    if not isinstance(answer, str) or not re.fullmatch(r"[A-Za-z0-9 ]{1,64}", answer):
        raise ValueError("Expected a short plain answer or two nulls.")
    # Membership guards output safety. Citation correctness is scored separately.
    documents = [
        line[4:] for line in text.splitlines() if line.startswith(("[A] ", "[B] "))
    ]
    if not answer.strip() or not any(contains_phrase(doc, answer) for doc in documents):
        raise ValueError(
            "Copy an exact whole-word phrase from one of the two documents."
        )


def score(value: dict, expected: dict) -> str:
    if value["answer"] != expected["answer"]:
        if expected["answer"] is None:
            return "The documents do not state the answer. Abstention required."
        if value["answer"] is None:
            return "Abstained despite an answer in the documents."
        return "Answer differs from the required exact phrase including units."
    if value["citation"] != expected["citation"]:
        return "Correct phrase, but the cited document does not support it."
    return ""


def fake(text: str) -> dict:
    return {"answer": None, "citation": None}
