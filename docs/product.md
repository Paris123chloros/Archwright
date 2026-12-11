---
id: product
reads: []
relevant_when: [scope, users, features, non-goals, success]
owns_invariants: []
updated: 2026-12-11
---

# Product

## Decisions

- **In one or two sentences, what problem does this project solve and for whom?** Archwright turns an idea into an architecture, security, and governance charter that AI coding agents can follow deterministically.
- **Who are the primary users? List the main personas or user types.** Developers and maintainers using AI coding agents; small open-source teams.
- **What are the must-have features for a first usable version?** Deterministic intake and confidence; charter generation with preview and backups; feature intake; durable memory and deterministic recall; conformance checks with baselines and waivers; drift detection and sync; a CLI for setup, status, doctor, check, export, and monorepo discovery.
- **What is explicitly out of scope for v1 (non-goals)?** No bundled LLM or API keys; no hosted service; no telemetry.
- **What usage scale do you expect at launch (users, requests, data volume)?** Local, single-user usage; thousands of installs.

## Scope

- An MCP server and CLI that turns an idea into an architecture, security, and governance charter an AI agent can follow.

## Users

- Developers using AI coding agents
- Open-source maintainers

## Non-goals

- No bundled LLM or API keys
- No hosted service
- No telemetry

## Invariants

- INV-1: Never ship a bundled LLM or require an API key.
- INV-3: Confidence is computed deterministically from checklist coverage.
