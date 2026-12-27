# Local architecture

A modular monolith keeps analysis, review and storage in one Python FastAPI application. A lean React/Vite client uses the typed HTTP contract. Docker Compose runs the application and PostgreSQL with pgvector. Serve built client assets from FastAPI. Ollama runs in a separate local container without published ports. PostgreSQL has networking disabled and shares a Unix socket with the application. Socket users are trusted within this isolated development stack. Only the loopback web port is published.

## Analysis boundary

1. Validate input against the synthetic catalog, then store the incident and observations in one transaction. Keep model work outside database transactions.
2. At setup, split versioned fictional runbooks by heading. The word-hash-v1 CPU encoder hashes distinct normalized terms into 512 bins. Rebuild the small corpus atomically on startup. This lexical baseline can miss paraphrases and suffer collisions. Never index evaluation labels.
3. Embed observed symptoms, filter by candidate services and rank chunks by cosine similarity with stable ID tie breaks. Use up to three chunks by default with a cosine floor of 0.08. Tune relevance cutoffs on development cases. Empty relevant retrieval yields an abstention. A broken index yields a dependency error.
4. Compose a versioned prompt with bounded evidence and opaque source IDs. Treat all evidence as untrusted data. Reserve output space and drop lowest-ranked chunks first. Abstain if essential evidence cannot fit.
5. The provider adapter accepts prompt, output schema, model tag, context budget, seed, temperature and deadline. It returns candidate fields plus token counts and timing when available, or typed errors. Ollama and a deterministic fake share the interface. No cloud fallback, telemetry or tools.
6. Validate candidate fields and references against SPEC. Extract the final instruction sentence from the first cited runbook section. Keep sections to a symptom sentence followed by one reviewed human check. Attach server-owned metadata and source snapshots, then atomically save the report. Store review state separately from immutable content. Render escaped text only.

Version migrations, prompts, model profiles, fixture manifests, dependency locks and tests. Put machine-specific settings in ignored local configuration. Load one generation model at a time and unload before switching. Test offline operation after downloads. Keep diagnostics to error codes and aggregate measurements.

## Workbench evidence

The comparison matrix intercepts serialized local requests in tests. With the same prompt and evidence mode, only model tags vary across current profiles. Changing the answer key must leave each request unchanged.

After an IT trial, `it-sections-v1` compares sent section IDs with the independent fixture key. Of 40 variants, 33 have a relevant guide, two have conflicting evidence and five lack guidance. Coverage is separate from the verdict. An invalid answer can still have full coverage. Guards, fake calls and unconfirmed sends do not earn coverage.

Snapshot v1 keeps version and retrieval settings with the existing JSON record. Model digests describe setup observations only. Reopening reads stored evidence and grades. Rename updates the title alone. Copies create new runs, and deletion removes the selected record. Older records retain unknowns without a backfill.

## Boundaries

Single local reviewer for the MVP. Exclude microservices, Kubernetes, fine-tuning, complex authentication and additional orchestration frameworks. Revisit exposure controls before any network deployment.
