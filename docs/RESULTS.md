# First local comparison

**Use 8B with retrieval for the demo. Keep every decision under human review.** The 4B model fits comfortably, but its structured answers frequently failed validation when runbooks were present. The 8B model also missed two reports and overstated one advisory. Human release review remains open.

## Held-out run

One pass per arm, same 16 fictional variants (13 answerable and three requiring abstention). The fraction correct below requires both service and severity, including unknown for required abstentions. Validation errors count as misses. The dashboard also contains separate three-case development trials.

| Arm | Joint correct | Answers | Abstentions | Invalid outputs | Gold checks cited / answerable | Median / p95 seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 4B observations only | 13/16 | 15 | 1 | 0 | unavailable | 2.81 / 3.25 |
| 4B with runbooks | 4/16 | 1 | 3 | 12 | 1/13 | 1.89 / 2.49 |
| 8B with runbooks | 13/16 | 11 | 3 | 2 | 11/13 | 3.78 / 4.84 |

Both retrieval arms returned the correct section in the top three on 13/13 answerable cases. All emitted runbook checks cited that section. The no-retrieval arm is an offline control. Only its abstention met the production report contract. Its two unsupported telemetry diagnoses illustrate why joint classification alone is insufficient.

| Arm | Severity | Service | Cause phrase / 13 | Abstention precision / recall | Tokens/s | Peak VRAM MiB | Peak system RAM MiB | Peak °C |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4B observations only | 13/16 | 14/16 | 4 | 1/1 and 1/3 | 83.3 | 3312 | 26359 | 71 |
| 4B with runbooks | 4/16 | 4/16 | 0 | 3/3 and 3/3 | 81.7 | 3312 | 26240 | 73 |
| 8B with runbooks | 13/16 | 14/16 | 9 | 3/3 and 3/3 | 54.3 | 5486 | 26327 | 78 |

System RAM includes the whole machine. Samples are approximate peaks at 0.6-second intervals plus polling overhead. No thermal stop occurred. Each arm started with zero sampled VRAM in use and unloaded after completion. Times include retrieval, validation, failures and deterministic abstentions, exclude the development warm-up, and measure the analysis pipeline only. Fast rejection lowers latency for 4B. Token rates use the provider's generation counters. No CPU inference speed or minimum hardware claim follows from these runs.

Windows 11, i7-13650HX, 32 GB RAM, RTX 5060 Laptop GPU with 8151 MiB VRAM, driver 610.74. Ollama 0.40.26, Q4_K_M, 4096 context, seed 42, temperature zero, thinking off, 384 output tokens, prompt triage-v2, word-hash-v1. See [anonymous measurements](measurements.json) for digests, durations and case scores.

## Failure review

- Development exposed an answered report with a non-null reason. Constraining the reason in v2 reduced rejection in the observation baseline. A retrieved 4B answer still omitted its recommendation. Validation rejected it. The first live 8B draft also added a configuration check beyond the cited text. The server now takes the final sentence of the selected runbook section directly. This depends on a reviewed template convention.
- The held-out 8B run rejected search seed 2503 and identity seed 2903. These were malformed or inconsistent candidates. The validator reports one shared error code, so the precise offending field is unknown. Checkout seed 3204 described advisory-only plain receipts but was graded medium.
- Manual inspection of the 11 emitted 8B diagnoses found evidence consistent with the broad causes, including paraphrases missed by keyword scoring. Causal certainty can still be overstated. For example, workers waiting for reads do not prove a storage bottleneck. One diagnosis repeated a runbook check despite citing only observations. The field audit below separates plausible interpretations from fully supported diagnoses.
- The 4B retrieval run's low coverage dominates its apparent citation precision. The single valid answer used the right check. Missing outputs were rejected before persistence. Next, classify validation failures by field, constrain answer and abstention separately, then evaluate on new variants. Do not tune and re-score this held-out set as fresh evidence.

## Evidence audit of the saved 8B trial

A separate assistant review compared the saved outputs with regenerated evidence. The generating model did not grade itself. This is a single retrospective judgment, without a second human rater. No inference was repeated. The stricter rubric was defined after the run, so it is exploratory.

