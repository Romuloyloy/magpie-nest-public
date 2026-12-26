# Yellow Magpie Nest contributor map

The MVP passed design review. Obtain human approval before deployment or public release. Read [SPEC](docs/SPEC.md) first. It governs shared behavior. Follow [ARCHITECTURE](docs/ARCHITECTURE.md), [TASKS](docs/TASKS.md) and [EVALUATION](docs/EVALUATION.md) for boundaries, ownership and gates.

The integrator owns shared contracts. Approve contracts before parallel work. Use isolated Git worktrees or explicitly authorized disjoint file ownership, stay within assigned files and return contract changes to the integrator. Require independent QA before release. Never publish without authorization.

Use fictional fixtures and placeholders only. Exclude personal identifiers, computer and user names, IP addresses, absolute local paths, credentials, personal logs, private repository details, third-party app data and identifying screenshots from every file, result and capture. Only hardware specs and anonymous measurements may describe the host. Ignore local settings and raw outputs. Review artifacts manually as well as scanning for secrets.

Keep runtime local and advisory. Never execute suggested actions. Report checks actually run, failures and gaps. Separate fake tests from measured inference.

For V2 work read [Workbench contracts and assignments](docs/V2.md) before changing shared behavior.

For V3 model and retrieval work, read [registry contracts](docs/V3.md) first. These supersede V2 model selection only.
