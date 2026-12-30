"""Bounded single-process experiment queue. All saved results are snapshots."""

import os
from datetime import datetime, timezone
from threading import Lock
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, HTTPException
from psycopg.types.json import Jsonb
from pydantic import Field, StrictBool

from . import (
    registrations,
    analysis,
    categories,
    data,
    registry,
    runner,
    scoring,
    storage,
    tasks,
)
from .schemas import Generate, Strict

router = APIRouter()
gate = Lock()
MAX_TRIALS = 12
DEFAULT_MODEL = "8b"
ACTIVE = ("running", "stopping")


class Choice(Strict):
    id: str = Field(max_length=64)
    seed: int = Field(strict=True, ge=0, le=data.MAX_SEED)


class Plan(Generate):
    prompt_version: str = "triage-v2"
    suite: Literal["single", "dev", "heldout", "custom"]
    suite_id: str | None = Field(default=None, max_length=64)
    cases: list[Choice] | None = Field(default=None, max_length=5)

    custom_input: dict | None = None

    @property
    def imported(self):
        return (self.suite_id or "").startswith("import-")

    def resolve(self, imported=None):
        direct = categories.ExactText if imported else tasks.SUITES.get(self.suite_id)
        if imported:
            require(self.suite == "custom" and self.custom_input is None)
        require(
            self.prompt_version == direct.VERSION
            if direct
            else self.prompt_version in ("triage-v2", "triage-v3", "triage-v4")
        )
        if self.custom_input is not None:
            require(
                direct
                and self.suite == "custom"
                and self.scenario == self.suite_id
                and self.seed == 0
                and self.cases == [Choice(id="custom", seed=0)]
            )
            try:
                return [tasks.custom_case(self.suite_id, self.custom_input)]
            except ValueError:
                raise HTTPException(
                    422, "Check the custom source, length and expected fields."
                ) from None
        if self.suite != "custom":
            require(self.cases is None and self.suite_id is None)
            return (
                [self.model_dump()]
                if self.suite == "single"
                else data.cases(self.suite)[:3]
            )
        require(self.suite_id and self.cases and len(self.cases) in (1, 3, 5))
        require(len({c.id for c in self.cases}) == len(self.cases))
        suite = (
            categories.suite(imported)
            if imported
            else next(
                (
                    s
                    for s in data.case_suites() + tasks.catalog()
                    if s["id"] == self.suite_id
                ),
                None,
            )
        )
        require(suite)
        index = {c["id"]: c for c in suite["cases"]}
        resolved = []
        for choice in self.cases:
            item = index.get(choice.id)
            require(
                item
                and (
                    choice.seed == 0 if direct else choice.seed % 5 == item["seed"] % 5
                )
            )
            resolved.append(dict(item, seed=choice.seed))
        require(
            self.scenario == resolved[0]["scenario"]
            and self.seed == resolved[0]["seed"]
        )
        return resolved

    arms: list[str] | None = Field(default=None, min_length=1, max_length=MAX_TRIALS)
    models: list[str] | None = Field(default=None, min_length=1, max_length=MAX_TRIALS)
    retrieval: list[StrictBool] | None = Field(default=None, min_length=1, max_length=2)

    def configurations(self, available):
        if self.imported or self.suite_id in tasks.SUITES:
            require(self.arms is None and self.retrieval is None and self.models)
            require(
                len(set(self.models)) == len(self.models)
                and all(m in available for m in self.models)
            )
            return [m + "-direct" for m in self.models]
        if self.arms is not None:
            require(self.models is None and self.retrieval is None)
            require(
                len(set(self.arms)) == len(self.arms)
                and all(a in registry.ARMS for a in self.arms)
            )
            return self.arms
        require(self.models and self.retrieval)
        require(
            len(set(self.models)) == len(self.models)
            and all(m in available for m in self.models)
        )
        require(len(set(self.retrieval)) == len(self.retrieval))
        return [
            registry.arm(m, rag, available)
            for m in self.models
            for rag in self.retrieval
        ]


class Rename(Strict):
    title: str = Field(pattern=r"^[A-Za-z0-9 -]{1,60}$")


class Confirm(Strict):
    confirm: str
    count: int = Field(strict=True, ge=0)


