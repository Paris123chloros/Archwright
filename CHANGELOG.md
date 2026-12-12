# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] - 2026-12-12

### Security

- Upgrade the test toolchain to Vitest 5.1.2, clearing six transitive vulnerabilities (2 critical,
  1 high, 3 moderate) in `vite`, `esbuild`, `tinypool`, `vite-node`, and `@vitest/mocker`.

### Changed

- Development and CI now run on Node 22.12+ (CI matrix: 22 and 24). Published packages keep their
  Node >= 18 runtime engine.
- Bump package versions to 1.0.1.

## [1.0.0] - 2026-12-12

### Highlights

- Deterministic charter intake with evidence, durable memory, conformance, and enforcement.
- Non-destructive adoption and generation: preview modes, backups, and external docs left untouched.
- 23 MCP tools, 8 resources, and a CLI covering setup, checks, enforcement, monorepo overview, and import/export.
- No bundled LLM, API key, embeddings, or runtime network calls.

### Added

- Config scaffolding for non-destructive adoption: `generateMode` (`suggest` | `diff` | `write`),
  per-area `docPaths`, and per-area `managed` authority (`external` | `managed`).
- `docPathsFor`/`docAuthorityFor` helpers plus `isGenerateMode`/`normalizeGenerateMode`.
- Spec migration hook (`migrateSpec`, `SPEC_VERSION`) to upgrade older specs on load.
- `archwright_generate` `mode` (`suggest` | `diff` | `write`); `dryRun` remains an alias for
  `suggest`, `diff` returns previous content, and `write` is the default for compatibility.
- Generated results report the effective `mode`.
- Graph nodes and `archwright_context` expose per-area `paths` from config `docPaths`.
- Ignore-aware repository walk (`engine/scan.ts`) honoring `.gitignore`/`.dockerignore`, always-skip
  generated dirs, and a file cap with `truncated` reporting.
- `archwright_audit` reports `protectedMarkdown` and `truncated`.
- MCP `prompts` capability exposing the `init`, `adopt`, and `feature` playbooks.
- `archwright_scan` (deterministic repo evidence → suggested answers with sources) and
  `archwright_confirm` (accept/edit/reject suggestions).
- `archwright_confidence` reports `evidenceCoverage` separately from confidence.
- Evidence extractors for Docker/Kubernetes/Terraform, Firestore rules, observability dependencies,
  migration directories, and ADR decision candidates (`decisionCandidates`).
- `archwright_next` recommends `archwright_scan` when a repo has signals and `archwright_confirm`
  when suggested answers await confirmation.
- Spec v2 memory store (`MemoryEntry`, `MemoryKind`) with automatic v1-to-v2 migration.
- `archwright_remember` (durable facts, rules, gotchas, incidents, qualifications, WIP) and
  `archwright_recall` (deterministic, sourced hits).
- Deterministic recall ranking over memory, decisions, features, and confirmed evidence: lexical
  tokens, tags, `fileAnchor` prefix, exact phrase, and recency. No embeddings or model calls.
- `archwright_context` now also returns `instructions`, `recall`, and `citations`.
- `memoryLocation` config (`repo` or `local`); local memory is stored in
  `.archwright/memory.local.json` and obvious secrets are redacted on write.
- `archwright_conformance`: deterministic repo checks with a registry of core checks plus
  auto-detected `react-ts` and `android-firebase` packs.
- Conformance baselines (`baseline: true`) that accept current debt and waivers recorded as
  `CONFORMANCE-WAIVER` decisions.
- `conformancePacks` config to force packs that are not auto-detected.
- `archwright check` CLI with `--baseline` and `--json`.
- `archwright_sync` and `archwright_next` report code↔evidence↔fact drift (missing evidence
  sources and recorded facts that disagree with the repository).
- `archwright_enforce` and `archwright enforce`: suggest-first CI adapters for GitHub Actions, GitLab CI,
  CircleCI, and Jenkins, plus pre-commit, CODEOWNERS, dependency-cruiser, semgrep, and `.gitattributes`
  artifacts. Unmanaged files are reported as `manual` and never overwritten; writes are backed up.
- MCP resources `archwright://memory`, `archwright://conformance`, and `archwright://evidence`.
- Best-effort MCP progress notifications for scan, audit, conformance, and enforce when the client
  supplies a progress token.
- Qualification ledger in `archwright_recall` (`ledger`) grouped into qualified, gated, and pending rows.
- `archwright_overview` and `archwright overview` for read-only multi-charter aggregation (confidence, open
  questions, decisions, features, memory, and optional artifacts).
- `archwright import --from <dir>` (preview-first): control files update with backups and project docs are only
  created when missing.
- `doctor` now reports memory, local memory, evidence, conformance baseline, and config-schema status.
- `CONFIG_VERSION` config schema version; known keys are normalized while unknown keys are preserved.
- `maxScanFiles` config (default 200000), shared by audit, evidence, conformance, code-drift, and enforce;
  truncation is reported instead of hanging.
- `archwright export` now includes `.archwright/spec.json`, `graph.json`, and `config.json`, so an export
  directory can be imported directly with `archwright import`.
