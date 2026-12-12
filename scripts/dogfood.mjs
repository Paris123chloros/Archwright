#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  appendDecisions,
  applyAnswers,
  computeConfidence,
  emptySpec,
  generate,
  loadConfig,
  loadSpec,
  preserveDecisions,
  saveSpec,
  seedChecklist,
  updateProject,
} from "../packages/mcp/dist/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const previousDecisions = (await loadSpec(root).catch(() => null))?.decisions ?? [];

const answers = {
  "product-scope":
    "Archwright turns an idea into an architecture, security, and governance charter that AI coding agents can follow deterministically.",
  "product-users": "Developers and maintainers using AI coding agents; small open-source teams.",
  "product-features":
    "Deterministic intake and confidence; charter generation with preview and backups; feature intake; durable memory and deterministic recall; conformance checks with baselines and waivers; drift detection and sync; a CLI for setup, status, doctor, check, export, and monorepo discovery.",
  "product-nongoals": "No bundled LLM or API keys; no hosted service; no telemetry.",
  "product-scale": "Local, single-user usage; thousands of installs.",
  "data-entities":
    "A JSON spec (including durable memory), a context graph, generated markdown docs, config, and backup snapshots.",
  "data-pii":
    "No personal data is processed beyond the project metadata and memory the user chooses to record; memory is redacted for obvious secrets.",
  "data-retention":
    "Spec, docs, and backups stay in the repository; local memory stays in .archwright/memory.local.json, and backups are pruned by backupRetention.",
  "data-integrity":
    "Files are written per file with the spec as the source of truth; a content hash tracks generation. Import updates control files with backups and never overwrites existing project docs.",
  "arch-type": "An MCP server plus a CLI, distributed as Node.js packages.",
  "arch-stack":
    "TypeScript, Node.js >= 18, @modelcontextprotocol/sdk, Prettier, Vitest; deterministic lexical retrieval and a conformance check registry with no embeddings.",
  "arch-integrations":
    "MCP hosts (Claude Code, Codex, Cursor, Gemini, Zed); no network calls at runtime. archwright_enforce emits CI adapters and guardrail configs on demand.",
  "arch-scale":
    "Local, low-resource usage; generation and scans are bounded by the file count, and monorepos aggregate per-package charters read-only.",
  "arch-team": "Small open-source team with one approving review and CI gates.",
  "sec-auth": "No server authentication; the MCP host controls access and the CLI runs locally.",
  "sec-compliance": "Dependency hygiene and license compliance; no regulated personal data.",
  "sec-threats":
    "Path traversal, unintended file writes, and clobbering unmanaged config files; protect project files, backups, and generated artifacts.",
  "sec-secrets":
    "No secrets are stored; agents supply their own credentials, and memory redacts obvious secrets on write.",
  "sec-monitoring": "Validation output and CI logs; no runtime telemetry.",
  "gov-review": "Require one approving review; CI must pass before merge.",
  "gov-branching": "Trunk-based development with short-lived branches.",
  "gov-testing": "Build, type-check, unit/integration tests, smoke, and demo must pass in CI.",
  "gov-docs": "README, CHANGELOG, SECURITY, playbooks, and the generated charter stay current.",
  "ops-env": "Local development, GitHub Actions CI, and npm publishing.",
  "ops-cicd":
    "GitHub Actions on Node 18, 20, and 22; archwright_enforce can emit adapters for GitHub Actions, GitLab CI, CircleCI, and Jenkins.",
  "ops-observability": "CI logs, validation results, and doctor output; no runtime telemetry.",
  "ops-backup": "Generated docs are backed up under .archwright/backups with retention pruning.",
};