def now():
    return datetime.now(timezone.utc).isoformat()


def require(ok, status=422):
    if not ok:
        raise HTTPException(
            status,
            {
                404: "Record missing",
                409: "Record changed or busy",
                422: "Check the experiment settings or confirmation",
                503: "Run or model change in progress. Check Models and retry later.",
            }[status],
        )


def summarize(run):
    metrics = {}
    for arm in run["arms"]:
        trials = [t for t in run["trials"] if t["arm"] == arm]
        counts = dict.fromkeys(
            (
                "pass",
                "fail",
                "invalid",
                "ungraded",
                "timeout",
                "cancelled",
                "abstain",
                "ollama",
                "guard",
                "fake",
            ),
            0,
        )
        for trial in trials:
            key = trial["grade"]["verdict"] if trial["grade"] else trial["status"]
            if key in counts:
                counts[key] += 1
            mode = ((trial["report"] or {}).get("inspection") or {}).get("mode")
            if mode in ("ollama", "guard", "fake"):
                counts[mode] += 1
            if (trial["report"] or {}).get("status") == "abstained":
                counts["abstain"] += 1
        metrics[arm] = dict(
            total=len(trials),
            eligible=sum(t.get("expected") is not None for t in trials),
            **counts,
        )
    run["metrics"] = metrics
    run["done"] = sum(t["status"] not in ("pending", "running") for t in run["trials"])
    return {k: v for k, v in run.items() if k != "trials"}


def save(db, run):
    summarize(run)
    db.execute(
        "UPDATE experiments SET snapshot=%s WHERE id=%s", (Jsonb(run), run["id"])
    )


def finish(db, run, status):
    for t in run["trials"]:
        if t["status"] == "running":
            t["status"] = "invalid"
        elif t["status"] == "pending":
            t["status"] = "cancelled"
    run.update(status=status, finished_at=now())
    save(db, run)


def recover():
    # Compose serves one application process. Never replay inference on startup.
    with storage.connect() as db:
        for (run,) in db.execute(
            "SELECT snapshot FROM experiments WHERE snapshot->>'status' IN ('running','stopping') FOR UPDATE"
        ).fetchall():
            finish(db, run, "failed")


def read(db, key):
    row = db.execute(
        "SELECT snapshot FROM experiments WHERE id=%s FOR UPDATE", (key,)
    ).fetchone()
    require(row, 404)
    return row[0]


def process(key, fake):
    try:
        cache = {}
        while True:
            with storage.connect() as db:
                run = read(db, key)
                if run["status"] == "stopping":
                    return finish(db, run, "cancelled")
                if run["status"] != "running":
                    return
                index = next(
                    (
                        i
                        for i, t in enumerate(run["trials"])
                        if t["status"] == "pending"
                    ),
                    None,
                )
                if index is None:
                    return finish(db, run, "completed")
                trial = run["trials"][index]
                trial["status"] = "running"
                save(db, run)

            # No database lock during retrieval or inference. Pass only the fixture.
            direct = tasks.SUITES.get(run.get("suite_id"))
            if "imported_category" in run:
                direct = categories.ExactText(run["imported_category"]["instruction"])
            profile = next(
                (
                    p
                    for p in run["profiles"]
                    if p.get("registered") and p["tag"] == trial["model"]
                ),
                None,
            )
            if direct:
                result = tasks.execute(direct, trial, profile)
            else:
                incident, arm = trial["incident"], trial["arm"]
                _, rag = registry.arm_info(arm)
                if rag and incident["id"] not in cache:
                    cache[incident["id"]] = storage.retrieve(
                        incident, limit=run["retrieval_top_k"]
                    )
                chunks = cache[incident["id"]] if rag else []
                result = runner.execute(
                    incident, chunks, arm, fake, trial["prompt_version"], profile
                )
                result["coverage"] = scoring.coverage(
                    trial["expected"], result, rag, chunks
                )
                if result["report"]:
                    result["grade"] = scoring.grade(
                        trial["expected"], result["report"], arm
                    )
            with storage.connect() as db:
                run = read(db, key)
                run["trials"][index].update(result)
                if result["status"] == "timeout":
                    return finish(db, run, "failed")
                if index + 1 == len(run["trials"]):
                    return finish(db, run, "completed")
                save(db, run)
    except runner.IdentityError:
        with storage.connect() as db:
            run = read(db, key)
            run["trials"][index].update(
                status="invalid",
                grade={
                    "verdict": "invalid",
                    "reason": "Local model identity or compatibility could not be verified. No answer accepted. Refresh Models.",
                },
            )
            finish(db, run, "failed")
    except Exception:
        # Never persist provider or database exception text.
        with storage.connect() as db:
            finish(db, read(db, key), "failed")
    finally:
        gate.release()


