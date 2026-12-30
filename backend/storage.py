"""PostgreSQL stores immutable JSON snapshots. Retrieval uses CPU feature hashing."""

import hashlib
import json
import os
import re
from pathlib import Path

import psycopg

ENCODER = "word-hash-v1"
DIM = 512


def embed(text):
    vector = [0] * DIM
    for word in set(re.findall("[a-z0-9]+", text.lower())):
        if len(word) > 2 and word not in {
            "the",
            "and",
            "with",
            "for",
            "from",
            "after",
            "was",
            "this",
            "are",
            "has",
            "service",
        }:
            vector[
                int.from_bytes(hashlib.sha256(word.encode()).digest()[:4], "big") % DIM
            ] += 1
    return str(vector)


def connect():
    return psycopg.connect(connect_timeout=5)


def setup(chunks):
    with connect() as db:
        for migration in ("001.sql", "002.sql", "003.sql", "004.sql"):
            db.execute(Path(__file__).with_name(migration).read_text())
        db.execute("LOCK TABLE library IN EXCLUSIVE MODE")
        db.execute("DELETE FROM library")
        for part in chunks:
            db.execute(
                "INSERT INTO library VALUES (%s,%s,%s,%s,%s::vector)",
                (
                    part["id"],
                    part["service"],
                    ENCODER,
                    json.dumps(part),
                    embed(part["heading"] + " " + part["text"]),
                ),
            )


def top_k():
    return max(1, min(5, int(os.getenv("RETRIEVAL_TOP_K", "3"))))


def retrieve(incident, *, limit=None):
    query = embed(" ".join(x["text"] for x in incident["observations"]))
    with connect() as db:
        rows = db.execute(
            """SELECT payload,1-(embedding <=> %s::vector) AS score
            FROM library WHERE service=ANY(%s) AND encoder=%s
            ORDER BY score DESC,id LIMIT %s""",
            (
                query,
                incident["service_candidates"],
                ENCODER,
                top_k() if limit is None else limit,
            ),
        ).fetchall()
        return [item for item, score in rows if 0.08 <= score <= 1.00001]
