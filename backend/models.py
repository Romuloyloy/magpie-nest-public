"""One in-process operation, serialized with both inference entry points."""

import json
import os
from socket import SHUT_RDWR
from threading import Lock, Thread
from uuid import uuid4
from time import monotonic
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict

from . import registry
from .workbench import gate

router = APIRouter()
# Immutable snapshots, replaced atomically by the sole writer. Inventory is
# authoritative after restart, never replay a download or removal automatically.
job = None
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


@router.get("/models")
def status():
    before = job
    rows = registry.catalog(os.getenv("MODEL_PROVIDER") == "fake")
    # If the operation finished during discovery, sample inventory again.
    if before is not job and job and not job["active"]:
        rows = registry.catalog(False)
    return {"profiles": rows, "job": job}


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


def perform(change):
    global job, transport
    pull = change.action == "download"
    tag = registry.MODELS[change.id]["tag"]
    message = "Change unverified. Check Ollama, disk space and network, then refresh before retrying."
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
                return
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
        try:
            actual = registry._inventory()
            if actual is not None:
                if pull and actual.get(tag):
                    message = (
                        "Installed before cancellation"
                        if job["canceling"]
                        else "Installed"
                    )
                elif tag not in actual:
                    if not pull:
                        message = "Removed"
                    elif job["canceling"]:
                        message = (
                            "Download canceled. Ollama may keep partial data for retry."
                        )
        finally:
            with control:
                job = {**job, "active": False, "message": message}
            gate.release()


@router.post("/models", status_code=202)
def change_model(change: Change):
    global job
    if (
        change.id not in registry.MODELS
        or os.getenv("MODEL_PROVIDER", "ollama") != "ollama"
    ):
        raise HTTPException(422, "Choose a curated local model in Ollama mode.")
    if not gate.acquire(False):
        raise HTTPException(
            409, "A run or model change is in progress. Refresh and retry later."
        )
    previous = job
    try:
        tag = registry.MODELS[change.id]["tag"]
        current = registry._inventory()
        if current is None:
            raise HTTPException(
                503, "Cannot reach local inventory. Check Ollama and refresh."
            )
        if change.action == "download":
            valid = tag not in current and change.confirm_digest is None
        else:
            valid = change.confirm_digest and current.get(tag) == change.confirm_digest
        if not valid:
            raise HTTPException(
                409, "Model state changed or unverified. Refresh before trying again."
            )
        job = {
            "operation": uuid4().hex,
            "action": change.action,
            "canceling": False,
            "finalizing": False,
            "total": None,
            "completed": None,
            "active": True,
            "id": change.id,
            "message": "Connecting to Ollama"
            if change.action == "download"
            else "Removing",
        }
        started = job
        Thread(target=perform, args=(change,), daemon=True).start()
        return started
    except Exception:
        job = previous
        gate.release()
        raise