@router.get("/library/{suite_id}/{case_id}")
def library_case(suite_id: str, case_id: str):
    """Read the canonical example and reference, never saved or custom inputs."""
    suite = tasks.SUITES.get(suite_id)
    if suite:
        case = suite.CASES.get(case_id)
        require(case, 404)
        return dict(input=case["input"], expected=case["expected"])
    for group in data.case_suites():
        if group["id"] == suite_id:
            for case in group["cases"]:
                if case["id"] == case_id:
                    result = preview(case["scenario"], case["seed"])
                    return dict(**result, expected=scoring.expected(result["incident"]))
    raise HTTPException(404, "Unknown predefined case")


@router.get("/preview")
def preview(scenario: str, seed: int):
    require(scenario in data.SCENARIOS and 0 <= seed <= data.MAX_SEED)
    return dict(
        incident=data.generate(scenario, seed),
        library=[c for c in data.chunks() if c["service"] == scenario],
    )


@router.get("/expected/{key}")
def expected(key: str):
    with storage.connect() as db:
        row = db.execute("SELECT payload FROM incidents WHERE id=%s", (key,)).fetchone()
        require(row, 404)
        return scoring.expected(row[0])


@router.delete("/categories/{key}")
def delete_category(key: str, body: Strict):
    require(gate.acquire(False), 503)
    try:
        return categories.remove(key)
    finally:
        gate.release()


@router.post("/runs", status_code=202)
def start(plan: Plan, background: BackgroundTasks):
    fake = os.getenv("MODEL_PROVIDER") == "fake"
    require(gate.acquire(False), 503)
    try:
        available = {m["id"]: m for m in registrations.catalog(fake)}
        if any(
            registrations.LOCAL_ID.fullmatch(m) and m not in available
            for m in plan.models or []
        ):
            raise HTTPException(
                409, "A local profile is no longer registered. Choose another model."
            )
        arms = plan.configurations(available)
        # Resolve imports under the same gate as deletion, before freezing the run.
        imported = categories.get(plan.suite_id) if plan.imported else None
        direct = categories.ExactText if imported else tasks.SUITES.get(plan.suite_id)
        require(direct or plan.scenario in data.SCENARIOS)
        cases = plan.resolve(imported)
        if len(arms) * len(cases) > MAX_TRIALS:
            raise HTTPException(422, f"Choose at most {MAX_TRIALS} trials per run.")
        incidents = (
            cases
            if direct
            else [data.generate(c["scenario"], c["seed"]) for c in cases]
        )
        if imported:
            gold = {
                case["id"]: {"answer": case["expected"]} for case in imported["cases"]
            }
        selected = plan.models or list(dict.fromkeys(registry.ARMS[a][0] for a in arms))
        profiles = [available[key] for key in selected]
        if not fake and any(m["status"] != "installed" for m in profiles):
            raise HTTPException(
                409,
                "A selected model is missing or could not be verified locally. Refresh the catalog.",
            )
        retrieval = not direct and any(registry.arm_info(a)[1] for a in arms)
        try:
            for p in profiles:
                if p.get("registered"):
                    p["options"] = analysis.payload(
                        p["tag"], int(os.getenv("MODEL_CONTEXT", "4096")), "", {}
                    )["options"]
            limit = storage.top_k() if retrieval else None
        except ValueError:
            raise HTTPException(
                503, "Invalid context or retrieval configuration."
            ) from None
        trials = [
            dict(
                arm=arm,
                prompt_version=plan.prompt_version,
                incident=item,
                expected=gold[item["id"]]
                if imported
                else plan.custom_input.get("expected")
                if plan.custom_input is not None
                else direct.CASES[item["id"]]["expected"]
                if direct
                else scoring.expected(item),
                status="pending",
                model="fake"
                if fake
                else (
                    available[arm.removesuffix("-direct")]["tag"]
                    if direct
                    else available[registry.arm_info(arm)[0]]["tag"]
                ),
                elapsed_ms=None,
                report=None,
                grade=None,
            )
            for arm in arms
            for item in incidents
        ]
        run = dict(
            **plan.model_dump(exclude={"arms", "models", "retrieval"}),
            arms=arms,
            profiles=profiles,
            id=uuid4().hex,
            title="",
            created_at=now(),
            finished_at=None,
            status="running",
            total=len(trials),
            trials=trials,
            snapshot_version=1,
            benchmark_version="workbench-v1",
            scorer_version=f"{direct.VERSION}-exact-v1" if direct else "it-triage-v2",
            retrieval_version="pgvector-cosine-v1" if retrieval else None,
            retrieval_top_k=limit,
            fixture_version=direct.VERSION if direct else data.VERSION,
            encoder=None if direct else storage.ENCODER,
        )
        if imported:
            run.update(
                imported_category=categories.snapshot(imported),
                scorer_version=categories.SCORER,
            )
        if plan.suite == "custom":
            run["cases"] = (
                [dict(id="custom", seed=0, scenario=plan.suite_id)]
                if plan.custom_input
                else cases
            )
        summarize(run)
        with storage.connect() as db:
            db.execute(
                "INSERT INTO experiments(id,snapshot) VALUES (%s,%s)",
                (run["id"], Jsonb(run)),
            )
        background.add_task(process, run["id"], fake)
    except Exception:
        gate.release()
        raise
    return run


