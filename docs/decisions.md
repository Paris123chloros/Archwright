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
- **D14** (2026-12-11, architecture): Enforcement is suggest-first: archwright_enforce previews artifacts and only writes with apply=true, backing up before overwrite. — Keep adoption non-destructive while making the charter enforceable.
- **D15** (2026-12-11, governance): CI adapters and guardrail configs are emitted as Archwright-owned files or snippets; shared CI files and unmanaged paths are never clobbered. — Avoid fighting a project's existing pipeline while still shipping a gate.
- **D16** (2026-12-11, data): Qualification memory surfaces in recall as a deterministic ledger grouped by status; superseded entries stay hidden. — Make qualification state visible to agents without adding a model or a second store.
- **D17** (2026-12-11, ops): Progress notifications are best-effort for scan, audit, conformance, and enforce, and never affect results. — Keep long deterministic scans responsive without coupling correctness to the transport.
- **D18** (2026-12-11, ops): Enforce can emit a .gitattributes line-ending policy and never overwrites an existing one without the Archwright marker. — Stop cross-platform CRLF churn without taking ownership of user config.
- **D19** (2026-12-11, architecture): Multi-charter aggregation is read-only: aggregate confidence is the unweighted mean of per-charter confidence and charters share no state. — Give monorepos an overview without coupling package lifecycles or writing across roots.
- **D20** (2026-12-11, data): Charter import is preview-first; control files update with backups, and project docs are only created when missing. — Move a charter between checkouts without clobbering documentation a team already owns.
- **D21** (2026-12-11, ops): Config has a stable schema version (CONFIG_VERSION) with unknown keys preserved; doctor reports memory, evidence, baseline, and schema status. — Keep configuration forward-compatible and make optional artifacts visible during upgrades.
- **D22** (2026-12-11, ops): Repository scans share a configurable maxScanFiles bound (default 200,000) and report truncation instead of hanging. — Keep large-repo adoption predictable on low-resource machines.
- **D23** (2026-12-11, architecture): archwright export includes the spec, graph, and config so an export directory can be imported elsewhere. — Make charter handoff and migration lossless without a separate bundle format.
- **D24** (2026-12-11, product): archwright_init mode new prefills medium-confidence repo facts, and adopt-created charters default to generateMode suggest. — Make first-run setup useful on existing repos without flipping a project into writes.
- **D25** (2026-12-11, architecture): Evidence extractors cover Drizzle, SQLAlchemy, ActiveRecord, Firebase hosting/storage/indexes, Pulumi, and CloudFormation. — Recognize common data and infrastructure stacks without adding a model.
- **D26** (2026-12-11, governance): The dogfood script preserves decisions recorded at runtime and only regenerates the canonical decision set. — Keep generated docs reproducible without losing feature, waiver, or project decisions.
- **D27** (2026-12-11, ops): Package version 1.0.0 marks the stable spec and config schemas; SPEC_VERSION and CONFIG_VERSION stay independent of the package version. — Signal API stability while keeping schema migrations explicit.
- **D28** (2026-12-11, security): The test toolchain tracks patched Vitest releases (5.1.2+), clearing transitive audit findings. — Keep the dependency audit clean instead of deferring security fixes to a later minor.
- **D29** (2026-12-11, ops): Development and CI run on Node 22 and 24 (22.12+), while published packages keep the Node 18 runtime floor. — Use a supported test toolchain without narrowing runtime support.
