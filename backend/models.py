"""One in-process FIFO worker, serialized with both inference entry points."""

import json
from contextlib import contextmanager
import os
from socket import SHUT_RDWR
from threading import Lock, Thread
from uuid import uuid4
from time import monotonic
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from . import registry, registrations
from .schemas import Strict
from .workbench import gate

router = APIRouter()
# Immutable snapshots, replaced atomically by the sole writer. Inventory is
# authoritative after restart, never replay a download or removal automatically.
job = None
queue = []
outcomes = {}
control = Lock()
transport = None


class Cancel(BaseModel):
    model_config = ConfigDict(extra="forbid")
    operation: str


@router.delete("/models", status_code=202)
def cancel(request: Cancel):
    global job
    with control:
        if (
            not job
            or request.operation != job["operation"]
            or not job["active"]
            or job["action"] != "download"
        ):
            raise HTTPException(
                409, "That download is no longer active. Refresh to check installation."
            )
        if job["canceling"]:
            return job
        if job["finalizing"]:
            raise HTTPException(
                409, "Already finishing. Refresh to check installation."
            )
        job = {
            **job,
            "canceling": True,
            "total": None,
            "completed": None,
            "message": "Stopping download",
        }
        # HTTPResponse can own a buffered reader, so close alone may not interrupt it.
        if transport is not None:
            try:
                transport.shutdown(SHUT_RDWR)
            except OSError:
                pass
        return job


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    action: Literal["download", "remove"]
    confirm_digest: str | None = None


@router.delete("/models/queue")
def dequeue(request: Cancel):
    global outcomes
    # A waiting action must never become an unconfirmed active cancellation.
    with control:
        for entry in queue:
            if entry["operation"] == request.operation:
                queue.remove(entry)
                # Invalidate duplicate POSTs still checking inventory for this tag.
                result = {**entry, "active": False, "message": "Removed from queue."}
                outcomes = {**outcomes, entry["id"]: result}
                return entry
    raise HTTPException(409, "No longer waiting. Check the current download.")


@router.get("/models")
def status():
    fake = os.getenv("MODEL_PROVIDER") == "fake"
    with control:
        before = outcomes
    rows = registrations.catalog(fake)
    with control:
        return {
            "profiles": rows,
            "job": job,
            "queue": queue.copy(),
            "outcomes": outcomes,
            # A completion during discovery can make even an idle snapshot stale.
            "refresh": before is not outcomes,
        }


def stream(response):
    global job
    deadline = monotonic() + 4 * 3600
    while monotonic() < deadline:
        line = response.readline(16385)
        if not line or len(line) > 16384:
            break
        event = json.loads(line)
        if not isinstance(event, dict) or "error" in event:
            break
        stage = event.get("status")
        if stage == "success":
            return
        message = "Downloading layers"
        if stage in ("pulling manifest", "verifying sha256 digest", "writing manifest"):
            message = stage.capitalize()
        total, done = event.get("total"), event.get("completed")
        if (
            type(total) is int
            and type(done) is int
            and 0 <= done <= total <= 10**12
            and total
        ):
            message = f"Current layer: {done / 1e6:.1f} / {total / 1e6:.1f} MB"
        else:
            total = done = None
        with control:
            if job["canceling"]:
                raise InterruptedError
            job = {
                **job,
                "message": message,
                "completed": done,
                "total": total,
                "finalizing": job["finalizing"] or stage == "writing manifest",
            }
    raise ValueError("Incomplete download")


def perform(change, queued):
    global job, transport
    pull = change.action == "download"
    tag = registry.MODELS[change.id]["tag"]
    if queued:
        current = registry._inventory()
        if current is None or tag in current:
            if current and current.get(tag):
                return "Skipped. Already installed."
            return "Skipped. Could not verify installation. Refresh and retry."
    try:
        with registry.connection(120) as conn:
            if pull:
                conn.connect()
                with control:
                    if job["canceling"]:
                        raise InterruptedError
                    transport = conn.sock
            conn.request(
                "POST" if pull else "DELETE",
                "/api/pull" if pull else "/api/delete",
                json.dumps({"model": tag}),
                {"Content-Type": "application/json"},
            )
            response = conn.getresponse()
            if response.status != 200:
                raise ValueError
            if pull:
                stream(response)
    except Exception:
        # Never forward runtime errors containing paths or registry details.
        pass
    finally:
        with control:
            transport = None
            job = {
                **job,
                "finalizing": True,
                "total": None,
                "completed": None,
                "message": "Checking installation",
            }
    actual = registry._inventory()
    if actual is not None:
        if pull and actual.get(tag):
            return "Installed before cancellation" if job["canceling"] else "Installed"
        if tag not in actual:
            if not pull:
                return "Removed"
            if job["canceling"]:
                return "Download canceled. Ollama may keep partial data for retry."
    return "Change unverified. Check Ollama, disk space and network, then refresh before retrying."


