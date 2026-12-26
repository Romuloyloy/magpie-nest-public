# Evaluation protocol

See [observed results](RESULTS.md). The initial protocol below distinguishes target metrics from completed measurements.

## Reproduce

Start the GPU stack and provision both tags as in the [quick start](../README.md). Leave the dashboard idle during each trial. The scoring harness loads gold labels separately, passes only observations and optionally ranked sections to inference, and never writes baseline reports to the incident store.

```sh
python scripts/stack.py gpu exec -T app python -m benchmarks.run --model fake --limit 3
python scripts/measure.py --model qwen3:4b-q4_K_M --limit 3 --no-rag --save
python scripts/measure.py --model qwen3:4b-q4_K_M --limit 3 --save
python scripts/measure.py --model qwen3:8b-q4_K_M --limit 3 --save
```

Development runs include initial loading. For held-out reproduction use the following commands individually. Wait for cooling and check memory between arms.

```sh
python scripts/measure.py --model qwen3:4b-q4_K_M --split heldout --no-rag --save
python scripts/measure.py --model qwen3:4b-q4_K_M --split heldout --save
python scripts/measure.py --model qwen3:8b-q4_K_M --split heldout --save
```

The host monitor requires a single NVIDIA GPU with thermal counters and captures whole-machine RAM on Windows. It stops the project Ollama container on a thermal warning, a sample at 84°C, interruption or the time limit. Inspect the cause before restarting. Raw JSON stays in ignored artifacts. The save flag replaces the latest dashboard summary for that model, retrieval mode and split. Omit it for read-only comparisons. First-pass output errors count as failures. Cause and check phrase scores use literal substring matching, and guide precision checks the cited section ID. These cannot certify semantic correctness. Manual claim grading remains a separate gate.

## Cases and controls

Use 40 synthetic incidents. Split 24 development and 16 held-out cases by scenario variant, avoiding near duplicates. Include outages, partial failures, slowdowns, harmless alerts, missing documentation and conflicting signals. Include answerable and ambiguous cases in each split.

Before viewing model output, a fixture author specifies expected severity, service, acceptable causes and checks, required observations, supporting document sections and whether to abstain. A second reviewer checks consistency. Keep labels separate from inputs, retrieval and prompts. Pin generator version, catalog, seeds and canonical JSON hashes. Two clean regenerations must match byte for byte.

## Real local target

Use the same incidents, decoding settings, context budget and output schema across arms. Start at temperature zero, 4096 tokens and one generation model loaded at once.

| Arm | Quantized Qwen3 | Evidence |
| --- | --- | --- |
| A | 4B | Observations only |
| B | 4B | Observations and retrieved runbooks |
| C | 8B | Same retrieval as B |

For A only, score an offline candidate with observation-only citations allowed for the check. Never expose it as a production report. Compare diagnosis on common evidence rules, reporting production validation separately. Count unavailable runs explicitly. Record resource failures without silently changing settings.

Tune prompts and retrieval on development cases only. Lock a proposed default and profiles before one held-out pass per arm. Prefer supported answers with fewer unsupported claims, then lower latency and memory. Optional routing needs a separate development trial. A revised system needs fresh held-out cases for new confirmation.

## Scorecard

- Report exact severity and service accuracy separately over all cases, with confusion matrices. Count errors as misses. Report supported diagnosis rate over answerable cases, requiring an accepted cause and supporting observations. Score recommendation support separately.
- Grade each cited link against its claim. Report supported links divided by cited links and unsupported factual claims divided by all factual claims. Inspect evidence manually against the rubric. Mark empty denominators unavailable.
- Measure first-pass schema validity and final contract validity over attempts. Report abstention precision and recall against expected abstentions, answer coverage, timeout and invalid-output counts.
- Separate cold load from warm requests. Warm up on a development case, then measure sequential end-to-end p50 and p95 latency, generated tokens per generation second, completed incidents per minute, peak RAM and VRAM. Report units, counts, sampling interval and missing counters.
- Save anonymous run manifests with model tag and digest, quantization, runtime and encoder versions, prompt version/hash, context, decoding settings, seeds, fixture and index hashes, hardware and offload settings. Keep raw artifacts ignored.

Classify misses as fixture ambiguity, retrieval miss, misclassification, unsupported inference, citation mismatch, wrong abstention, malformed output or resource failure. Trace each to a synthetic case, propose one change and add a development regression test.

## Gates

CI uses deterministic fakes without downloads of model weights. Require all contract vectors to pass, zero accepted fabricated references, correct abstention on empty retrieval, typed errors on malformed output, timeout and dependency loss, and successful retry without data loss. Verify persistence and retrieval against disposable pgvector with a fake encoder.

Before release, run real local smoke tests for one supported and one ambiguous case, complete the comparison or document blocked arms, and review held-out errors. Require every displayed report to validate, no executable actions, no unresolved unsafe recommendations and human approval of measured quality and resource tradeoffs. Publish no unmeasured performance claims.
