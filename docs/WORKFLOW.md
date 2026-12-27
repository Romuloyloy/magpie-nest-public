# Direct one change

The human chooses what success looks like. The agent translates that into a test, makes the change and explains one design tradeoff. Start in the public checkout with [the map](../AGENTS.md). A short chat message is enough.

## Example brief to paste into Codex

> Help a contributor find the privacy check. Success means they can explain what it scans and run it from the root. Only edit guidance. Leave model choices and runtime untouched. Use existing tools and no GPU. Show the proof and stop for review before merge.

Replace the outcome, example, boundaries and budget for your task. If the example is ambiguous, show two possible outcomes and ask which matters. If it already works, demonstrate it and stop.

## How the agent works

1. Confirm the branch and clean scope. Follow the example from entry point to test. For the brief above use `git ls-files 'scripts/*check*'`, then inspect the scan with `git grep -n 'ls-files' -- scripts/check_project.py`. Run `python scripts/check_project.py` with Git and Python. It reads the index, so unstaged edits are invisible. For application tests use [developer setup](../README.md#developer-checks). Expand to a caller or contract only to resolve a specific question.
2. Prefer a small reversible diff. Ask before changing public contracts, grading rules, dependencies, data retention, spending or external exposure beyond the brief. For multi-session work only, keep a short plan in the PR with goal, decision and reason, evidence, remaining risk and next command. Update it in place so another session can resume without chat history.
3. Reproduce the behavior with synthetic inputs. For a bug, show the failing test first. Recheck the same example after editing. For UI changes exercise the real control with disposable data. Use the existing [CI jobs](../.github/workflows/ci.yml) for broader checks including disposable database tests. Never point those tests at local history. No model calls or keys in CI.
4. Review the diff against exclusions. For substantial or risky changes such as persistence or scoring, request one independent read-only review. Send the acceptance example, diff reference and test evidence. Ask for a concrete counterexample with file and line. The implementer fixes and retests. If parallel edits are explicitly warranted, agree contracts first and isolate owners in separate worktrees.
5. Use the [PR template](../.github/pull_request_template.md) as the chat handoff too. The human checks the example and tradeoff, then approves, redirects or declines. Wait for checks on the latest commit and explicit authorization before merging. Release is a separate decision.

## Keep costs observable

Check included allowance when available before starting and before expanding work. Stop at a safe checkpoint if low, if the same blocker recurs twice without new evidence, or if privacy is uncertain. Give the smallest missing decision or next check. Never switch to paid usage. Return the relevant failing assertion rather than full logs.

For five comparable tasks, keep a private one-line note per task: task type, elapsed minutes, agent count, first check result, rework rounds and reported token counts if exposed. Mark missing counts unknown. Shared quota deltas are rough context only. They cannot establish task tokens or price. Compare median time and repeat failures with the next five similar tasks after changing one practice. Reject savings that increase regressions. Keep usage and raw traces out of public PRs.

Start with Git search. If the same lookup repeatedly fails, add a map link or deterministic check. Consider an opt-in skill only for a repeated multi-step procedure. A persistent index or agent service needs evidence that simpler retrieval fails.

## Design references

- [OpenAI harness engineering](https://openai.com/index/harness-engineering/) for a small repository map.
- [Anthropic context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) for just-in-time retrieval.
- [Codex execution plans](https://developers.openai.com/cookbook/articles/codex_exec_plans) for resumable work. Here only long tasks need a living plan.

## Check a change locally

From the root run `python scripts/verify.py --changed --base HEAD --dry-run`. Drop `--dry-run` to execute, add `--json` for paths and results. Use a known ancestor instead of HEAD to include committed work. Scope unions base-to-index, staged, unstaged and nonignored untracked files. Renames count both sides. The privacy scan sees only the index. Review and stage intended paths yourself. Any unstaged or untracked work leaves coverage incomplete.

Markdown guidance gets privacy checks. UI runs lint, tests and build. Python and fixtures run verifier tests, lint and backend tests excluding database integration. Compose runs CPU and GPU configuration checks. Mixed code areas and unknown paths run all local checks. Use README prerequisites. Each command has five minutes. Execution exits nonzero for empty, incomplete, unavailable or failed checks. Dry runs only validate planning. Diagnostics and ignored `.local/verification` logs are private. CI still owns disposable integration and release gates.
