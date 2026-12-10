# Decisions

Append-only log of durable choices and their rationale.

- **D1** (2026-12-10, architecture): Adopt is non-destructive: generate supports suggest/diff/write. — Let mid-way projects preview and merge without overwriting existing docs.
- **D2** (2026-12-10, architecture): docPaths/managed map areas to authoritative docs; external areas are never written. — Respect user-owned architecture, security, and governance docs during adoption.
- **D3** (2026-12-10, architecture): Config is normalized on load/save; an invalid generateMode is dropped. — Prevent a typo from silently selecting a destructive default.
- **D4** (2026-12-10, data): Repository scans honor .gitignore/.dockerignore and are bounded by a file cap. — Keep adoption usable on very large repositories without hanging.
- **D5** (2026-12-10, governance): Consolidation is report-only by default and never moves README/community docs. — Prevent accidental restructuring of a repository's public documentation.
- **D6** (2026-12-10, architecture): Root resolution prefers the MCP client's roots/list workspace. — Write to the host's actual project instead of an unexpected working directory.
- **D7** (2026-12-10, product): Expose init/adopt/feature playbooks as MCP prompts. — Standardize the agent workflow without relying on prose in AGENTS.md.
