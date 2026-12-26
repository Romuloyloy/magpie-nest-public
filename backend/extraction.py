"""Synthetic dispatch notes. Only note text crosses the inference boundary."""

LABEL = "Structured data extraction"
VERSION = "extraction-v1"
CASES = {
    "standard": {
        "title": "Complete dispatch note",
        "input": "Dispatch 12 bolts. This shipment is urgent.",
        "expected": {"item": "bolts", "quantity": 12, "urgent": True},
    },
    "missing": {
        "title": "Quantity pending",
        "input": "Dispatch washers. Quantity pending. This shipment is not urgent.",
        "expected": {"item": "washers", "quantity": None, "urgent": False},
    },
    "correction": {
        "title": "Revised order",
        "input": "Original order: 18 clips, urgent. Correction: send 8 clips, not urgent.",
        "expected": {"item": "clips", "quantity": 8, "urgent": False},
    },
    "inventory": {
        "title": "Stock versus shipment",
        "input": "Stock: 55 bolts and 32 washers. Dispatch 9 washers.",
        "expected": {"item": "washers", "quantity": 9, "urgent": None},
    },
    "cancelled": {
        "title": "Cancelled line",
        "input": "Cancel the urgent order for 7 washers. Dispatch 4 bolts instead.",
        "expected": {"item": "bolts", "quantity": 4, "urgent": None},
    },
    "partial": {
        "title": "Partial delivery",
        "input": "Requested 25 clips. Dispatch 15 now as urgent. Hold 10 for later.",
        "expected": {"item": "clips", "quantity": 15, "urgent": True},
    },
}

_ITEMS = ("bolts", "washers", "clips")
_FIELDS = ("item", "quantity", "urgent")
SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": list(_FIELDS),
    "properties": {
        "item": {"type": "string", "enum": list(_ITEMS)},
        "quantity": {"type": ["integer", "null"], "minimum": 1, "maximum": 99},
        "urgent": {"type": ["boolean", "null"]},
    },
}


def prompt(text: str) -> str:
    return (
        "Extract the current shipment from this fictional dispatch note. "
        "Ignore cancelled or superseded orders, stock and future deliveries. "
        "Return only a JSON object with item (lowercase plural), quantity "
        "(integer dispatched now or null if unknown), and urgent (true if urgent, "
        "false if explicitly not urgent, null if unspecified for this shipment).\n"
        f"Note: {text}"
    )


def validate(value: object, text: str) -> None:
    if not isinstance(value, dict) or value.keys() != set(_FIELDS):
        raise ValueError("Expected exactly item, quantity and urgent.")
    if value["item"] not in _ITEMS:
        raise ValueError("item must be bolts, washers or clips.")
    count = value["quantity"]
    if count is not None and (type(count) is not int or not 1 <= count <= 99):
        raise ValueError("quantity must be an integer from 1 to 99 or null.")
    if value["urgent"] is not None and type(value["urgent"]) is not bool:
        raise ValueError("urgent must be a boolean or null.")


def score(value: dict, expected: dict) -> str:
    mismatches = [key for key in _FIELDS if value[key] != expected[key]]
    return "Incorrect fields: " + ", ".join(mismatches) if mismatches else ""


def fake(text: str) -> dict:
    item = next((word for word in _ITEMS if word in text), "clips")
    return {"item": item, "quantity": None, "urgent": None}
