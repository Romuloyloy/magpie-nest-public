# Nest Report Log #1

**Developer experiment only.** Keep the verification command. Keep targeted search and caller inspection as the default. The neural hybrid found one more primary evidence target than text search, at the cost of a local model, more bytes on average and a fresh index. The symbol heuristic gained the same case but displaced a stronger result. Neither warrants a permanent service. The next decision for the owner is whether to prioritize a comparison integrity test matrix.

## 1. Make verification cheap to repeat

The public main at study start was `1f33553`. The unmerged workflow branch at `c7fb3c0` supplied the starting map. [Verifier commit](https://github.com/Romuloyloy/magpie-nest-public/commit/81a8697) added [the command](../../scripts/verify.py), [tests](../../scripts/test_verify.py), one CI test step and pointers in AGENTS and [WORKFLOW](../WORKFLOW.md). No runtime files changed.

Run `python scripts/verify.py --changed --base c7fb3c0 --dry-run` from the root with full history. Drop the last option to run, add `--json` for structured output. A mixed change runs all local groups. Review diagnostics locally. The index scan cannot cover unstaged files. An empty execution, dirty coverage or a changed disposable-only API test cannot return green.

On the staged five-file change, all nine local commands succeeded on Windows using README dependencies. Privacy, three verifier tests, lint, Python tests excluding the database API, three UI checks and both Compose configurations ran. Independent reviewer `verifier_review` requested explicit API exclusion and a real Git scope test. Both landed before [Linux CI passed](https://github.com/Romuloyloy/magpie-nest-public/actions/runs/52049577215), including disposable integration. Local selection cannot replace CI.

## 2. What context actually helped?

Frozen source `81a86970e46715cd18daf3f83ccc9e9d7d643939`. Reviewer `gold` checked answerability and primary spans before ranking. We narrowed Q2 to IT and clarified omitted versus null in Q9. [Questions](questions.txt), [one anchor per question](gold.txt) and [ranker](study.py) froze at `a45c40f` before measurement. All ten are answerable. No tuning split, random sampling, seed, query rewriting or subsequent tuning. The evaluator alone uses anchors.

The corpus contains 390 ordered chunks from tracked Python, TS/TSX, Markdown, SQL, Compose/workflow YAML and Dockerfile. Git blobs only, no working files, history traversal, databases, secrets, generated bundles, lockfiles or private inputs. Each chunk uses up to 28 lines, shortened toward 2,200 bytes and capped at 2,400 UTF-8 bytes including path and span. The same five slots give a 12,000-byte ceiling per query excluding transport framing. Long single lines can be clipped.

- **A** SQLite FTS5 BM25 over split identifiers, path and text with stop words removed and OR matching. This is a reproducible lexical baseline, not a measurement of Codex search.
- **B** A plus name overlap weighted by the maximum lexical score and fraction of query terms matched. References get a quarter boost. Python AST definitions and names, TS declaration patterns and identifier mentions. Same-name collisions are possible. No language server.
- **C** Equal reciprocal rank fusion of A and cosine retrieval, denominator 60 plus one-based rank. [MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/tree/1110a243fdf4706b3f48f1d95db1a4f5529b4d41), Apache-2.0, local CPU ONNX, three intra-op threads, batches of eight, masked sum and L2 normalization, first 256 tokenizer tokens. No remote inference.

### Primary evidence ranks

**Which search method finds the code needed to answer a technical question within five excerpts?**

- **A** uses ordinary keyword search over the text.
- **B** adds symbol-aware search for code definitions and references.
- **C** combines keyword search with locally generated neural embeddings to find similar meanings.

Each method returns five excerpts per question. Before the experiment, we chose a primary source passage for each question. The number gives its position in the results (1 = first, 2 = second). A dash means it was outside the top five. This measures retrieval only. We did not grade model answers here.

[Safe measurements](results.json) contain paths, spans, timings and bytes for all 30 lists.

| Question | Primary source | A | B | C |
|---|---|---:|---:|---:|
|1 Verified profile | backend/registry.py 125-130 |1|2|1|
|2 Invalid vs failed IT grade | backend/scoring.py 56-72 | - | - | - |
|3 Runbook ranking | backend/storage.py 60-74 | - | - | - |
|4 QA abstention | backend/grounded.py 84-93 | - | - | - |
|5 Restore setup | frontend/src/experiment.ts 19-35 | - | - | - |
|6 GPU and bind address | scripts/stack.py 10-15 |1|1|1|
|7 Tracked environment files | scripts/check_project.py 31-37 |1|1|1|
|8 Interrupted runs | backend/workbench.py 201-207 | - | - | - |
|9 Omitted extraction key | backend/extraction.py 63-77 | - |5|4|
|10 Disposable API test | .github/workflows/ci.yml 53-57 | - | - | - |

| Method | Hits@5 | Precision@5 | Mean reciprocal rank@5 | Mean bytes | Median first / warm ms | Build seconds after shared read |
|---|---:|---:|---:|---:|---:|---:|
|A|3/10|3/50|0.300|6163.7|0.199 / 0.159|0.024|
|B|4/10|4/50|0.270|5725.6|0.962 / 0.947|0.079|
|C|4/10|4/50|0.325|6440.3|3.321 / 2.972|17.250|

Each question has one credited chunk. A miss contributes zero reciprocal rank. Shared Git read and splitting took 1.499 s. B and C include A's build. C includes model loading but excludes download. First means first search per question after indexing. Warm is the median of three repeats per question, then median across questions. Fixed order, warm filesystem possible, one CPU environment. Timings are illustrative.

Q3 surfaced architecture or pipeline explanations instead of the SQL. Q10 returned documentation without the actual workflow step. Q9's lexical list found the right file but the wrong lines. For these misses, follow a symbol such as `retrieve` or scope directly to the workflow. A single anchor penalizes valid alternatives and can credit partial evidence, especially a span crossing chunks. This measures retrieval, not answer accuracy or paid token savings.

### Matched coding pilot

We deliberately picked Q9 after seeing the gain. This is a favorable diagnostic, not independent generalization. Two fresh default Codex agents received identical instructions and separate detached worktrees at the frozen commit. A and C supplied their respective five chunks. One optional file read and one implementation attempt each. Task: wrap existing extraction validation and scoring in a disposable assessor returning invalid with a reason, pass with an empty reason, or fail with the scorer's reason.

| Worker | Lead checks | Extra source | Retries | Reported tool rounds | Approx. agent seconds |
|---|---:|---|---:|---:|---:|
|pilot_a|10/10|backend/extraction.py|0|5|18|
|pilot_c|10/10|none|0|4|17.7|

The lead checked null, empty object, list, omitted key, list-valued item, boolean quantity, string urgency, extra key, exact nullable match and valid two-field mismatch. Both used the existing functions. No pilot file entered the research commit. Worker-reported times and tool counts are approximate and exclude indexing. Per-task tokens and exact worker build identifiers were unavailable. One saved read cannot justify a cost claim.

### Reproduce

With Python 3.11, SQLite FTS5 and full Git history, run `python docs/research/audit.py` to check all references, byte counts, anchor presence and aggregate metrics without weights. Run `python docs/research/study.py score` for individual ranks (zero means miss).

For a fresh run use a separate virtual environment, install `numpy==2.2.6 onnxruntime==1.22.1 tokenizers==0.21.4` and download `tokenizer.json` and `onnx/model.onnx` from the linked revision into ignored `.local/` as `tokenizer.json` and `model.onnx`. From the root run `python docs/research/study.py > .local/repeat.json` in a UTF-8 shell (Windows PowerShell use `python docs/research/study.py | Set-Content -Encoding ascii .local/repeat.json`). Compare refs with the saved JSON. The ranker runs offline. Do not overwrite the original measurements.

## 3. Independent panel and editor ranking

Four fresh specialists each asked one question and received source evidence before proposing one idea. The lead served as integrator and editor. These are proposals only. Scores are editorial judgments from 1 to 5 each for portfolio/user value, reproducibility, feasibility, low maintenance/context burden and privacy, equally weighted.

1. **Comparison integrity matrix, 24/25 (5,5,5,4,5), panel_qa, QA/architecture.** What proves every model gets matching inputs without gold? At the frozen commit tests/test_runner.py 18-44 covers three legacy arms and tests/test_grounded.py 10 checks a prompt key. Neither proves every configuration. Capture serialized requests at the mocked provider boundary for each suite and supported mode. Change only gold and require unchanged requests. Compare evidence within matching modes. Small to medium effort assuming the boundary can be intercepted. Highest priority because an unfair benchmark can invalidate every comparison.
2. **Retrieval coverage, 21/25 (5,5,3,3,5), panel_model, inference.** Do we record supplied sections and grade whether they contain needed evidence? backend/analysis.py 271 and 512-545 capture section IDs and inspection where available. backend/scoring.py 71 reserves support for human review. Independently label versioned relevant sections and verify full, partial and zero recall with ungraded cases excluded. Medium effort assuming stable IDs. Separates retrieval misses from generation mistakes. Requires ongoing annotation and cannot establish entailment.
3. **Versioned completed snapshots, 20/25 (4,5,4,3,4), panel_data, persistence.** What is saved versus reconstructed? backend/workbench.py 187, 255-261, 336-369 and 409 store trial inputs, expected values, profiles, reports and grades as mutable JSON read directly on reopen. Freeze completed evidence across scorer updates, keep edits to metadata and deletion possible, give reruns new IDs. Medium effort assuming adequate legacy provenance. Adds migration and retention concerns.
4. **Show differences, 19/25 (5,2,4,3,5), panel_ux, design.** Can people compare expected, actual and rejected responses together? frontend/src/Workbench.tsx 198-257 and 375-395 groups arms by case with inline rejection details when retained. Collapse identical fields, keep invalid responses distinct and verify keyboard and mobile use. Medium effort assuming comparable structured fields. Useful immediately but depends on trustworthy comparisons.

## Design references

[OpenAI harness engineering](https://openai.com/index/harness-engineering/), [Stripe Minions](https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents-part-2) and [Spotify Honk](https://engineering.atspotify.com/2025/11/context-engineering-background-coding-agents-part-2) informed deterministic checks around agent work. [Aider maps](https://aider.chat/docs/repomap.html), [Serena](https://github.com/oraios/serena), [Cursor search](https://cursor.com/blog/semsearch) and [Sourcegraph context engineering](https://sourcegraph.com/blog/context-engineering) informed the retrieval comparison. No vendor tool performance was measured.
