# Decisions

Append-only log of durable choices and their rationale.

- **D1** (2026-12-10, architecture): Adopt is non-destructive: generate supports suggest/diff/write. — Let mid-way projects preview and merge without overwriting existing docs.
- **D2** (2026-12-10, architecture): docPaths/managed map areas to authoritative docs; external areas are never written. — Respect user-owned architecture, security, and governance docs during adoption.
- **D3** (2026-12-10, architecture): Config is normalized on load/save; an invalid generateMode is dropped. — Prevent a typo from silently selecting a destructive default.
- **D4** (2026-12-10, data): Repository scans honor .gitignore/.dockerignore and are bounded by a file cap. — Keep adoption usable on very large repositories without hanging.
- **D5** (2026-12-10, governance): Consolidation is report-only by default and never moves README/community docs. — Prevent accidental restructuring of a repository's public documentation.
- **D6** (2026-12-10, architecture): Root resolution prefers the MCP client's roots/list workspace. — Write to the host's actual project instead of an unexpected working directory.
- **D7** (2026-12-10, product): Expose init/adopt/feature playbooks as MCP prompts. — Standardize the agent workflow without relying on prose in AGENTS.md.
- **D8** (2026-12-11, data): Spec v2 adds a durable memory store; memoryLocation=local keeps entries in a gitignored file. — Preserve durable context without forcing it into the committed spec or leaking credentials.
- **D9** (2026-12-11, architecture): Recall is deterministic lexical ranking (no embeddings), and memory is excluded from the generation hash. — Honor the no-LLM invariant and keep drift tied to generated docs, not recall notes.
- **D10** (2026-12-11, security): Memory text is redacted for obvious secrets before it is written. — Prevent accidental credential capture in the spec or the local memory file.
- **D11** (2026-12-11, governance): Conformance is deterministic and advisory; only error checks fail the gate, and baselines accept current debt. — Adopt existing repositories without blocking on legacy warnings while still surfacing new risks.
- **D12** (2026-12-11, architecture): Checks live in a registry with auto-detected packs; sync/next report code-to-evidence and fact drift. — Keep the charter, the evidence, and the repository aligned without an LLM.
- **D13** (2026-12-11, security): Conformance fails on committed env files and high-confidence secret patterns. — Stop credentials from reaching the repository before they are shipped.
