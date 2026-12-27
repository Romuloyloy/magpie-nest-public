# Yellow Magpie Nest contributor map

One outcome, one branch, one implementer. Start with the user's acceptance example and exclusions. Check `git status -sb`, then `git grep -n -F "symbol" -- backend tests` or scope to `frontend`. Read matching code and its nearest test. Open only relevant references.

- Shared behavior: [SPEC](docs/SPEC.md), [architecture](docs/ARCHITECTURE.md). The integrator owns contracts. Get human design review for breaking changes or new scope.
- Workbench: [V2](docs/V2.md), then relevant [V3](docs/V3.md) overrides for models, cases and suites.
- Grading or prompts: [evaluation](docs/EVALUATION.md), [prompts](docs/PROMPTS.md). Keep gold out of inference and frozen results intact.
- [Task and handoff guide](docs/WORKFLOW.md) for decisions, review and cost checks. [Delivery](docs/DELIVERY.md) for CI and release.

Preview local checks with `python scripts/verify.py --changed --base HEAD --dry-run`. Run the nearest test first. Python example: `python -m pytest -q tests/test_registry.py`. Frontend: `npm test` in `frontend`. See [developer checks](README.md#developer-checks) for setup. Stage only intended paths, run `git diff --cached --check` and `python scripts/check_project.py`, inspect the staged diff and public commit identity. Report failures and missing evidence. Require green CI and human merge approval. Require independent QA and explicit approval before deployment or release.

Use synthetic data only. Keep personal identifiers, host and user names, IPs, local paths, secrets, private links, third-party data, saved inputs, logs and identifying captures out of files, prompts, commits and PRs. Only anonymous hardware measurements may describe the host. Keep runtime local and advisory. Never execute model suggestions. Separate fake checks from measured inference.
