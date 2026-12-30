"""Local-only HTTP workflow. Local records and curated model management."""

import os
from . import tasks, models, categories, registrations
from .workbench import gate, router, recover, MAX_TRIALS, DEFAULT_MODEL
from contextlib import asynccontextmanager
from pathlib import Path
from ipaddress import IPv4Address

import psycopg
from psycopg.types.json import Jsonb
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import ValidationError

from . import data, storage, analysis, registry
from .schemas import Created, Generate, History, Import, Report, Review

API = "/api/v1"


def model():
    if os.getenv("MODEL_PROVIDER") == "fake":
        return "fake"
    tag = os.getenv("MODEL_TAG") or registry.MODELS[DEFAULT_MODEL]["tag"]
    return tag if any(tag == m["tag"] for m in registry.MODELS.values()) else None


@asynccontextmanager
async def lifespan(app):
    storage.setup(data.chunks())
    recover()
    yield


app = FastAPI(
    title="Yellow Magpie Nest", lifespan=lifespan, docs_url=None, redoc_url=None
)
app.include_router(router, prefix=API)
app.include_router(models.router, prefix=API)
app.include_router(categories.router, prefix=API)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["localhost", str(IPv4Address(127 << 24 | 1))],
)


def error(status, code, key=None):
    message = {
        404: "Record not found.",
        409: "Incident already exists.",
        422: "Use a catalog scenario or unmodified synthetic fixture.",
        502: "Invalid model response.",
        503: "Local dependency unavailable or busy.",
        504: "Model request timed out.",
    }
    return JSONResponse(
        {"code": code, "message": message[status], "incident_id": key},
        status_code=status,
    )


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    if request.url.path.startswith(
        (API + "/models/register", API + "/models/registrations/")
    ):
        return JSONResponse(
            {
                "detail": "Invalid local profile request. Refresh Models and select again."
            },
            status_code=422,
        )
    return error(422, "invalid_input")


@app.exception_handler(psycopg.Error)
async def unavailable(request, exc):
    return error(503, "storage_unavailable")


@app.middleware("http")
async def local_only(request, call_next):
    if request.method in {"POST", "PATCH", "DELETE"}:
        if (
            request.url.path in (API + "/categories", API + "/categories/validate")
            and int(request.headers.get("content-length", "0")) > categories.MAX_BYTES
        ):
            return JSONResponse(
                {
                    "detail": f"Category files must be at most {categories.MAX_BYTES} bytes."
                },
                status_code=413,
            )
        if (
            request.headers.get("sec-fetch-site", "same-origin")
            not in ("same-origin", "none")
            or "transfer-encoding" in request.headers
            or int(request.headers.get("content-length", "0")) > 65536
        ):
            return error(422, "invalid_input")
        if (
            request.url.path.endswith(
                ("/incidents", "/runs", "/models", "/models/register")
            )
            or request.method == "DELETE"
        ) and request.headers.get("content-type", "").split(";")[
            0
        ] != "application/json":
            return error(422, "invalid_input")
    response = await call_next(request)
    if request.url.path.startswith(
        (API + "/runs", API + "/models", API + "/catalog", API + "/categories")
    ):
        response.headers["Cache-Control"] = "no-store"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    )
    return response


@app.get(API + "/catalog")
def catalog():
    return {
        "scenarios": data.SCENARIOS,
        "model": model() or "Unconfigured",
        "models": registrations.catalog(os.getenv("MODEL_PROVIDER") == "fake"),
        "default_model": DEFAULT_MODEL,
        "max_trials": MAX_TRIALS,
        "templates": data.templates(),
        "case_suites": data.case_suites() + tasks.catalog() + categories.catalog(),
        "suites": {
            split: [
                dict(scenario=c["scenario"], seed=c["seed"])
                for c in data.cases(split)[:3]
            ]
            for split in ("dev", "heldout")
        },
    }


@app.get(API + "/evaluation")
def evaluation():
    with storage.connect() as db:
        return {
            "rows": [
                row[0]
                for row in db.execute(
                    "SELECT results FROM evaluation ORDER BY split,model,rag"
                )
            ]
        }