@router.get("/runs")
def listing():
    with storage.connect() as db:
        return {
            "items": [
                r[0]
                for r in db.execute(
                    "SELECT snapshot - 'trials' - 'custom_input' FROM experiments ORDER BY sequence DESC"
                )
            ]
        }


@router.get("/runs/{key}")
def detail(key: str):
    with storage.connect() as db:
        return read(db, key)


@router.post("/runs/{key}/cancel")
def cancel(key: str):
    with storage.connect() as db:
        run = read(db, key)
        require(run["status"] in ACTIVE, 409)
        run["status"] = "stopping"
        save(db, run)
        return summarize(run)


@router.patch("/runs/{key}")
def rename(key: str, body: Rename):
    title = body.title.strip()
    require(title)
    with storage.connect() as db:
        # Metadata only. Never rebuild historical metrics with today's rules.
        row = db.execute(
            "UPDATE experiments SET snapshot=jsonb_set(snapshot, '{title}', %s) "
            "WHERE id=%s RETURNING id",
            (Jsonb(title), key),
        ).fetchone()
        require(row, 404)
    return dict(title=title)


@router.patch("/incidents/{key}")
def rename_incident(key: str, body: Rename):
    title = body.title.strip()
    require(title)
    with storage.connect() as db:
        require(
            db.execute(
                "UPDATE incidents SET title=%s WHERE id=%s", (title, key)
            ).rowcount,
            404,
        )
    return dict(title=title)


@router.delete("/runs/{key}")
def delete_run(key: str, body: Confirm):
    require(key == body.confirm)
    with storage.connect() as db:
        run = read(db, key)
        require(run["status"] not in ACTIVE and run["total"] == body.count, 409)
        db.execute("DELETE FROM experiments WHERE id=%s", (key,))
    return {"deleted": True}


@router.delete("/incidents/{key}")
def delete_incident(key: str, body: Confirm):
    require(key == body.confirm)
    require(gate.acquire(False), 503)
    try:
        with storage.connect() as db:
            require(
                db.execute(
                    "SELECT id FROM incidents WHERE id=%s FOR UPDATE", (key,)
                ).fetchone(),
                404,
            )
            count = db.execute(
                "SELECT count(*) FROM reports WHERE incident=%s", (key,)
            ).fetchone()[0]
            require(count == body.count, 409)
            db.execute("DELETE FROM reports WHERE incident=%s", (key,))
            db.execute("DELETE FROM incidents WHERE id=%s", (key,))
        return {"deleted": True}
    finally:
        gate.release()
