---
id: governance
reads: [architecture]
relevant_when: [review, branch, merge, test, process, release]
owns_invariants: []
updated: 2026-12-11
---

# Governance

## Decisions

- **What code-review policy do you want (e.g., 1-2 reviewers, required checks)?** Require one approving review; CI must pass before merge.
- **Preferred branching and release model (trunk-based, git flow, feature flags)?** Trunk-based development with short-lived branches.
- **What testing bar must changes meet before merge?** Build, type-check, unit/integration tests, smoke, and demo must pass in CI.
- **What documentation must stay current as the project evolves?** README, CHANGELOG, SECURITY, playbooks, and the generated charter stay current.

## Rules

- **GOV-PR** (review): Require at least one approving review before merge; a solo maintainer may self-merge with a recorded rationale. Rationale: Peer review catches defects and shares knowledge.
- **GOV-CI** (process): Block merges on failing build, type-check, and tests. Rationale: Prevents broken code from reaching main.
- **GOV-TEST** (process): Every change includes or updates tests for new behavior. Rationale: Keeps the suite meaningful as the project grows.
- **GOV-DOCS** (process): Update the relevant archwright node and append a decision when a durable choice changes. Rationale: Prevents context rot and keeps the agent aligned.
- **GOV-DECISIONS** (process): Record non-trivial decisions in docs/decisions.md with the reason (why), not just the what. Rationale: Preserves rationale so future work stays consistent.