const spec = emptySpec();
updateProject(spec, {
  project: {
    name: "Archwright",
    type: "other",
    description:
      "An MCP server and CLI that turns an idea into an architecture, security, and governance charter an AI agent can follow.",
    users: ["Developers using AI coding agents", "Open-source maintainers"],
    scale: "Local, single-user usage; thousands of installs",
    nonGoals: ["No bundled LLM or API keys", "No hosted service", "No telemetry"],
  },
  stack: {
    backend: ["TypeScript", "Node.js >= 18", "@modelcontextprotocol/sdk"],
    database: [],
    frontend: [],
    infra: ["GitHub Actions", "npm"],
  },
  compliance: ["OWASP-Top10", "MIT"],
  team: { size: 2, reviewModel: "one reviewer" },
  invariants: [
    { id: "INV-1", text: "Never ship a bundled LLM or require an API key.", owner: "product" },
    {
      id: "INV-2",
      text: "Generation never overwrites an existing charter file without a backup.",
      owner: "architecture",
    },
    { id: "INV-3", text: "Confidence is computed deterministically from checklist coverage.", owner: "product" },
  ],
});

const decisions = [
  {
    area: "architecture",
    what: "Adopt is non-destructive: generate supports suggest/diff/write.",
    why: "Let mid-way projects preview and merge without overwriting existing docs.",
  },
  {
    area: "architecture",
    what: "docPaths/managed map areas to authoritative docs; external areas are never written.",
    why: "Respect user-owned architecture, security, and governance docs during adoption.",
  },
  {
    area: "architecture",
    what: "Config is normalized on load/save; an invalid generateMode is dropped.",
    why: "Prevent a typo from silently selecting a destructive default.",
  },
  {
    area: "data",
    what: "Repository scans honor .gitignore/.dockerignore and are bounded by a file cap.",
    why: "Keep adoption usable on very large repositories without hanging.",
  },
  {
    area: "governance",
    what: "Consolidation is report-only by default and never moves README/community docs.",
    why: "Prevent accidental restructuring of a repository's public documentation.",
  },
  {
    area: "architecture",
    what: "Root resolution prefers the MCP client's roots/list workspace.",
    why: "Write to the host's actual project instead of an unexpected working directory.",
  },
  {
    area: "product",
    what: "Expose init/adopt/feature playbooks as MCP prompts.",
    why: "Standardize the agent workflow without relying on prose in AGENTS.md.",
  },
  {
    area: "data",
    what: "Spec v2 adds a durable memory store; memoryLocation=local keeps entries in a gitignored file.",
    why: "Preserve durable context without forcing it into the committed spec or leaking credentials.",
  },
  {
    area: "architecture",
    what: "Recall is deterministic lexical ranking (no embeddings), and memory is excluded from the generation hash.",
    why: "Honor the no-LLM invariant and keep drift tied to generated docs, not recall notes.",
  },
  {
    area: "security",
    what: "Memory text is redacted for obvious secrets before it is written.",
    why: "Prevent accidental credential capture in the spec or the local memory file.",
  },
  {
    area: "governance",
    what: "Conformance is deterministic and advisory; only error checks fail the gate, and baselines accept current debt.",
    why: "Adopt existing repositories without blocking on legacy warnings while still surfacing new risks.",
  },
  {
    area: "architecture",
    what: "Checks live in a registry with auto-detected packs; sync/next report code-to-evidence and fact drift.",
    why: "Keep the charter, the evidence, and the repository aligned without an LLM.",
  },
  {
    area: "security",
    what: "Conformance fails on committed env files and high-confidence secret patterns.",
    why: "Stop credentials from reaching the repository before they are shipped.",
  },
  {
    area: "architecture",
    what: "Enforcement is suggest-first: archwright_enforce previews artifacts and only writes with apply=true, backing up before overwrite.",
    why: "Keep adoption non-destructive while making the charter enforceable.",
  },
  {
    area: "governance",
    what: "CI adapters and guardrail configs are emitted as Archwright-owned files or snippets; shared CI files and unmanaged paths are never clobbered.",
    why: "Avoid fighting a project's existing pipeline while still shipping a gate.",
  },
  {
    area: "data",
    what: "Qualification memory surfaces in recall as a deterministic ledger grouped by status; superseded entries stay hidden.",
    why: "Make qualification state visible to agents without adding a model or a second store.",
  },
  {
    area: "ops",
    what: "Progress notifications are best-effort for scan, audit, conformance, and enforce, and never affect results.",
    why: "Keep long deterministic scans responsive without coupling correctness to the transport.",
  },
  {
    area: "ops",
    what: "Enforce can emit a .gitattributes line-ending policy and never overwrites an existing one without the Archwright marker.",
    why: "Stop cross-platform CRLF churn without taking ownership of user config.",
  },
  {
    area: "architecture",
    what: "Multi-charter aggregation is read-only: aggregate confidence is the unweighted mean of per-charter confidence and charters share no state.",
    why: "Give monorepos an overview without coupling package lifecycles or writing across roots.",
  },
  {
    area: "data",
    what: "Charter import is preview-first; control files update with backups, and project docs are only created when missing.",
    why: "Move a charter between checkouts without clobbering documentation a team already owns.",
  },
  {
    area: "ops",
    what: "Config has a stable schema version (CONFIG_VERSION) with unknown keys preserved; doctor reports memory, evidence, baseline, and schema status.",
    why: "Keep configuration forward-compatible and make optional artifacts visible during upgrades.",
  },
  {
    area: "ops",
    what: "Repository scans share a configurable maxScanFiles bound (default 200,000) and report truncation instead of hanging.",
    why: "Keep large-repo adoption predictable on low-resource machines.",
  },
  {
    area: "architecture",
    what: "archwright export includes the spec, graph, and config so an export directory can be imported elsewhere.",
    why: "Make charter handoff and migration lossless without a separate bundle format.",
  },
  {
    area: "product",
    what: "archwright_init mode new prefills medium-confidence repo facts, and adopt-created charters default to generateMode suggest.",
    why: "Make first-run setup useful on existing repos without flipping a project into writes.",
  },
  {
    area: "architecture",
    what: "Evidence extractors cover Drizzle, SQLAlchemy, ActiveRecord, Firebase hosting/storage/indexes, Pulumi, and CloudFormation.",
    why: "Recognize common data and infrastructure stacks without adding a model.",
  },
  {
    area: "governance",
    what: "The dogfood script preserves decisions recorded at runtime and only regenerates the canonical decision set.",
    why: "Keep generated docs reproducible without losing feature, waiver, or project decisions.",
  },
  {
    area: "ops",
    what: "Package version 1.0.0 marks the stable spec and config schemas; SPEC_VERSION and CONFIG_VERSION stay independent of the package version.",
    why: "Signal API stability while keeping schema migrations explicit.",
  },
  {
    area: "security",
    what: "The test toolchain tracks patched Vitest releases (5.1.2+), clearing transitive audit findings.",
    why: "Keep the dependency audit clean instead of deferring security fixes to a later minor.",
  },
  {
    area: "ops",
    what: "Development and CI run on Node 22 and 24 (22.12+), while published packages keep the Node 18 runtime floor.",
    why: "Use a supported test toolchain without narrowing runtime support.",
  },
];