| Measure | Supported / assessed | Interpretation |
| --- | ---: | --- |
| Service | 11/11 answers | Each classification cites an observation for the correct service |
| Severity | 10/11 answers | One cited ticket says advisory only, yet the output says medium |
| Diagnosis, entire field | 3/11 answers | 8/11 have at least one unsupported statement, uncited detail or excess instruction |
| Recommended check | 11/11 answers | The server extracted the exact final sentence of the expected section in every answer |
| All four fields | 3/11 answers | 3/13 answerable incidents yielded a fully supported answer under this rubric |
| Required abstention | 3/3 ambiguous cases | One contradictory ticket and two missing guides. The application applies deterministic guards |
| No accepted output | 2/13 answerable cases | Both validation failures remain misses. No rejected text was available for grading |

There were **35 supported fields out of 44** across the 11 answers. A field is the unit of grading, so this percentage cannot be interpreted as a per-sentence or individual-link precision score. The three abstentions and two errors stay outside the field denominator. Counting correct abstentions as successful outcomes gives 6/16 fully supported outcomes. The original 13/16 classification figure includes abstentions and says nothing about diagnosis completeness.

### Reproduction and decisions

1. Use the 8B held-out manifest from [measurements](measurements.json) and the [saved claim extract](claims-8b.json). Verify the [fixture hashes](../fixtures/manifest.json) with `python -m unittest discover -s tests -p test_data.py`. Match each saved ID to `generate(scenario, seed)` for rows in `cases("heldout")` from [the generator](../backend/data.py). Regenerate only evidence. The extract contains no raw provider payloads.
2. Resolve classification and diagnosis references separately against observation IDs in that incident. For service, require the cited service and gold label to agree. For severity, use the [impact rules](SPEC.md) on the cited ticket and compare to gold. Extra references cannot override contradictory impact language.
3. Accept a diagnosis only when its own cited evidence supports every material detail. Allow direct restatements, operational synonyms, concrete failure mechanisms observed in the log and clearly qualified hypotheses. Reject a hidden mechanism asserted as fact, a causal claim based solely on timing, a detail found only in an uncited source or an instruction with no supporting citation. A plausible gold cause alone earns no credit. A failure here need not mean the entire diagnosis is false.
4. For each recommendation require the expected chunk ID in [gold](../fixtures/gold.psv), exact instruction text from [the runbook](../runbooks/operations.md) and a relevant check for the symptoms. Grade abstention against gold only. The saved rows lack abstention explanation text, so its wording cannot be assessed.

| Seed | Diagnosis grade | Evidence decision |
| --- | --- | --- |
| 2403 | Fail | The policy changed and the mismatch is explicit. The event does not establish that this update caused the mismatch |
| 2503 | Rejected | No gradeable answer |
| 2604 | Fail | Shorter object lifetime and repeated misses suggest expiry. No cited record establishes that expiry caused these misses |
| 2701 | Pass | Rate-limit replies, retries and a delayed-notification ticket support the qualified throttling interpretation |
| 2803 | Fail | The retry and snapshot timing support the diagnosis. The extra review instruction cites only the log and ticket |
| 2903 | Rejected | No gradeable answer |
| 3003 | Abstain | Verification totals conflict |
| 3102 | Abstain | Missing raw counters and missing telemetry guidance |
| 3204 | Fail | The fallback and failed font load are explicit. Only the uncited event identifies a new layout. Severity also fails |
| 3300 | Fail | Disk waits and queue growth support index lag. They do not establish constrained storage as the cause |
| 3401 | Fail | Missing assets referenced in a manifest establish a discrepancy. A replication failure is one explanation, not confirmed by the two citations |
| 3503 | Pass | Lost subscription ownership of six topics, six unassigned topics and partial delivery failure are directly represented across the four citations |
| 3604 | Fail | Memory use and spills are cited. The statement about degraded performance needs the uncited ticket |
| 3704 | Fail | The lookup scan occurred during a rebuild. Timing does not prove that the rebuild caused the slowdown |
| 3800 | Pass | Zero free space, write failures explicitly reporting no space and an outage ticket document the mechanism |
| 3904 | Abstain | Missing labels and interval, no telemetry guidance |

Keep the prompt and model selection frozen for this comparison. Test any future citation or uncertainty changes on development cases, then reserve new untouched variants for confirmation.
