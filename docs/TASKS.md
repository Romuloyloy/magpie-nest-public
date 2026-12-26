# Three focused days

Checkpoint 0 is approved. The table below is the original sequencing plan. Actual ownership and outcomes follow.

## Implementation log

- Integrator owns backend/schemas.py, backend/app.py, backend/storage.py, backend/001.sql and Compose. Python contract validation, disposable database tests, live retry, review and source navigation passed. OpenAPI is served by FastAPI. Client types are maintained manually.
- Data worker owns backend/data.py, fixtures and runbooks. Two regenerations and manifest checks passed. AI worker owns backend/analysis.py and provider tests. The integrator added extractive checks after observing unsupported wording.
- UI worker owns frontend. The client passed lint, interaction tests, production build and live layout checks at 390 and 1400 pixels. The workers used approved disjoint paths. Independent QA reviewed imports, review flags, provenance and initial seed handling. Integrator addressed the findings.
- Integrator owns benchmarks and delivery. See [results](RESULTS.md) and [CI](DELIVERY.md). The real comparison ran separately from CI. Release remains gated by human review of errors, notices, operational limits and claims. CPU inference and fresh held-out evaluation after future tuning are open.

## Original plan

**Checkpoint 0 — human review.** Review SPEC, local deployment, benchmark arms and the proposed review marker. Approve the design before writing code. After approval, establish a reviewed Git base before creating isolated worktrees. Only start workers when authorized.

| Day / owner | Files | Depends on | Acceptance |
| --- | --- | --- | --- |
| 1 / integrator | contracts/, backend/schemas/, frontend/src/generated/ | Checkpoint 0 | Export OpenAPI and client types. Valid answer and abstention round-trip. Invalid IDs, extra fields and missing citations fail. Approve shared vectors and interfaces before branching |
| 1 / data | fixtures/, runbooks/, tests/data/ | Approved contracts | Seeded generation matches hashes twice. Independent labels and split reviewed. No gold fields enter requests |
| 1 / integrator | backend/api/, backend/storage/, compose.yaml, tests/api/ | Approved contracts and sample fixture | Fake provider supports create, read, retry and review. Duplicate returns 409. Migrations work on empty database |
| 1 / AI | backend/providers/, benchmarks/ | Approved interface and fixtures | Fake and Ollama satisfy adapter tests. Run local observation baseline on development data and record failures |
| 2 / data | backend/retrieval/, tests/retrieval/ | Storage and corpus | Stable ranked chunks, revision checks and empty retrieval tested |
| 2 / AI | backend/analysis/, prompts/, tests/analysis/ | Provider and approved retrieval interface | Use fake retrieval until integration. Reject invented evidence and test timeout, conflicting evidence and prompt injection |
| 2 / UI | frontend/src/ excluding generated/, frontend/tests/ | Approved vectors | Mock all states, follow citations, retry and mark reviewed with keyboard at narrow and wide widths |
| 3 / integrator | backend/app/, compose.yaml, .github/workflows/ | Day 2 merges | Run offline end-to-end demo and pass CI gates below |
| 3 / AI and independent QA | benchmarks/, tests/system/, docs/RESULTS.md | Integrated build and frozen profiles | Execute EVALUATION, independently audit claims, reproduce failures and record limitations |
| 3 / integrator and human reviewer | README.md, LICENSE, notices/ | QA sign-off | Verify clean setup, anonymized evidence, MIT text and model notices. Obtain release approval before publishing |

Use separate Git worktrees unless the user approves disjoint paths. Merge reviewed contracts first. Resolve interface changes centrally and rerun affected tests. Defer routing and visual extras if the schedule slips. Preserve evaluation and privacy checks.

## Verification targets

GitHub Actions must lint Python and TypeScript, run unit and integration tests with mocked inference and disposable PostgreSQL/pgvector, test and build the frontend, scan for secrets and validate Docker Compose configuration with placeholders. Require no GPU or live provider. Keep local smoke and benchmark targets separate. Review captures and configuration manually for private information before any release.
