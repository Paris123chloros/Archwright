# Archwright

**Turn an idea into an architecture, security, and governance charter your AI agent can follow.**

[![CI](https://github.com/Paris123chloros/Archwright/actions/workflows/ci.yml/badge.svg)](https://github.com/Paris123chloros/Archwright/actions/workflows/ci.yml)
[![npm archwright-mcp](https://img.shields.io/npm/v/archwright-mcp.svg)](https://www.npmjs.com/package/archwright-mcp)
[![npm archwright](https://img.shields.io/npm/v/archwright.svg)](https://www.npmjs.com/package/archwright)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Archwright is an open-source (MIT) **MCP server** plus a small bootstrap CLI. You describe what you want to build; your AI agent asks the right questions, proposes an architecture/security/governance plan, and generates a linked set of project docs and a machine-readable spec that keeps the agent consistent as the project grows.

Archwright does **not** ship its own LLM or API key — your chosen agent does the reasoning. Archwright provides the deterministic backbone: question banks, confidence scoring, document generation, graph validation, and consolidation.

## Why

Vibe-coding projects rot: the agent creates a pile of markdown files, gets lost, and starts hallucinating. Archwright fixes this by:
- Keeping a **single source of truth** (`.archwright/spec.json`).
- Computing **confidence deterministically** from checklist coverage (no fake "95%").
- Generating **few canonical docs** plus a **context graph** so the agent loads only what a task needs.
- Recording durable decisions with their rationale.

## How it works

1. You install the MCP server into your agent.
2. You say **"run archwright init"**.
3. The agent asks questions until confidence reaches **95%** (or you opt out with a second confirmation).
4. It proposes architecture, security, and governance. You refine until you agree.
5. It generates:
   - `AGENTS.md` (the router + invariants + working agreement)
   - `docs/product.md`, `docs/architecture.md`, `docs/security.md`, `docs/governance.md`, `docs/data.md`, `docs/ops.md`, `docs/decisions.md`
   - `.archwright/spec.json` and `.archwright/graph.json`
6. Whenever you add a feature later, say **"run archwright feature"**. The agent calls `archwright_feature` to route the feature across the existing charter, surface its guardrails, and record it.

## Setup

Add the Archwright MCP server to your agent (choose your host):

**Claude Code** — `.mcp.json` (project) or `~/.claude.json`:
```json
{
  "mcpServers": {
    "archwright": { "command": "npx", "args": ["-y", "archwright-mcp"] }
  }
}
```

**OpenAI Codex CLI** — `~/.codex/config.toml`:
```toml
[mcp_servers.archwright]
command = "npx"
args = ["-y", "archwright-mcp"]
```

**Cursor** — `.cursor/mcp.json`:
```json
{
  "mcpServers": {
    "archwright": { "command": "npx", "args": ["-y", "archwright-mcp"] }
  }
}
```

**Gemini CLI** — `settings.json`:
```json
{
  "mcpServers": {
    "archwright": { "command": "npx", "args": ["-y", "archwright-mcp"] }
  }
}
```

**Zed** — `settings.json`:
```json
{
  "context_servers": {
    "archwright": {
      "command": { "path": "npx", "args": ["-y", "archwright-mcp"] }
    }
  }
}
```

Optional bootstrap (writes a starter `AGENTS.md` and prints the config for your host):
```bash
npx archwright init --host claude
```

Then restart your agent and say: **"run archwright init"** (greenfield) or **"run archwright audit"** (existing project).

### CLI without an agent

The CLI can also drive the engine directly, so you can set up and inspect a charter without an MCP-capable agent:

```bash
npx archwright wizard            # guided setup: project details, questions, proposal, generate
npx archwright init --interactive
npx archwright status            # confidence, per-area breakdown, open questions, next step
npx archwright doctor            # checks spec, graph, config, and generated docs
npx archwright check             # deterministic conformance checks (--baseline, --json)
npx archwright list              # find nested charters in a monorepo
npx archwright export --out ./charter-export
npx archwright status --root ./my-project
```

`archwright wizard --yes` skips the final confirmation and generates at the end. When you answer a question, press Enter to mark it N/A or type `done` to stop early.

## Project root

Archwright writes into your project's root folder. It resolves the root in this order:

1. a `root` argument passed to a tool call,
2. the `ARCHWRIGHT_ROOT` environment variable,
3. the workspace root the MCP client advertises via `roots/list` (when supported),
4. the nearest folder (walking up from the working directory) containing `.archwright/`, `AGENTS.md`, `.git/`, or `package.json`.

If your agent launches MCP servers from somewhere unexpected, either set `ARCHWRIGHT_ROOT` or pass `root`.

Root detection prefers the nearest `.archwright/` or `AGENTS.md`, so a monorepo can hold one charter per package. Use `archwright list` to discover them, and pass `root`/`--root` to target a specific package.

## Tools

| Tool | Purpose |
|------|---------|
| `archwright_init` | Create `.archwright/`, seed the spec, return the playbook (`new` or `adopt`) |
| `archwright_next` | Return the single next best action and the exact tool call to take |
| `archwright_update_project` | Record project fields; direct fields replace, `append`/`remove` adjust lists, `preset` bootstraps a stack |
| `archwright_questions` | Next adaptive question batch (least-covered areas first) |
| `archwright_record_answers` | Record answers by id, reopen items (`status: "open"`), or reset with `reset` |
| `archwright_confidence` | Deterministic per-area + overall confidence, evidence coverage, and the open items that block the threshold |
| `archwright_propose` | Baseline architecture/security/governance proposal |
| `archwright_apply_decisions` | Append decisions with rationale; `feature` links them to a feature |
| `archwright_generate` | Write docs + graph; `mode=suggest/diff` previews without writing, `write` (default) writes; refuses below the threshold unless force+ack; edits are backed up |
| `archwright_context` | Minimal read set + recall for a task (context router); pass `areas` to force nodes |
| `archwright_feature` | Intake a feature: route areas, surface guardrails + questions, store answers/status, record it |
| `archwright_sync` | Detect drift between the spec and generated charter; `apply=true` regenerates |
| `archwright_validate` | Graph integrity: reachability, orphans, front-matter, node cap |
| `archwright_audit` | Scan for docs, stack, and sprawl; `consolidate` proposes moves (report-only unless `apply=true`, and never moves README/community docs); `prefill` applies suggestions |
| `archwright_scan` | Mine the repo for deterministic evidence and mark open questions with sourced suggestions |
| `archwright_confirm` | Accept, edit, or reject suggested answers; only confirmed answers count toward confidence |
| `archwright_remember` | Record durable memory (facts, rules, gotchas, incidents, qualifications, WIP); redacted and deduplicated |
| `archwright_recall` | Deterministically recall memory, decisions, features, and confirmed evidence with sources |
| `archwright_conformance` | Deterministic repo checks; `baseline: true` accepts current debt, `waivers` record decisions |
| `archwright_enforce` | Emit CI adapters and guardrails (preview by default; `apply=true` writes with backups; never clobbers unmanaged files) |
| `archwright_overview` | Aggregate every charter under a root: confidence, open questions, decisions, features, memory, and optional artifacts |
| `archwright_status` | Current spec summary + confidence + open questions |
| `archwright_config` | Read or update config (threshold, answer length, retention, output paths, locale) |

The server also exposes the `init`, `adopt`, and `feature` playbooks as MCP **prompts** (and as `archwright://playbook/*` resources), plus `archwright://spec`, `archwright://graph`, `archwright://memory`, `archwright://conformance`, and `archwright://evidence` as JSON resources.

## Adding features after generation

Once a charter exists, use `archwright_feature` to add a feature without losing the architecture, security, or governance context:

1. Describe the feature in plain language (or say **"run archwright feature"**).
2. Archwright routes it to the affected charter areas — product and architecture by default, plus data, security, governance, and ops when the description or explicit `areas` touch them — and returns:
   - the nodes to update,
   - relevant invariants, security controls, and governance rules,
   - related past decisions, and
   - feature questions to resolve before building.
3. Answer the questions, update only the affected docs, and record the durable decision with `archwright_apply_decisions` (pass `feature` to link it).

`archwright_feature` also accepts `answers` (`{ question, answer }[]`) and a `status` (`proposed`, `designed`, `building`, `shipped`). Answers are stored on the feature and rendered under **Feature details** in `docs/product.md`; linked decisions appear both on the feature and in `docs/decisions.md`.

The feature is stored in `.archwright/spec.json` under `features` and rendered into `docs/product.md` on the next `archwright_generate`. Re-recording with the same name updates it in place. The same flow is available as the `archwright://playbook/feature` resource.

## Adopting an existing project

`archwright_init` with `mode: "adopt"` scans the repository and applies low-risk prefill before asking anything:

- project name/description from `README.md` and `package.json`,
- stack from dependencies (`react` → React, `pg` → PostgreSQL, etc.) and Python manifests,
- project type from the detected stack,
- compliance mentions (GDPR, HIPAA, PCI-DSS, SOC 2, ISO 27001),
- checklist answers from README sections (features, users, non-goals) and dependency signals.

Prefill only fills empty fields and open questions; it never overwrites what you provided. The applied changes are returned as `prefillApplied` (and shown in `archwright_audit` under `prefill`). Run `archwright_audit` with `prefill: true` to apply suggestions to an existing spec later.

Running `archwright_init` with `mode: "new"` on a repository that already has signals also applies medium-confidence prefill (project type, stack, compliance) without switching to adopt. Adopted charters default to `generateMode: "suggest"` unless a mode is already configured, so the first generate is a preview.

`archwright_audit` with `consolidate: true` reports the non-canonical markdown it would move into `docs/archive/`; add `apply: true` to move it. README and community files (`CONTRIBUTING`, `SECURITY`, `CHANGELOG`, `CODEOWNERS`, `.github/**`, …) are protected and never moved.

## Confidence model

Each area (product, data, architecture, security, governance, ops) has a checklist. Confidence = resolved items / total items. Overall = average across areas. Generation is blocked below **95%** unless you explicitly override (`force=true, ack=true`). If you opt out early, Archwright shows the actual percentages and under-specified areas, and requires a second confirmation.

The threshold is configurable via `archwright_config` (stored in `.archwright/config.json`, clamped to 50-100). `archwright_confidence` and `archwright_next` return the exact open items that block the threshold, so the agent can resolve gaps instead of guessing.

`minAnswerLength` (default 3) makes confidence honest: an item counts only when it is marked N/A or answered with enough text. Short answers are reported with `reason: "short"` instead of silently passing.

### Evidence

`archwright_scan` reads manifests, CI configs, `CODEOWNERS`, schemas/migrations, `.env.example`, auth/observability dependencies, Docker/Kubernetes/Terraform, Drizzle/SQLAlchemy/ActiveRecord schemas, Firebase hosting/storage/indexes, Pulumi, CloudFormation, and ADR files, then marks open questions with `status: "suggested"` and a `source`. Suggested answers do **not** count toward confidence until you confirm them with `archwright_confirm` (`accept`, `edit`, or `reject`). `archwright_confidence` reports `evidenceCoverage` separately from the confidence gate. `archwright_next` points at `archwright_scan` when a repository has signals but no evidence yet, and at `archwright_confirm` while suggestions are pending. `archwright_scan` also returns ADR `decisionCandidates` you can record with `archwright_apply_decisions`.

### Memory and recall

`archwright_remember` stores durable context as memory entries: `fact`, `rule`, `gotcha`, `incident`,
`qualification`, `wip`, `decision`, or `feature`, each with optional `tags`, an `area`, a `fileAnchor`, and a
`source`. Entries are deduplicated by normalized text, a `supersedes` id hides the entry it replaces, and
obvious secrets (API keys, tokens, credentials) are redacted before anything is written.

`archwright_recall` ranks memory, recorded decisions, features, and confirmed evidence with a deterministic
lexical score: query-token overlap (using the context router's synonyms and stems), tag matches, a
`fileAnchor` prefix boost, an exact-phrase boost, and a small recency nudge. There are no embeddings and no
model calls. `archwright_context` returns the same entries as `recall` plus `citations`, alongside
`instructions.always` and `instructions.read`.

Memory lives in `.archwright/spec.json` by default (`memoryLocation: "repo"`). Set
`memoryLocation: "local"` with `archwright_config` to keep it in `.archwright/memory.local.json` instead; add
that file to `.gitignore` to keep it out of version control. Memory is excluded from the generation hash, so
recording a fact does not make the generated charter look stale.

`archwright_recall` also returns a deterministic qualification ledger: active `qualification` memory is grouped
into `qualified`, `gated`, and pending rows under `ledger`, with superseded entries hidden. The same view is
available at `archwright://memory`.

### Conformance

`archwright_conformance` runs deterministic checks over the repository: committed `.env` files, high-confidence
secrets (test files are skipped), charter presence and generation, managed docs, confidence, CI, tests,
lockfiles, README, CODEOWNERS, and git. Checks carry a severity, and only `error` checks fail the gate. Packs run when their archetype is
detected (`react-ts`, `android-firebase`) or can be forced with `conformancePacks`.

`baseline: true` snapshots the current failures and warnings in `.archwright/conformance-baseline.json`, so
later runs report only new debt. `waivers` record `CONFORMANCE-WAIVER` decisions with a reason; waived checks
are still reported but do not fail. `archwright_sync` and `archwright_next` also report code↔evidence↔fact
drift (evidence sources that vanished and recorded facts that disagree with the repo).

```bash
npx archwright check                 # human-readable report; exit 1 on error checks
npx archwright check --baseline      # accept current debt
npx archwright check --json          # machine-readable report
```

### Enforcement and portability

`archwright_enforce` turns the charter into runnable guardrails. It previews first and writes nothing unless
`apply: true` is set; every overwrite is backed up, and an existing file without the `Generated by Archwright`
marker is reported as `manual` instead of being clobbered. Paths owned by an area marked `external` are never
written.

Targets: `check-script` (`scripts/archwright-check.mjs`), `github-actions`, `gitlab-ci`, `circleci`, `jenkins`,
`pre-commit`, `codeowners`, `dependency-cruiser`, `semgrep`, and `gitattributes`. Omitting `targets` emits the
applicable defaults (the check script, line-ending policy, the detected CI, and CODEOWNERS when missing); pass
`all` for every target. CI adapters for GitLab, CircleCI, and Jenkins are emitted as snippets under
`.archwright/ci/` so your existing pipeline config is never overwritten.

```bash
npx archwright enforce                          # preview applicable artifacts
npx archwright enforce --apply                  # write them (backups first)
npx archwright enforce --targets gitattributes  # pick specific targets
```

Long scans emit best-effort MCP `notifications/progress` when the client supplies a progress token. Progress
never changes the result of a scan, audit, conformance run, or enforce plan.

### Monorepo overview

`archwright_overview` aggregates every charter at or under a root (depth 4 by default) without writing
anything. Aggregate confidence is the unweighted mean of each charter's overall confidence; totals for open
questions, decisions, features, memory, and qualifications are plain sums. Each row also reports whether the
charter has an evidence scan and a conformance baseline.

```bash
npx archwright overview                 # human-readable summary
npx archwright overview --depth 2       # bound the search
npx archwright overview --json          # machine-readable report
```

### Importing a charter

`archwright import --from <dir>` restores a charter from another checkout or export. It previews by default.
On `--apply`, control files (`.archwright/spec.json`, `graph.json`, `config.json`) are updated with a backup,
while project docs are only created when missing — an existing document is reported as `skipped` and left
alone. `archwright export` includes the spec, graph, and config, so an export directory can be imported
directly. Re-generate with `archwright_generate` after importing to reconcile docs.

Other config keys: `backupRetention` (default 10), `docsDir` (default `docs`), `agentsFile` (default `AGENTS.md`), `locale` (`en` or `es` for the question bank), `memoryLocation` (`repo` or `local`), `maxScanFiles` (default 200000), and `conformancePacks` (extra packs to run). The config file also accepts `generateMode` (`suggest`/`diff`/`write`), `docPaths` (map an area to existing docs), and `managed` (`external` for docs Archwright must not write). The schema is versioned (`configVersion`, current `CONFIG_VERSION`); known keys are normalized on read and write while unknown keys are preserved.

Scans are bounded: `maxScanFiles` caps how many files a walk visits, and results report `truncated` when the cap is hit instead of hanging. Retrieval ranks a bounded number of memory rows and never loads embeddings, so recall cost scales with the charter, not the repository.

An item can be reopened for editing by recording it with `status: "open"`, or reset in bulk with `reset: { all: true }`, `reset: { area: "security" }`, or `reset: { ids: [...] }`.

### Adaptive checklists

Question seeding adapts to the project so you are not asked irrelevant questions:

- **Project type** decides which areas apply (for example, a `library` is not asked data-storage questions; its data area stays at 100% and is simply not seeded).
- **`relevantWhen` triggers** make some questions optional. A question such as retention or backups is only seeded once the project context (description, stack, compliance, answers) mentions a matching signal. Questions without triggers are always asked.
- Context changes can add newly relevant questions, so a later answer may introduce a follow-up question. `archwright_next` will point at it.

### Presets and localization

`archwright_update_project` accepts a `preset` (`saas`, `api`, `cli`, `mobile`, `library`, `data-ml`) that fills an empty project's type, stack, compliance, and review model in one call; explicit fields still override the preset.

Set `locale` to `es` with `archwright_config` to serve the question bank in Spanish (`en` is the default). Answers and generated docs stay in the language you write them.

### Preview and backups

`archwright_generate` supports `mode: "suggest" | "diff" | "write"` (and `dryRun: true` as an alias for `suggest`). Read-only modes return the planned files, their `create`/`update`/`unchanged` status, and the confidence report without writing anything; `diff` also includes the previous content. Read-only modes are allowed even below the threshold so you can inspect a weak charter safely. `write` is the default.

A real generate backs up any changed `AGENTS.md` or `docs/*` file to `.archwright/backups/<timestamp>/` before overwriting it (disable with `backup: false`). Old snapshots are pruned to `backupRetention` (default 10). Unchanged files are left untouched and reported as `unchanged`.

### Drift and sync

`archwright_sync` compares the spec with the files on disk and reports `missing` and `stale` charter files. It uses a content hash stored at generation time to distinguish `manualEdits` (the spec is unchanged) from `staleFromSpec` (the spec changed since generation). Run it with `apply: true` to regenerate and reconcile; existing docs are backed up first. `archwright_next` automatically recommends `sync` when drift is detected. Sync also reports code↔evidence↔fact drift (missing evidence sources and recorded facts that disagree with the repository), and `archwright_next` recommends a rescan or conformance run when it finds any.

## Migrating from 0.3

No spec rewrite is required. Older charters are upgraded in memory on load (`migrateSpec` fills `features`,
`decisions`, `memory`, and `generatedHash`), and configs are normalized without injecting defaults.

1. Update the packages: `npm install --save-dev archwright archwright-mcp@latest`.
2. Run `npx archwright doctor`; it reports memory, evidence, baseline, and config-schema status.
3. Run `npx archwright check` to see the current conformance gate. Use `--baseline` to accept existing debt.
4. In a monorepo, run `npx archwright overview` to see every charter at once.
5. Optionally emit guardrails with `npx archwright enforce` (preview) and `--apply` to write them.

## Versioning

The package version (currently **1.0.1**) signals API stability, while `SPEC_VERSION` (2) and `CONFIG_VERSION` (1) version the data shapes independently. Older specs upgrade on load and configs are normalized; unknown config keys are preserved. See the changelog for release notes.

## Generated layout

```
AGENTS.md
docs/{product,architecture,security,governance,data,ops,decisions}.md
.archwright/spec.json   # includes recorded features
.archwright/graph.json
.archwright/config.json # optional (e.g. confidenceThreshold, memoryLocation)
.archwright/memory.local.json # only when memoryLocation is local (gitignore it)
.archwright/conformance-baseline.json # accepted conformance debt (optional)
.archwright/ci/         # CI snippets emitted by archwright_enforce
.archwright/config/     # guardrail snippets (e.g. pre-commit)
scripts/archwright-check.mjs # optional generated conformance script
.gitattributes          # optional generated line-ending policy
.archwright/backups/    # prior AGENTS.md/docs before overwrite
docs/archive/        # old md files moved here during adoption
```

## Development

Development and tests require Node 22.12+ (the test toolchain tracks patched Vitest releases). CI runs on Node 22 and 24; published packages keep a Node >= 18 runtime floor.

```bash
npm install
npm run build
npm test
```

## License

MIT © 2025 Archwright contributors
