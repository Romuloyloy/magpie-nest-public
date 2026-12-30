"""Local, immutable, data-only category imports and exact answer grading."""

from dataclasses import dataclass
import hashlib
import json
import re
import unicodedata
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from psycopg.types.json import Jsonb

from . import data, storage, tasks

router = APIRouter()
VERSION = "magpie-cases-v1"
SCORER = "exact-text-v1"
MAX_BYTES = 49152
MAX_CATEGORIES = 32


def check(condition, detail):
    if not condition:
        raise HTTPException(422, detail)


def unique_object(pairs):
    obj = dict(pairs)
    check(len(pairs) == len(obj), "Duplicate JSON field. Include each field once.")
    return obj


# Hangul fillers and braille blank are classified as letters or symbols.
BLANK_GLYPHS = "\u115f\u1160\u3164\uffa0\u2800"


def text_fields(obj, path, limits, extra=()):
    check(isinstance(obj, dict), f"{path} must be an object.")
    keys = set(limits).union(extra)
    check(
        set(obj) == keys,
        f"{path} must have exactly these fields: {', '.join(sorted(keys))}.",
    )
    for name, limit in limits.items():
        value = obj[name]
        check(
            isinstance(value, str)
            and len(value) <= limit
            and any(
                unicodedata.category(c)[0] in "LNPS" and c not in BLANK_GLYPHS
                for c in value
            ),
            f"{path}.{name} must be text up to {limit} characters with a visible letter, number, punctuation or symbol.",
        )
        check(
            not re.search(r"[\x00\ud800-\udfff]", value),
            f"{path}.{name} contains NUL or an invalid Unicode character.",
        )


def normalize(name):
    return " ".join(unicodedata.normalize("NFKC", name).casefold().split())


def parse(raw):
    if len(raw) > MAX_BYTES:
        raise HTTPException(413, f"Category files must be at most {MAX_BYTES} bytes.")
    try:
        doc = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
    except (ValueError, RecursionError):
        raise HTTPException(422, "Use valid UTF-8 JSON without deep nesting.") from None

    text_fields(
        doc, "category", {"version": 32, "name": 80, "instruction": 500}, ("cases",)
    )
    check(doc["version"] == VERSION, f"category.version must be {VERSION}.")
    name = doc["name"]
    check(name == name.strip(), "Remove surrounding whitespace from category.name.")
    check(
        all(
            unicodedata.category(c) not in {"Cc", "Cf"} and c not in BLANK_GLYPHS
            for c in name
        ),
        "Remove control characters, formatting characters and blank glyphs from category.name.",
    )
    reserved = {
        normalize(s[key])
        for s in data.case_suites() + tasks.catalog()
        for key in ("id", "label")
    }
    check(
        normalize(name) not in reserved, "category.name is reserved for the Core Set."
    )
    cases = doc["cases"]
    check(
        isinstance(cases, list) and 1 <= len(cases) <= 50,
        "category.cases must be an array of 1 to 50 cases.",
    )
    seen = set()
    for index, case in enumerate(cases):
        path = f"cases[{index}]"
        text_fields(
            case, path, {"id": 40, "title": 100, "input": 1500, "expected": 120}
        )
        key = case["id"]
        check(
            re.fullmatch(r"[a-z][a-z0-9-]{0,39}", key),
            f"{path}.id must start with a lowercase letter and use only a-z, digits and hyphens.",
        )
        check(key not in seen, f"{path}.id duplicates an earlier case ID.")
        seen.add(key)
        check(
            len((doc["instruction"] + case["input"]).encode()) <= 2000,
            f"{path}.input and instruction together must fit 2000 UTF-8 bytes.",
        )
        check(
            len(case["expected"].encode()) <= 120,
            f"{path}.expected must fit 120 UTF-8 bytes.",
        )
    return doc


async def upload(request: Request):
    if (
        request.headers.get("content-type", "").split(";")[0].strip().lower()
        != "application/json"
    ):
        raise HTTPException(415, "Upload the category as application/json.")
    return parse(await request.body())


