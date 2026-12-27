"""Verify saved references and reconstruct metrics without model weights."""

import json
from statistics import mean, median

from study import HERE, K, LIMIT, corpus

data = json.loads((HERE / "results.json").read_text())
chunks = {ref: chunk for ref, chunk, _ in corpus()}
assert len(chunks) == data["chunks"]
gold = (HERE / "gold.txt").read_text().splitlines()
assert len(gold) == len((HERE / "questions.txt").read_text().splitlines()) == 10
targets = []
for target in gold:
    p, n = target.split(":")
    matches = []
    for ref, body in chunks.items():
        path, span = ref.split(":")
        lo, hi = map(int, span.split("-"))
        if p == path and lo <= int(n) <= hi:
            assert int(n) - lo + 1 < len(body.splitlines())
            matches.append(ref)
    assert len(matches) == 1
    targets.extend(matches)
assert len(data["results"]) == 30
for method in "ABC":
    rows = [r for r in data["results"] if r["method"] == method]
    assert [r["question"] for r in rows] == list(range(1, 11))
    ranks = []
    for row, target in zip(rows, targets):
        refs = row["refs"]
        assert len(set(refs)) == len(refs) == K
        assert sum(len(chunks[r].encode()) for r in refs) == row["bytes"] <= LIMIT
        ranks.append(refs.index(target) + 1 if target in refs else 0)
    print(
        method,
        ranks,
        "hits",
        sum(bool(r) for r in ranks),
        "MRR",
        mean(1 / r if r else 0 for r in ranks),
    )
    print(
        "mean bytes",
        mean(r["bytes"] for r in rows),
        "median first/warm ms",
        median(r["ms"][0] for r in rows),
        median(median(r["ms"][1:]) for r in rows),
    )
