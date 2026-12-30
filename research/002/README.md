# Nest Report #2 · What should we automate next?

**Can we shorten routine reads without losing evidence, and where did a second agent actually help?** Batch known Git objects when collecting several files from one revision. Keep independent review for changes where a plausible answer can hide a broken invariant. The timing experiment measures only the first claim. The review examples show defects people can reproduce, with no solo baseline for comparison.

## Reading the numbers

A blob is one file's committed bytes. A batch sends several requests to one Git process. Wall time is elapsed time, including waiting. A median is the middle of the sorted samples (or the mean of the middle pair). A digest is a fingerprint used here alongside byte comparison. Source bytes can indicate how much text a reader might receive. They do not measure model tokens, tool messages or cost.

## Six reads took 170 ms less in one batch

| Fixed input | Source bytes | Individual median | Batch median | Git invocations per sample |
|---|---:|---:|---:|---:|
| Contributor map alone | 1,819 | 30.23 ms | 30.90 ms | 1 vs 1 |
| Map, workflow, three scripts and CI definition | 20,325 | 207.17 ms | 36.83 ms | 6 vs 1 |

On this Windows checkout the ratio of six-file medians was 5.63. Batching won all ten pairs. The single-file control was slightly slower in a batch, within the observed variation. An independent reviewer reran the script and checked the hashes with `git show`. The bundle advantage held, while the small one-file difference reversed direction. There is no reliable single-file benefit here. The six-file result is consistent with avoiding process launches. It cannot separate startup from Git object lookup, pipe handling or parsing.

**Reproduce** from the repository root with Git and Python 3.11 and the [pinned revision](https://github.com/Romuloyloy/magpie-nest-public/commit/3607cdb1d91405b78166d2095814838ec599957c) available locally. Run `python research/002/measure.py`. Compare the output with [raw samples and file hashes](results.json). Expect different times.

The [script](measure.py) runs the control first, then the bundle. Each gets one untimed warmup pair and ten timed pairs, alternating which method goes first. It times launching Git through collecting the ordered bytes, including decoding batch framing. The counts cover direct Git calls per timed sample only. Both methods read the same revision and paths. Every timed result must match the warmup bytes and per-file SHA-256 hashes outside the timer. Both paths reject missing files and the batch parser rejects truncated output.

This is a warm local microbenchmark with one file set on one machine. Source byte counts exclude protocol headers. No model saw the files in the timed loop. It says nothing about cold caches, working-tree edits, network latency or the time needed to finish a coding task. Never substitute committed blobs for pending edits.

## Where independent checks paid off in V4

| Change | Division of work | What to repeat |
|---|---|---|
| [Download queue](../../tests/test_models.py) | The queue implementer and independent QA exercised interleaved requests. | Delay a duplicate until after removal. It must not recreate the entry. Finish a transfer during inventory discovery. The client must know to refresh. A happy-path FIFO test misses both races. |
| [Cases](../../tests/test_api.py) | An architecture reviewer challenged the contract before separate backend and UI implementers worked on it. Independent QA checked integration. | Use a unique answer, inspect the outgoing prompt for leakage, then delete the category and inspect its saved result. A copied setup must flag the missing source. |
| [Local registration](../../tests/test_registrations.py) | Backend and UI work was followed by compatibility and integrity reviews. | Check aliases against curated digests and change a digest during a trial. Withhold the grade on drift. A reviewer also got a static template accepted by assigning the prompt to an unused variable. The revised screen rejects that example but remains a heuristic. |
| [Onboarding](../../frontend/tests/cases.test.tsx) | A browser reviewer simulated a download while selecting another installed model. A separate implementer fixed the enabled Start run button. The reviewer retested recovery. | Check both sides of the transition. When the queue drains, enable the action and preserve the selection. A live request still needs the server guard. |

The lead scoped the work, reconciled contracts, ran integration checks and verified the preview. The lead's single real arithmetic trial checked the local inference path. The browser queue test used simulated transfers. Neither measures how much better an agent team is than one developer. Extra agents can increase token use by rereading the same context and coordinating.

## Three decisions for the next change

1. **Find the symbol first.** Keep the short contributor map and nearest test, following [OpenAI's harness engineering account](https://openai.com/index/harness-engineering/) and [Spotify's context engineering work](https://engineering.atspotify.com/2025/11/context-engineering-background-coding-agents-part-2). [Report #1](../../docs/RESEARCH.md) found just one additional top-five target across ten questions with each more complex search method. We have no evidence that maintaining a vector index would improve task outcomes here.
2. **Give each risk an owner.** Borrow explicit work boundaries from [Symphony](https://openai.com/index/open-source-codex-orchestration-symphony/) and deliberate delegation from [OpenAI's multi-agent guide](https://developers.openai.com/api/docs/guides/responses-multi-agent). One owner per file group, one shared acceptance example, one reviewer asked to break it. Skip extra agents for routine edits. A task tracker service would add overhead at this scale.
3. **Keep repeatable checks deterministic.** [Stripe's Minions](https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents-part-2) combine fixed steps with agent judgment. Use the existing changed-file verifier and turn each confirmed failure into a regression test. For the next comparison record elapsed time, reviewer-found defects and rework on comparable tasks. Quantified coding-token savings would require separate usage measurements.

The research script stays outside application and contributor workflows. No runtime changes or added services.
