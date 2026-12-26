# Why try triage-v3?

In Workbench, choose **Prompt version** before starting a new run. The original `triage-v2` remains the default. Copy setup carries the saved version forward. Missing version metadata on older runs means v2. Changing the selection never changes a saved request. Incidents and the original benchmark still use v2.

Four inspected 4B development failures with diagnostics had a complete JSON answer with `"status":"answered"` and `"recommendation":null`. The schema allows null for abstentions. The validator requires text and citations for an answer. All four failed that condition. An older rejection had no captured output, so its cause remains unknown.

## Controlled replay

We replayed the synthetic checkout flash sale (seed 0) in an isolated process through the Workbench runner. Passing observations through PostgreSQL JSONB first reproduced the exact saved prompt, including field order. A direct generator call used a different key order and 610 input tokens, so we excluded that preliminary check from this table.

Ollama ran one Qwen3 Q4_K_M model at a time with 4096 context, temperature 0, generation seed 42, thinking disabled and the same retrieved evidence. The cap test changed only `num_predict` in the outgoing request, preserving the prompt and schema. Timings include model loading in the provider total.

| Order | Model and condition | Cap | Input / generated tokens | Load (s) | Total (s) | Validation |
|---|---|---:|---:|---:|---:|---|
| 1 | 4B cold | 384 | 606 / 158 | 3.122 | 5.578 | Null recommendation |
| 2 | 4B warm | 384 | 606 / 158 | <0.001 | 2.065 | Null recommendation |
| 3 | 4B warm, double cap | 768 | 606 / 158 | <0.001 | 2.13 | Null recommendation |
| 4 | 8B | 384 | 606 / 196 | 6.877 | 11.847 | Accepted |
| 5 | 4B after 8B | 384 | 606 / 158 | 4.318 | 7.283 | Null recommendation |

All five returned `done_reason=stop`. Loading affected latency. Neither truncation nor running first explains the observed checkout failure. These are single timings on one machine.

## The change

For guided trials, v3 keeps every byte of the v2 prompt, including the leading version marker, then appends a newline and this instruction.

> If status is answered, recommendation MUST be an object with nonempty text and citations containing a matching runbook chunk ID. Only abstained reports may have a null recommendation.

The observations-only control replaces "runbook chunk ID" with "observation ID" because it has no guide. That adaptation was tested with mocks only. The selected version applies to all arms. The app records it in run and trial metadata alongside captured requests. If the extra instruction exceeds the prompt budget, the app abstains with the v2 evidence selection intact. Validation rules stay unchanged.

## Development observations

With the clarification and a 384-token cap, five guided 4B responses passed structural validation. Checkout (0), search (101) and media (203) cited R01, R07 and R14. Two additional paired cases, ledger (402) and identity (501), changed from null recommendations under v2 to accepted responses citing R23 and R27 under v3. Dispatch (304) triggered the guard under both versions without calling either model. It does not count toward the five.

These exploratory examples establish neither diagnosis accuracy nor generalization. No held-out benchmark was rerun. Review claims against observations and cited text. For a new comparison, copy the setup, change only the prompt version and keep both snapshots.
