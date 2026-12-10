---
id: ops
reads: [governance, architecture]
relevant_when: [deploy, ci, cd, environment, infra, monitoring, backup]
owns_invariants: []
updated: 2026-12-10
---

# Ops

## Decisions

- **Which environments do you need (local, staging, production)?** Local development, GitHub Actions CI, and npm publishing.
- **How should code get deployed (platform, CI/CD tooling)?** GitHub Actions on Node 18, 20, and 22.
- **What backup and disaster-recovery expectations do you have?** Generated docs are backed up under .archwright/backups with retention pruning.

## Principles

- Provide local development via a single documented command.
- Automate build, test, and deploy in CI.
- Add structured logging and basic health/error monitoring before launch.
- Set up automated backups and test a restore.
