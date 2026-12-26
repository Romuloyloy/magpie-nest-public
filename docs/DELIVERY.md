# Delivery gates

Project checks runs on push, pull request and manual dispatch. Standard Linux runners have read-only repository access. CI requires no credentials, live model or GPU.

1. Documentation and privacy runs `python scripts/check_project.py` against the Git index. It checks required files, local links, binary files, environment files and common sensitive patterns. Review staged changes and commit metadata manually before pushing. Pattern matching cannot certify privacy or inspect past commits.
2. Frontend installs locked packages, lints, type-checks, runs interaction tests and builds the production bundle.
3. Integration lints Python, runs offline tests, validates CPU and GPU Compose configurations, builds the multi-stage image and runs tests with a disposable pgvector database and fake inference. Use a fresh CI workspace only for those database commands.

## Release plan

No automatic deployment, registry publishing or model distribution. After green checks, perform independent QA, audit claims, verify licensing and privacy and obtain human release approval. A manual release workflow should verify the approved tag, rebuild the tested revision, smoke-test the Compose bundle, scan images and produce checksums, notices and a private draft. Require explicit approval before publishing. Self-hosters should retain the previous image and a compatible database backup before updating. Roll back both together if schema compatibility changes.