// Keep the original D1-D7 dates stable; add the memory decisions on their own day.
appendDecisions(
  spec,
  decisions.map((decision, index) => ({ ...decision, date: index < 7 ? "2026-12-10" : "2026-12-11" })),
);
// Keep decisions recorded at runtime (features, waivers, project choices).
preserveDecisions(spec, previousDecisions, new Set(decisions.map((decision) => decision.what.trim())));

const config = await loadConfig(root);
seedChecklist(spec, config.locale);

for (let round = 0; round < 20; round++) {
  const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
  if (confidence.meetsThreshold || confidence.openItems.length === 0) break;
  applyAnswers(
    spec,
    confidence.openItems.map((item) => ({
      id: item.id,
      answer: answers[item.id] ?? "Documented in the project charter and README.",
    })),
  );
  seedChecklist(spec, config.locale);
}

const dryRun = process.argv.includes("--dry-run");
if (!dryRun) await saveSpec(root, spec);
const result = await generate(spec, root, dryRun ? { mode: "suggest" } : {});
if (dryRun) {
  console.log(`Dogfood preview: ${result.plan.length} file(s) planned.`);
  for (const file of result.plan) console.log(`  - ${file.status}: ${file.path}`);
} else {
  console.log(`Dogfooded Archwright's own charter: ${result.files.length} file(s).`);
  for (const file of result.files) console.log(`  - ${file}`);
}