@app.get(API + "/incidents")
def listing():
    with storage.connect() as db:
        rows = db.execute("""SELECT i.id,i.title,i.payload->>'occurred_at',
        (SELECT id FROM reports WHERE incident=i.id ORDER BY sequence DESC LIMIT 1)
        FROM incidents i ORDER BY i.sequence DESC""")
        return {
            "items": [
                dict(id=i, title=title, occurred_at=t, latest_report_id=r)
                for i, title, t, r in rows
            ]
        }


def load(key):
    with storage.connect() as db:
        row = db.execute("SELECT payload FROM incidents WHERE id=%s", (key,)).fetchone()
        return row[0] if row else None


@app.get(
    API + "/incidents/{key}", response_model=History, response_model_exclude_unset=True
)
def detail(key: str):
    incident = load(key)
    if not incident:
        return error(404, "missing_incident")
    with storage.connect() as db:
        rows = db.execute(
            "SELECT payload,reviewed FROM reports WHERE incident=%s ORDER BY sequence DESC",
            (key,),
        )
        return {"incident": incident, "reports": [dict(p, reviewed=r) for p, r in rows]}


def run(incident, initial=False):
    key = incident["id"]
    if not gate.acquire(blocking=False):
        return error(503, "busy", None if initial else key)
    try:
        tag = model()
        if not tag or (
            tag != "fake"
            and not any(
                m["tag"] == tag and m["status"] == "installed"
                for m in registry.catalog(False)
            )
        ):
            return error(503, "unsupported_model")
        if initial:
            with storage.connect() as db:
                if not db.execute(
                    "INSERT INTO incidents(id,payload) VALUES (%s,%s) ON CONFLICT DO NOTHING RETURNING id",
                    (key, Jsonb(incident)),
                ).fetchone():
                    return error(409, "duplicate", key)
        elif not load(key):
            return error(404, "missing_incident")
        result = analysis.analyze(incident, storage.retrieve(incident), tag)
        Report.model_validate(result)
        with storage.connect() as db:
            db.execute(
                "INSERT INTO reports(id,incident,payload) VALUES (%s,%s,%s)",
                (result["id"], key, Jsonb(result)),
            )
        return {"incident": incident, "report": result} if initial else result
    except analysis.AnalysisError as exc:
        return error(exc.status, exc.code, key)
    except ValidationError:
        return error(502, "invalid_model_output", key)
    except psycopg.Error:
        return error(503, "storage_unavailable", key)
    finally:
        gate.release()


@app.post(
    API + "/incidents",
    status_code=201,
    response_model=Created,
    response_model_exclude_unset=True,
)
def create(body: Generate | Import):
    if isinstance(body, Generate):
        if body.scenario not in data.SCENARIOS:
            return error(422, "invalid_scenario")
        incident = data.generate(body.scenario, body.seed)
    else:
        incident = body.incident.model_dump(mode="json", exclude_unset=True)
    return run(incident, True)


@app.post(API + "/incidents/{key}/analyses", status_code=201, response_model=Report)
def retry(key: str):
    incident = load(key)
    return run(incident) if incident else error(404, "missing_incident")


@app.patch(API + "/reports/{key}", response_model=Report)
def review(key: str, body: Review):
    with storage.connect() as db:
        row = db.execute(
            "UPDATE reports SET reviewed=true WHERE id=%s RETURNING payload", (key,)
        ).fetchone()
        return dict(row[0], reviewed=True) if row else error(404, "missing_report")


@app.get("/incidents", include_in_schema=False)
def original_incidents():
    return RedirectResponse("/#incidents")


@app.get("/evaluation", include_in_schema=False)
def original_evaluation():
    return RedirectResponse("/#evaluation")


dist = Path("frontend/dist")
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True))

if __name__ == "__main__":
    import uvicorn
    import socket

    uvicorn.run(app, host=socket.inet_ntoa(bytes(4)), port=8040, access_log=False)
