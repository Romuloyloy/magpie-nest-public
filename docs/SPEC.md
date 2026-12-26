# Product and shared contracts

Approved v1. The integrator owns strict Python schemas and FastAPI OpenAPI. The React client mirrors the wire types. Contract changes require tests in both layers.

## Review workflow

Generate a fictional incident or import a synthetic JSON record. Automatically analyze it against local runbooks. Show impact, diagnosis and recommended human check alongside the source excerpts. A reviewer can follow each claim back to the incident timeline or runbook section and mark the report reviewed. That mark records inspection only. No shell, remediation, infrastructure connections or external APIs.

## JSON contract

All fields required unless optional. Reject extra keys. IDs are opaque synthetic strings unique within their collection. Times are UTC ISO 8601. Text is plain and nonempty. The demo accepts only the versioned fictional service catalog and synthetic templates with bounded parameters. Reject arbitrary logs and free-form uploads.

| Object | Fields and rules |
| --- | --- |
| Incident | id, occurred_at, service_candidates (nonempty list of catalog IDs), observations (1–50 Observation records) |
| Observation | id, at, service (candidate ID), kind (event, log, metric or ticket), text (rendered template, up to 500 characters). Metrics also require name, finite numeric value and unit |
| Runbook chunk | id, runbook_id, revision, service, heading, text. Immutable per revision |
| Claim | text, citations (nonempty list of distinct source IDs) |
| Report | id, incident_id, created_at, model (configured tag or fake, nullable for legacy reports), severity (critical, high, medium, low or unknown), affected_service (candidate ID or unknown), classification_sources (source IDs), status (answered or abstained), diagnosis and recommendation (each Claim or null), reason (text or null), sources (Source list), reviewed (boolean initially false) |
| Source | id, kind (observation or runbook), excerpt (exact source text), reference (observation ID or chunk ID), revision (null for observation) |

Critical means a full outage, high means major partial loss, medium means degraded performance and low means advisory only. Use unknown for indeterminate fields. Require observation support for known classifications. An answer needs both classifications, observed symptoms cited in the diagnosis, a runbook-backed recommendation and null reason. Abstain on weak, missing or conflicting evidence with both claims null and an explicit gap. The server builds sources from the current incident and retrieved chunks only. Reject invented IDs. Semantic support is assessed separately in evaluation.

## HTTP under /api/v1

- GET /catalog returns scenarios and the current model tag. GET /evaluation returns rows with model, rag, split, cases, accuracy (joint severity and service fraction), coverage (answer fraction), errors (rejected outputs), seconds (median latency) and additional score details.
- POST /incidents accepts exactly one of {seed: integer from 0 through 2147483647, scenario: catalog key} or {incident: Incident}. Persist valid input and run analysis synchronously. Return 201 with {incident, report}. Duplicate incident ID returns 409. Generate deterministic IDs from scenario, seed and fixture version.
- GET /incidents returns {items: [{id, occurred_at, latest_report_id}]} newest first, with null for pending or failed analysis. GET /incidents/{id} returns {incident, reports} including previous attempts that produced a report.
- POST /incidents/{id}/analyses retries against stored input, appending a new Report on 201. PATCH /reports/{id} with {reviewed: true} is idempotent and returns the updated Report on 200.
- Errors use {code, message, incident_id} with nullable ID and fixed safe messages. Return 404 for absent IDs, 422 for invalid input, 502 for invalid provider output, 503 for unavailable dependencies and 504 for timeouts. Include the stored incident ID for retry after analysis failure. Never persist a malformed report or mark failures as abstentions.

The interface must distinguish loading, empty, retryable error, abstained and answered states. Preserve earlier reports on retry. Provide keyboard navigation, visible focus, text severity labels and readable narrow-screen evidence panels.