def active_job(entry, action):
    return {
        **entry,
        "action": action,
        "canceling": False,
        "finalizing": False,
        "total": None,
        "completed": None,
        "active": True,
        "message": "Connecting to Ollama" if action == "download" else "Removing",
    }


def drain(change):
    global job, outcomes
    queued = False
    while True:
        try:
            message = perform(change, queued)
        except Exception:
            message = "Change unverified. Check local services and refresh."
        with control:
            job = {**job, "active": False, "message": message}
            outcomes = {**outcomes, change.id: job}
            if not queue:
                gate.release()
                return
            # Keep the inference gate through promotion, including inventory checks.
            job = active_job(queue.pop(0), "download")
            change = Change(id=job["id"], action="download")
            queued = True


@router.post("/models", status_code=202)
def change_model(change: Change):
    global job, outcomes
    if (
        change.id not in registry.MODELS
        or os.getenv("MODEL_PROVIDER", "ollama") != "ollama"
    ):
        raise HTTPException(422, "Choose a curated local model in Ollama mode.")
    tag = registry.MODELS[change.id]["tag"]
    pull = change.action == "download"
    with control:
        previous = outcomes.get(change.id)
        if (job and job["active"] and job["id"] == change.id) or any(
            item["id"] == change.id for item in queue
        ):
            raise HTTPException(409, "This model is already being changed.")
    current = registry._inventory()
    if current is None:
        raise HTTPException(
            503, "Cannot reach local inventory. Check Ollama and refresh."
        )
    if pull:
        valid = tag not in current and change.confirm_digest is None
    else:
        valid = change.confirm_digest and current.get(tag) == change.confirm_digest

    entry = {"id": change.id, "operation": uuid4().hex}
    with control:
        if not valid or previous is not outcomes.get(change.id):
            raise HTTPException(
                409, "Model state changed or unverified. Refresh before trying again."
            )
        if pull and job and job["active"] and job["action"] == "download":
            # Unique curated tags bound both the queue and outcome history.
            if any(registry.MODELS[item["id"]]["tag"] == tag for item in [job, *queue]):
                raise HTTPException(409, "Already downloading or queued.")
            queue.append(entry)
            return entry
        if not gate.acquire(False):
            raise HTTPException(
                409, "A run or model change is in progress. Refresh and retry later."
            )
        job = started = active_job(entry, change.action)
    try:
        Thread(target=drain, args=(change,), daemon=True).start()
        return started
    except Exception:
        with control:
            outcomes = outcomes.copy()
            for item in [job, *queue]:
                outcomes[item["id"]] = {
                    **item,
                    "active": False,
                    "message": "Unable to start. Retry manually.",
                }
            job = outcomes[change.id]
            queue.clear()
            gate.release()
        raise HTTPException(503, "Unable to start. Retry manually.") from None


class Register(Strict):
    candidate: str = Field(pattern="^[a-f0-9]{64}$")


def require_local():
    if os.getenv("MODEL_PROVIDER", "ollama") != "ollama":
        raise HTTPException(409, "Local registration requires Ollama.")


@contextmanager
def registration_change():
    require_local()
    if not gate.acquire(False):
        raise HTTPException(
            409, "A benchmark or model operation is active. Retry when idle."
        )
    try:
        yield
    finally:
        gate.release()


@router.get("/models/candidates")
def candidates():
    require_local()
    return registrations.candidates(registrations.saved())


@router.post("/models/register")
def register(body: Register):
    with registration_change():
        return registrations.register(body.candidate)


@router.delete("/models/registrations/{key}")
def unregister(key: str, body: Strict):
    with registration_change():
        return registrations.unregister(key)
