"""Run from repository root. Rank first, score separately."""

import ast
import json
import re
import sqlite3
import subprocess
import sys
from pathlib import Path
from time import perf_counter as clock

BASE = "81a86970e46715cd18daf3f83ccc9e9d7d643939"
HERE = Path(__file__).parent
K = 5
LIMIT = 12000
STOP = set(
    "a an and are against by do does for from how if in into is of on or the to what where with".split()
)


def terms(s):
    return [
        w
        for w in re.findall("[a-z0-9]+", re.sub("([a-z])([A-Z])", r"\1 \2", s).lower())
        if w not in STOP
    ]


def corpus():
    def git(*args):
        return subprocess.check_output(["git", *args]).decode()

    for p in git("ls-tree", "-r", "--name-only", BASE).splitlines():
        if not (
            p.endswith((".py", ".tsx", ".ts", ".md", ".sql", ".yaml", ".yml"))
            or p == "Dockerfile"
        ):
            continue
        if p.startswith(".") and p != ".github/workflows/ci.yml":
            continue
        text = git("show", BASE + ":" + p)
        lines = text.splitlines(True)
        i = 0
        while i < len(lines):
            end = min(i + 28, len(lines))
            while end > i + 1 and len("".join(lines[i:end]).encode()) > 2200:
                end -= 1
            label = f"{p}:{i + 1}-{end}"
            yield (
                label,
                (label + "\n" + "".join(lines[i:end]))
                .encode()[: LIMIT // K]
                .decode(errors="ignore"),
                text,
            )
            i = end


def symbols(rows):
    defs = {}
    refs = []
    for i, (label, chunk, text) in enumerate(rows):
        p, span = label.split(":")
        lo, hi = map(int, span.split("-"))
        names = set()
        if p.endswith(".py"):
            if lo == 1:
                tree = list(ast.walk(ast.parse(text)))
            for node in tree:
                if lo <= getattr(node, "lineno", 0) <= hi:
                    if isinstance(
                        node, (ast.FunctionDef, ast.ClassDef, ast.AsyncFunctionDef)
                    ):
                        defs.setdefault(node.name, set()).add(i)
                    elif isinstance(node, (ast.Name, ast.Attribute)):
                        names.add(node.id if isinstance(node, ast.Name) else node.attr)
        if p.endswith((".ts", ".tsx")):
            for name in re.findall(
                r"\b(?:function|class|const|interface|type)\s+(\w+)", chunk
            ):
                defs.setdefault(name, set()).add(i)
            names.update(re.findall(r"\b\w+\b", chunk))
        refs.append(names)
    return defs, refs


def encoder():
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer

    tok = Tokenizer.from_file(".local/tokenizer.json")
    tok.enable_truncation(max_length=256)
    tok.enable_padding()
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 3
    session = ort.InferenceSession(
        ".local/model.onnx", opts, providers=["CPUExecutionProvider"]
    )

    def encode(texts):
        out = []
        for start in range(0, len(texts), 8):
            batch = tok.encode_batch(texts[start : start + 8])
            ids = np.array([x.ids for x in batch], dtype=np.int64)
            mask = np.array([x.attention_mask for x in batch], dtype=np.int64)
            vectors = session.run(
                None,
                dict(
                    input_ids=ids,
                    attention_mask=mask,
                    token_type_ids=np.zeros_like(ids),
                ),
            )[0]
            v = (vectors * mask[:, :, None]).sum(1)
            out.extend(v / np.linalg.norm(v, axis=1, keepdims=True))
        return np.array(out)

    return encode


def rank():
    start = clock()
    rows = list(corpus())
    times = {"source": clock() - start}
    start = clock()
    db = sqlite3.connect(":memory:")
    db.execute("create virtual table docs using fts5(body)")
    db.executemany(
        "insert into docs values (?)", ((" ".join(terms(c)),) for _, c, _ in rows)
    )
    times["fts"] = clock() - start
    start = clock()
    defs, refs = symbols(rows)
    times["symbols"] = clock() - start
    start = clock()
    encode = encoder()
    vectors = encode([c for _, c, _ in rows])
    times["semantic"] = clock() - start

    def search(q, m):
        words = set(terms(q))
        lex = {
            i - 1: -s
            for i, s in db.execute(
                "select rowid,rank from docs where docs match ?",
                (" OR ".join(sorted(words)),),
            )
        }

        def order(scores):
            return sorted(scores, key=lambda i: (-scores[i], i))

        if m == "A":
            return order(lex)
        if m == "B":
            scores = lex.copy()
            scale = max(lex.values(), default=1)
            for name, targets in defs.items():
                shared = words.intersection(terms(name))
                if not shared:
                    continue
                boost = scale * len(shared) / len(words)
                for i in targets:
                    scores[i] = scores.get(i, 0) + boost
                for i, names in enumerate(refs):
                    if name in names:
                        scores[i] = scores.get(i, 0) + boost / 4
            return order(scores)
        sem = dict(enumerate(vectors @ encode([q])[0]))
        fused = {}
        for listing in (order(lex), order(sem)):
            for pos, i in enumerate(listing, 1):
                fused[i] = fused.get(i, 0) + 1 / (60 + pos)
        return order(fused)

    data = dict(chunks=len(rows), index_seconds=times, results=[])
    for n, q in enumerate((HERE / "questions.txt").read_text().splitlines(), 1):
        for m in "ABC":
            elapsed = []
            for _ in range(4):
                start = clock()
                ids = search(q, m)[:K]
                elapsed.append(round(1000 * (clock() - start), 3))
            data["results"].append(
                dict(
                    question=n,
                    method=m,
                    ms=elapsed,
                    bytes=sum(len(rows[i][1].encode()) for i in ids),
                    refs=[rows[i][0] for i in ids],
                )
            )
    print(json.dumps(data, indent=2))


def score():
    gold = (HERE / "gold.txt").read_text().splitlines()
    for row in json.loads((HERE / "results.json").read_text())["results"]:
        p, line = gold[row["question"] - 1].split(":")
        hit = 0
        for i, ref in enumerate(row["refs"], 1):
            path, span = ref.split(":")
            lo, hi = map(int, span.split("-"))
            if path == p and lo <= int(line) <= hi:
                hit = i
                break
        print(
            row["question"], row["method"], hit, row["bytes"], sorted(row["ms"][1:])[1]
        )


if __name__ == "__main__":
    score() if sys.argv[1:] == ["score"] else rank()
