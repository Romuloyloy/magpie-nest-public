"""Shared HTTP objects. Source text always comes from server snapshots."""

from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, AwareDatetime, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


Text = Annotated[str, Field(min_length=1, max_length=2000)]
Refs = Annotated[list[Text], Field(min_length=1)]


class Observation(Strict):
    id: Text
    at: AwareDatetime
    service: Text
    kind: Literal["log", "ticket", "event", "metric"]
    text: Annotated[str, Field(min_length=1, max_length=500)]
    name: Text | None = None
    value: float | int | None = None
    unit: Text | None = None

    @model_validator(mode="after")
    def check_metric(self):
        trio = [self.name, self.value, self.unit]
        if (self.kind == "metric" and None in trio) or (
            self.kind != "metric" and any(v is not None for v in trio)
        ):
            raise ValueError("Invalid metric fields")
        return self


class Incident(Strict):
    id: Text
    occurred_at: AwareDatetime
    service_candidates: Refs
    observations: Annotated[list[Observation], Field(min_length=1, max_length=50)]


class Generate(Strict):
    scenario: Text
    seed: Annotated[int, Field(strict=True, ge=0, le=2147483647)]


class Import(Strict):
    @model_validator(mode="before")
    @classmethod
    def canonical(cls, raw):
        from .data import validate_import

        if not isinstance(raw, dict) or not validate_import(raw.get("incident")):
            raise ValueError("Invalid fixture")
        return raw

    incident: Incident


class Review(Strict):
    reviewed: Literal[True]

    @model_validator(mode="before")
    @classmethod
    def explicit(cls, raw):
        if not isinstance(raw, dict) or raw.get("reviewed") is not True:
            raise ValueError("Explicit review required")
        return raw


class Source(Strict):
    id: Text
    kind: Literal["observation", "runbook"]
    excerpt: Text
    reference: Text
    revision: str | None


class Claim(Strict):
    text: Text
    citations: Refs


class Inspection(Strict):
    mode: Literal["ollama", "fake", "guard"]
    payload: dict | None
    output: dict | None


class Report(Strict):
    inspection: Inspection | None = None
    model: Text | None = None
    id: Text
    incident_id: Text
    created_at: AwareDatetime
    severity: Literal["critical", "high", "medium", "low", "unknown"]
    affected_service: Text
    classification_sources: list[Text]
    status: Literal["answered", "abstained"]
    diagnosis: Claim | None
    recommendation: Claim | None
    reason: Text | None
    sources: list[Source]
    reviewed: bool

    @model_validator(mode="after")
    def validate_evidence(self):
        kinds = {s.id: s.kind for s in self.sources}
        if len(kinds) != len(self.sources):
            raise ValueError("Duplicate source")

        def supported(ids, kind):
            return (
                len(ids) == len(set(ids))
                and set(ids) <= kinds.keys()
                and any(kinds[x] == kind for x in ids)
            )

        if (
            self.classification_sources
            or self.severity != "unknown"
            or self.affected_service != "unknown"
        ):
            if not supported(self.classification_sources, "observation"):
                raise ValueError("Missing classification evidence")
        if self.status == "answered":
            if (
                "unknown" in (self.severity, self.affected_service)
                or self.reason
                or not self.diagnosis
                or not self.recommendation
                or not supported(self.diagnosis.citations, "observation")
                or not supported(self.recommendation.citations, "runbook")
            ):
                raise ValueError("Unsupported answer")
        elif self.diagnosis or self.recommendation or not self.reason:
            raise ValueError("Invalid abstention")
        return self


class Created(Strict):
    incident: Incident
    report: Report


class History(Strict):
    incident: Incident
    reports: list[Report]
