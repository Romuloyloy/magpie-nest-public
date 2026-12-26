"""Offline comparisons. Run inside the app container while the dashboard is idle."""

import argparse
import hashlib
import json
import os
import statistics
import time
from pathlib import Path
from http.client import HTTPConnection
from math import ceil

from psycopg.types.json import Jsonb
from pydantic import ValidationError

from backend import analysis, data, registry, storage
from backend.schemas import Report


def ratio(num, den):
    return round(num / den, 4) if den else None


def assess(gold, report, docs):
    answered = report.get("status") == "answered"
    abstained = report.get("status") == "abstained"
    service = report.get("affected_service") == gold["service"]
    severity = report.get("severity") == gold["severity"]
    try:
        Report.model_validate(report)
        valid = True
    except ValidationError:
        valid = False
    cause = check = False
    if answered and not gold["abstain"]:
        cause = gold["cause"] in report["diagnosis"]["text"].lower()
        check = gold["check"] in report["recommendation"]["text"].lower()
    links = report["recommendation"]["citations"] if answered else []
    return dict(
        answered=answered,
        abstained=abstained,
        expected_gap=gold["abstain"],
        service=service,
        severity=severity,
        joint=service and severity,
        production_valid=valid,
        cause_match=cause,
        check_match=check,
        gold_retrieved=any(d["id"] == gold["chunk_id"] for d in docs),
        guide_hit=gold["chunk_id"] in links,
        links=len(links),
    )


def summarize(rows):
    def count(key):
        return sum(r[key] for r in rows)

    n = len(rows)
    possible = n - count("expected_gap")
    correct = sum(r["abstained"] and r["expected_gap"] for r in rows)
    durations = sorted(r["seconds"] for r in rows)
    return dict(
        cases=n,
        accuracy=ratio(count("joint"), n),
        severity=ratio(count("severity"), n),
        service=ratio(count("service"), n),
        production_valid=ratio(count("production_valid"), n),
        errors=sum(bool(r["error"]) for r in rows),
        coverage=ratio(count("answered"), n),
        cause_keyword=ratio(count("cause_match"), possible),
        check_keyword=ratio(count("check_match"), possible),
        guide_recall=ratio(count("gold_retrieved"), possible),
        guide_precision=ratio(count("guide_hit"), count("links")),
        abstention_precision=ratio(correct, count("abstained")),
        abstention_recall=ratio(correct, count("expected_gap")),
        seconds=round(statistics.median(durations), 3),
        p95=durations[ceil(0.95 * n) - 1],
        tokens_per_second=ratio(
            sum(r["metrics"].get("eval_count", 0) for r in rows),
            sum(r["metrics"].get("eval_duration", 0) for r in rows) / 1e9,
        ),
        attempts_per_minute=ratio(n * 60, sum(durations)),
    )


def local_api(path, body=None):
    conn = HTTPConnection("ollama", 11434, timeout=30)
    try:
        conn.request(
            "GET" if body is None else "POST",
            "/api/" + path,
            json.dumps(body) if body else None,
        )
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError("Local model unavailable")
        return json.loads(response.read())
    finally:
        conn.close()


def run(model, rag, split, limit, save):
    selected = data.cases(split)[:limit]
    rows = []
    manifest = dict(
        model=model,
        rag=rag,
        split=split,
        context=int(os.getenv("MODEL_CONTEXT", "4096")),
        prompt=analysis.PROMPT_VERSION,
        encoder=storage.ENCODER,
        seed=42,
        temperature=0,
        corpus=json.loads(Path("fixtures/manifest.json").read_text())["sha256"],
        provider_hash=hashlib.sha256(
            Path(analysis.__file__).read_text().encode()
        ).hexdigest(),
    )
    if model != "fake":
        meta = next(
            (m for m in local_api("tags")["models"] if m["name"] == model), None
        )
        if not meta or meta.get("remote_host") or meta.get("remote_model"):
            raise SystemExit("Pull the exact local model tag first")
        manifest.update(
            digest=meta["digest"],
            quantization=meta["details"]["quantization_level"],
            runtime=local_api("version")["version"],
        )
    if split == "heldout" and model != "fake":
        warm = data.generate("search", 101)
        try:
            analysis.analyze(warm, storage.retrieve(warm) if rag else [], model, rag)
        except analysis.AnalysisError as exc:
            if exc.status != 502:
                raise
        manifest["warmup"] = analysis.last_metrics()
    for gold in selected:
        item = data.generate(gold["scenario"], gold["seed"])
        start = time.perf_counter()
        docs = storage.retrieve(item) if rag else []
        error = None
        try:
            report = analysis.analyze(item, docs, model, rag)
        except analysis.AnalysisError as exc:
            report = {}
            error = exc.code
        seconds = round(time.perf_counter() - start, 5)
        row = assess(gold, report, docs)
        row.update(
            id=item["id"],
            seconds=seconds,
            error=error,
            metrics=analysis.last_metrics(),
            diagnosis=report.get("diagnosis"),
            recommendation=report.get("recommendation"),
            classification_sources=report.get("classification_sources"),
            predicted=[report.get("severity"), report.get("affected_service")],
            expected=[gold["severity"], gold["service"]],
        )
        rows.append(row)
        if error and error != "invalid_model_output":
            raise SystemExit(error)
    summary = dict(model=model, rag=rag, split=split, **summarize(rows))
    if not rag:
        summary.update(guide_recall=None, guide_precision=None)
    print(json.dumps(dict(summary=summary, manifest=manifest, rows=rows)), flush=True)
    if save:
        with storage.connect() as db:
            db.execute(
                """INSERT INTO evaluation VALUES (%s,%s,%s,%s)
                ON CONFLICT (model,rag,split) DO UPDATE SET results=excluded.results""",
                (model, rag, split, Jsonb(summary)),
            )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--model",
        required=True,
        choices=["fake", registry.MODELS["4b"]["tag"], registry.MODELS["8b"]["tag"]],
    )
    parser.add_argument("--split", choices=["dev", "heldout"], default="dev")
    parser.add_argument("--no-rag", action="store_true")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--save", action="store_true")
    args = parser.parse_args()
    if args.limit is not None and (args.limit < 1 or args.split == "heldout"):
        parser.error("Use positive limits for development only")
    if args.model == "fake" and args.save:
        parser.error("Fake runs cannot populate the dashboard")
    try:
        run(args.model, not args.no_rag, args.split, args.limit, args.save)
    finally:
        if args.model != "fake" and any(
            m["name"] == args.model for m in local_api("ps")["models"]
        ):
            local_api(
                "generate", {"model": args.model, "keep_alive": 0, "stream": False}
            )


if __name__ == "__main__":
    main()