- `archwright_init` with `mode: "new"` applies medium-confidence prefill when run on an existing repo, so
  project type, stack, and compliance are detected without a separate adopt step.
- Adopt-created charters default to `generateMode: "suggest"` unless a mode is already configured.
- Evidence extractors for Drizzle, SQLAlchemy, ActiveRecord, Firebase storage/indexes/hosting, Pulumi, and
  CloudFormation templates.

### Changed

- `loadConfig`/`saveConfig` normalize values on read and write (clamp thresholds, sanitize paths,
  drop invalid generate modes) without injecting defaults.
- Read-only generate modes (`suggest`/`diff`) are allowed below the confidence threshold;
  `archwright_sync` with `apply` always writes.
- `archwright_validate` accepts external docs (existence only) while still requiring front-matter
  on managed docs.
- `archwright_generate` never writes a managed doc for an area marked `external`.
- `archwright_audit` consolidation is report-only by default; `apply=true` moves files, and
  README/community docs are never moved.
- Root resolution prefers the MCP client's advertised workspace root (`roots/list`); explicit
  `root` and `ARCHWRIGHT_ROOT` still take precedence.
- `npm run dogfood` records the durable decisions and supports `--dry-run`.
- Suggested answers (`status: "suggested"`) are excluded from confidence until confirmed.
- Memory is excluded from the generation hash, so recording memory does not trigger sync drift.
- `archwright_status` reports the memory count and location.
- Only error-severity conformance checks fail the gate; warnings are advisory.
- `archwright_sync` now includes code↔evidence↔fact drift alongside spec↔doc drift.
- `walkRepository` accepts an `onProgress` handler; a failing progress callback never affects a scan.
- Conformance, audit, and evidence scans pass progress through to `walkRepository`.
- The generated data and ops proposals mention qualification memory and the conformance gate.
- Aggregate confidence across charters is the unweighted mean; charters share no state and aggregation never
  writes.
- Import leaves existing project docs untouched and reports them as `skipped`.
- `archwright_config` accepts `maxScanFiles`; `doctor` reports the effective scan cap.
- `npm run dogfood` preserves decisions recorded at runtime instead of rebuilding the log from scratch.

## [0.3.0] - 2026-12-09

### Added

- `archwright_next` returns the single next action and exact tool call.
- Reopen answers with `status: "open"` and bulk reset via `reset` (`all`, `area`, `ids`).
- Confidence reports include the open items that block the threshold.
- Configurable confidence threshold via `archwright_config` / `.archwright/config.json`.
- Configurable `minAnswerLength` so vague answers do not inflate confidence.
- Configurable output paths (`docsDir`, `agentsFile`) and `backupRetention`.
- Context router synonyms, light stemming, explicit `areas` overrides, and match reasons.
- `archwright_generate` `dryRun` preview with `create`/`update`/`unchanged` statuses.
- Timestamped backups of changed charter files, with retention pruning.
- Adaptive checklists: project-type area pruning and `relevantWhen` triggers.
- `archwright_sync` drift detection, with manual-edit vs spec-change classification.
- Adopt prefill from `package.json`/`README.md` (project, stack, type, compliance, answers).
- Feature answers, lifecycle status, and decision linkage (`archwright_feature`, `archwright_apply_decisions`).
- Localized question bank (English and Spanish) via the `locale` config key.
- Validated `archwright_update_project` with `append`/`remove` semantics and invariant ids.
- Repo presets via `update_project` (`preset`), and charter discovery (`discoverCharters`).
- CLI: `status`, `doctor`, interactive `wizard`/`init --interactive`, and `export`/`list`.
- Tests for server dispatch, adaptive intake, prefill, drift, features, and CLI.

### Changed

- `archwright_generate` is non-destructive by default: unchanged files are skipped and
  overwritten user-facing files are backed up first.
- `archwright_context` accepts explicit `areas`.
- `archwright_init` with `mode: "adopt"` applies safe prefill automatically.
- Generated docs include feature status, feature answers, and linked decisions.
- Smoke test exercises `archwright_next` and `archwright_sync`.

### Fixed

- Short trigger tokens (e.g. `ci`) no longer match unrelated words such as "decision".
- Legacy specs without `features`, `answers`, or `decisionIds` are normalized on load.
- Root resolution honours the nearest `.archwright`/`AGENTS.md` in monorepos.

## [0.2.0] - 2025

### Added

- Feature intake with guardrails, doc updates, and recorded features.
- Context graph, validation, audit/consolidation, and deterministic confidence gating.
- MCP resources for spec, graph, and playbooks.
- Bootstrap CLI that writes `AGENTS.md` and prints host MCP config.

## [0.1.0] - 2025

### Added

- Initial Archwright engine: spec, question bank, confidence, proposal, generation.

[Unreleased]: https://github.com/Paris123chloros/Archwright/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/Paris123chloros/Archwright/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/Paris123chloros/Archwright/compare/v0.3.0...v1.0.0
[0.3.0]: https://github.com/Paris123chloros/Archwright/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Paris123chloros/Archwright/releases/tag/v0.2.0
[0.1.0]: https://github.com/Paris123chloros/Archwright/releases/tag/v0.1.0
