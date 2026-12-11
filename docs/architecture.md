---
id: architecture
reads: [product]
relevant_when: [api, endpoint, service, component, stack, data-model, integration]
owns_invariants: []
updated: 2026-12-11
---

# Architecture

## Decisions

- **Is this primarily a web app, API/backend, mobile app, library, or data/ML product?** An MCP server plus a CLI, distributed as Node.js packages.
- **Do you have a preferred tech stack (frontend, backend, database, hosting)? If not, say 'recommend one'.** TypeScript, Node.js >= 18, @modelcontextprotocol/sdk, Prettier, Vitest; deterministic lexical retrieval and a conformance check registry with no embeddings.
- **Any hard performance, availability, or scaling requirements?** Local, low-resource usage; generation and scans are bounded by the file count, and monorepos aggregate per-package charters read-only.
- **How many developers will work on this, and what is the starting budget or time constraint?** Small open-source team with one approving review and CI gates.
- **What external services or integrations are required (payments, auth, email, storage, AI)?** MCP hosts (Claude Code, Codex, Cursor, Gemini, Zed); no network calls at runtime. archwright_enforce emits CI adapters and guardrail configs on demand.

## Style

Modular monolith (single deployable, clear internal modules)

## Layers

- **Frontend:** React + Next.js (TypeScript) — Mainstream, well-supported choice with strong ecosystem and TypeScript support.
- **Backend:** TypeScript, Node.js >= 18, @modelcontextprotocol/sdk — User-provided backend stack.
- **Database:** PostgreSQL — Reliable relational store with strong transactional guarantees and JSON support.
- **Infrastructure:** GitHub Actions, npm — User-provided hosting/infrastructure.

## Proposed structure

- /src
- /src/app
- /src/components
- /src/lib
- /src/api
- /src/db
- /test
- /.env.example

## Invariants

- INV-2: Generation never overwrites an existing charter file without a backup.