def store(doc, *, commit):
    name = normalize(doc["name"])
    with storage.connect() as db:
        if commit:
            # Serialize the bounded count and name check through commit.
            db.execute("LOCK TABLE imported_categories IN EXCLUSIVE MODE")
        if db.execute(
            "SELECT 1 FROM imported_categories WHERE normalized_name=%s", (name,)
        ).fetchone():
            raise HTTPException(
                409, "category.name is already imported. Choose a different name."
            )
        if (
            db.execute("SELECT count(*) FROM imported_categories").fetchone()[0]
            >= MAX_CATEGORIES
        ):
            raise HTTPException(
                409, "Remove an imported category first. The limit is 32."
            )
        if not commit:
            return doc
        key = "import-" + uuid4().hex
        db.execute(
            "INSERT INTO imported_categories(id,normalized_name,document) VALUES (%s,%s,%s)",
            (key, name, Jsonb(doc)),
        )
        return dict(doc, id=key)


@router.post("/categories/validate")
def preview(doc: dict = Depends(upload)):
    return store(doc, commit=False)


@router.post("/categories", status_code=201)
def create(doc: dict = Depends(upload)):
    return store(doc, commit=True)


def require_id(key):
    if not re.fullmatch(r"import-[a-f0-9]{32}", key):
        raise HTTPException(
            404, "Choose an imported category. The Core Set is read-only."
        )


@router.get("/categories/{key}")
def get(key: str):
    require_id(key)
    with storage.connect() as db:
        row = db.execute(
            "SELECT document FROM imported_categories WHERE id=%s", (key,)
        ).fetchone()
    if not row:
        raise HTTPException(
            404, "Imported category no longer available. Refresh Cases."
        )
    return dict(row[0], id=key)


def remove(key):
    require_id(key)
    with storage.connect() as db:
        if not db.execute(
            "DELETE FROM imported_categories WHERE id=%s", (key,)
        ).rowcount:
            raise HTTPException(
                404, "Imported category already removed. Refresh Cases."
            )
    return {"deleted": True}


def suite(doc):
    key = doc["id"]
    return dict(
        id=key,
        label=doc["name"],
        version=VERSION,
        imported=True,
        instruction=doc["instruction"],
        cases=[
            dict(id=c["id"], title=c["title"], input=c["input"], scenario=key, seed=0)
            for c in doc["cases"]
        ],
    )


def catalog():
    with storage.connect() as db:
        return [
            suite(dict(doc, id=key))
            for key, doc in db.execute(
                "SELECT id,document FROM imported_categories ORDER BY sequence"
            )
        ]


def snapshot(doc):
    content = {k: v for k, v in doc.items() if k != "id"}
    encoded = json.dumps(
        content, sort_keys=True, ensure_ascii=False, separators=(",", ":")
    ).encode()
    return dict(
        id=doc["id"],
        name=doc["name"],
        version=VERSION,
        instruction=doc["instruction"],
        digest=hashlib.sha256(encoded).hexdigest(),
    )


@dataclass(frozen=True)
class ExactText:
    """Only the instruction and trial input reach generation."""

    instruction: str
    VERSION = VERSION
    SCHEMA = {
        "type": "object",
        "properties": {"answer": {"type": "string"}},
        "required": ["answer"],
        "additionalProperties": False,
    }

    def prompt(self, text):
        return (
            f"Task:\n{self.instruction}\n\nInput:\n{text}\n\n"
            'Return only a JSON object with one string field "answer". '
            "Use the exact answer, including case and whitespace, without commentary."
        )

    @staticmethod
    def fake(text):
        return {"answer": "simulation"}

    @staticmethod
    def validate(value, text):
        if (
            not isinstance(value, dict)
            or set(value) != {"answer"}
            or not isinstance(value["answer"], str)
            or re.search(r"[\x00\ud800-\udfff]", value["answer"])
        ):
            raise ValueError(
                "Expected a JSON object with only one valid text field, answer."
            )

    @staticmethod
    def score(value, expected):
        if value != expected:
            return "Answer differs. Exact text matching includes case, whitespace and Unicode."
