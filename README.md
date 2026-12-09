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

## Project root

Archwright writes into your project's root folder. It resolves the root in this order:

1. a `root` argument passed to a tool call,
2. the `ARCHWRIGHT_ROOT` environment variable,
3. the nearest folder (walking up from the working directory) containing `.archwright/`, `AGENTS.md`, `.git/`, or `package.json`.

If your agent launches MCP servers from somewhere unexpected, either set `ARCHWRIGHT_ROOT` or pass `root`.

## Tools

| Tool | Purpose |
|------|---------|
| `archwright_init` | Create `.archwright/`, seed the spec, return the playbook (`new` or `adopt`) |
| `archwright_update_project` | Record project fields, stack, compliance, team, invariants |
| `archwright_questions` | Next adaptive question batch (least-covered areas first) |
| `archwright_record_answers` | Record answers by id, update confidence |
| `archwright_confidence` | Deterministic per-area + overall confidence |
| `archwright_propose` | Baseline architecture/security/governance proposal |
| `archwright_apply_decisions` | Append approved decisions with rationale |
| `archwright_generate` | Write docs + graph (refuses below 95% unless force+ack) |
| `archwright_context` | Minimal read set for a task (context router) |
| `archwright_feature` | Intake a new feature: route to affected areas, surface guardrails + questions, record it |
| `archwright_validate` | Graph integrity: reachability, orphans, front-matter, node cap |
| `archwright_audit` | Scan existing project; consolidate md sprawl to `docs/archive/` |
| `archwright_status` | Current spec summary + confidence + open questions |

## Adding features after generation

Once a charter exists, use `archwright_feature` to add a feature without losing the architecture, security, or governance context:

1. Describe the feature in plain language (or say **"run archwright feature"**).
2. Archwright routes it to the affected charter areas — product and architecture by default, plus data, security, governance, and ops when the description or explicit `areas` touch them — and returns:
   - the nodes to update,
   - relevant invariants, security controls, and governance rules,
   - related past decisions, and
   - feature questions to resolve before building.
3. Answer the questions, update only the affected docs, and record the durable decision with `archwright_apply_decisions`.

The feature is stored in `.archwright/spec.json` under `features` and rendered into `docs/product.md` on the next `archwright_generate`. Re-recording with the same name updates it in place. The same flow is available as the `archwright://playbook/feature` resource.

## Confidence model

Each area (product, data, architecture, security, governance, ops) has a checklist. Confidence = resolved items / total items. Overall = average across areas. Generation is blocked below **95%** unless you explicitly override (`force=true, ack=true`). If you opt out early, Archwright shows the actual percentages and under-specified areas, and requires a second confirmation.

## Generated layout

```
AGENTS.md
docs/{product,architecture,security,governance,data,ops,decisions}.md
.archwright/spec.json   # includes recorded features
.archwright/graph.json
docs/archive/        # old md files moved here during adoption
```

## Development

```bash
npm install
npm run build
npm test
```

## License

MIT © 2025 Archwright contributors
