#!/usr/bin/env node
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import {
  AREA_IDS,
  ArchwrightConfig,
  AreaId,
  FeatureAnswer,
  FeatureStatus,
  GenerateMode,
  ResetOptions,
  Spec,
} from "./types.js";
import { emptySpec, evidencePath, graphPath, loadConfig, loadSpec, saveConfig, saveSpec } from "./engine/spec.js";
import { computeConfidence, normalizeMinAnswerLength, normalizeThreshold } from "./engine/confidence.js";
import { applyAnswers, resetAnswers, seedChecklist, selectQuestions } from "./engine/questions.js";
import { propose } from "./engine/propose.js";
import { generate } from "./engine/generate.js";
import { detectDrift } from "./engine/drift.js";
import { validate } from "./engine/validate.js";
import { readSetForTask } from "./engine/context.js";
import { analyzeFeature, recordFeature } from "./engine/feature.js";
import { appendDecisions, DecisionInput } from "./engine/decisions.js";
import { updateProject, ProjectPatch } from "./engine/project.js";
import { applyPrefill } from "./engine/prefill.js";
import { audit, consolidate } from "./engine/audit.js";
import { applySuggestions, confirmSuggestions, scanEvidence } from "./engine/evidence.js";
import type { Confirmation } from "./engine/evidence.js";
import { MEMORY_KINDS, loadAllMemory, loadLocalMemory, recordMemory, saveLocalMemory } from "./engine/memory.js";
import type { MemoryEntryInput } from "./engine/memory.js";
import { buildMemoryIndex, citationsFor, qualificationLedger, retrieve } from "./engine/retrieve.js";
import type { RecallOptions } from "./engine/retrieve.js";
import { runConformance } from "./engine/conformance.js";
import type { ConformanceWaiverInput } from "./engine/conformance.js";
import { enforce } from "./engine/enforce.js";
import { aggregateCharters } from "./engine/aggregate.js";
import type { ProgressHandler } from "./engine/scan.js";
import { nextStep } from "./engine/next.js";
import { buildGraph } from "./templates/docs.js";
import { ADOPT_PLAYBOOK, FEATURE_PLAYBOOK, INIT_PLAYBOOK } from "./data/playbooks.js";
import { SUPPORTED_LOCALES } from "./data/locales.js";
import { resolveRoot, setMcpRoot } from "./engine/root.js";
import {
  memoryLocationFor,
  normalizeAgentsFile,
  normalizeBackupRetention,
  normalizeDocsDir,
  normalizeMaxScanFiles,
} from "./engine/paths.js";

const ROOT_PROP = {
  type: "string",
  description:
    "Optional absolute project root. Defaults to ARCHWRIGHT_ROOT or the nearest project root detected from the working directory.",
};

export const TOOLS = [
  {
    name: "archwright_init",
    description:
      "Initialize Archwright. mode='new' for greenfield, 'adopt' for an existing project. Returns the playbook and first questions.",
    inputSchema: {
      type: "object",
      properties: { mode: { type: "string", enum: ["new", "adopt"] }, root: ROOT_PROP },
      required: ["mode"],
    },
  },
  {
    name: "archwright_next",
    description: "Return the single next best action and the exact tool call to take, based on the current spec.",
    inputSchema: { type: "object", properties: { root: ROOT_PROP } },
  },
  {
    name: "archwright_update_project",
    description:
      "Update project fields. Direct fields replace; use append/remove to add or remove list items without re-sending them.",
    inputSchema: {
      type: "object",
      properties: {
        preset: { type: "string", description: "Starting preset: saas, api, cli, mobile, library, data-ml." },
        project: { type: "object" },
        stack: { type: "object" },
        compliance: { type: "array", items: { type: "string" } },
        team: { type: "object" },
        invariants: { type: "array", items: { type: "object" } },
        append: {
          type: "object",
          description: "Add to existing lists (deduplicated).",
          properties: {
            project: { type: "object" },
            stack: { type: "object" },
            compliance: { type: "array", items: { type: "string" } },
            invariants: { type: "array", items: { type: "object" } },
          },
        },
        remove: {
          type: "object",
          description: "Remove from existing lists (case-insensitive; invariants by id).",
          properties: {
            project: { type: "object" },
            stack: { type: "object" },
            compliance: { type: "array", items: { type: "string" } },
            invariantIds: { type: "array", items: { type: "string" } },
          },
        },
        root: ROOT_PROP,
      },
    },
  },
  {
    name: "archwright_questions",
    description: "Return the next batch of adaptive questions, prioritizing the least-covered areas.",
    inputSchema: {
      type: "object",
      properties: { area: { type: "string" }, limit: { type: "number" }, root: ROOT_PROP },
    },
  },
  {
    name: "archwright_record_answers",
    description: "Record answers to checklist questions by id, reopen or reset items, then return updated confidence.",
    inputSchema: {
      type: "object",
      properties: {
        answers: { type: "array", items: { type: "object" } },
        reset: {
          type: "object",
          description: "Reopen items so they count against confidence again. Scope by all, area, or ids.",
          properties: {
            all: { type: "boolean" },
            area: { type: "string", enum: AREA_IDS },
            ids: { type: "array", items: { type: "string" } },
          },
        },
        root: ROOT_PROP,
      },
    },
  },
  {
    name: "archwright_confidence",
    description: "Compute per-area and overall confidence from checklist coverage (deterministic).",
    inputSchema: { type: "object", properties: { root: ROOT_PROP } },
  },
  {
    name: "archwright_propose",
    description: "Assemble a baseline architecture/security/governance proposal from the current spec.",
    inputSchema: { type: "object", properties: { root: ROOT_PROP } },
  },
  {
    name: "archwright_apply_decisions",
    description: "Append approved decisions to the spec and decision log, optionally linking them to a feature.",
    inputSchema: {
      type: "object",
      properties: {
        decisions: { type: "array", items: { type: "object" } },
        feature: { type: "string", description: "Optional feature id or name to link the decisions to." },
        root: ROOT_PROP,
      },
      required: ["decisions"],
    },
  },
  {
    name: "archwright_generate",
    description:
      "Write the canonical docs + graph from the spec. mode=suggest/diff previews without writing; mode=write (default) writes. Refuses below the confidence threshold unless force+ack.",
    inputSchema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["suggest", "diff", "write"],
          description: "suggest/diff plan without writing; write writes files (default).",
        },
        force: { type: "boolean" },
        ack: { type: "boolean" },
        dryRun: { type: "boolean", description: "Legacy alias for mode=suggest." },
        backup: { type: "boolean", description: "Back up existing AGENTS.md/docs before overwriting (default true)." },
        root: ROOT_PROP,
      },
    },
  },
  {
    name: "archwright_context",
    description:
      "Return the minimal set of charter nodes relevant to a task (context router), with optional explicit areas.",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string" },
        areas: {
          type: "array",
          items: { type: "string", enum: AREA_IDS },
          description: "Optional areas to force into the read set.",
        },
        root: ROOT_PROP,
      },
      required: ["task"],
    },
  },
  {
    name: "archwright_feature",
    description:
      "Intake a new feature onto an existing charter: route it to affected areas, return guardrails (invariants, controls, governance, related decisions), surface feature questions and doc updates, and record it in the spec.",
    inputSchema: {
      type: "object",
      properties: {
        description: { type: "string", description: "Plain-language explanation of the new feature." },
        name: {
          type: "string",
          description: "Optional short feature name; reusing a name updates the feature instead of duplicating it.",
        },
        areas: {
          type: "array",
          items: { type: "string", enum: AREA_IDS },
          description: "Optional explicit areas the feature touches.",
        },
        status: {
          type: "string",
          enum: ["proposed", "designed", "building", "shipped"],
          description: "Feature lifecycle status.",
        },
        answers: {
          type: "array",
          description: "Answers to the feature questions (stored on the feature).",
          items: {
            type: "object",
            properties: { question: { type: "string" }, answer: { type: "string" } },
            required: ["question", "answer"],
          },
        },
        record: {
          type: "boolean",
          description: "Record the feature in the spec (default true). Set false for analysis only.",
        },
        root: ROOT_PROP,
      },
      required: ["description"],
    },
  },
  {
    name: "archwright_sync",
    description:
      "Detect spec↔docs and code↔evidence↔fact drift. apply=true regenerates the charter docs (edits are backed up).",
    inputSchema: {
      type: "object",
      properties: {
        apply: { type: "boolean", description: "Regenerate to reconcile drift." },
        force: { type: "boolean" },
        ack: { type: "boolean" },
        root: ROOT_PROP,
      },
    },
  },
  {
    name: "archwright_validate",
    description: "Validate the generated graph and docs (reachability, orphans, front-matter, node cap).",
    inputSchema: { type: "object", properties: { root: ROOT_PROP } },
  },
  {
    name: "archwright_audit",
    description:
      "Audit an existing project for docs, stack, markdown sprawl, and prefill suggestions. consolidate=true proposes moves (report-only unless apply=true); prefill=true applies suggestions.",
    inputSchema: {
      type: "object",
      properties: {
        consolidate: { type: "boolean", description: "Propose moving non-canonical markdown to docs/archive/." },
        apply: { type: "boolean", description: "With consolidate, actually move files (default false)." },
        prefill: { type: "boolean", description: "Apply prefill suggestions to the existing spec." },
        root: ROOT_PROP,
      },
    },
  },
  {
    name: "archwright_scan",
    description:
      "Scan the repository for deterministic evidence and mark open questions with suggested answers that carry sources.",
    inputSchema: { type: "object", properties: { root: ROOT_PROP } },
  },
  {
    name: "archwright_confirm",
    description:
      "Confirm, edit, or reject suggested answers from archwright_scan; only confirmed answers count toward confidence.",
    inputSchema: {
      type: "object",
      properties: {
        answers: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              decision: { type: "string", enum: ["accept", "edit", "reject"] },
              answer: { type: "string" },
            },
            required: ["id", "decision"],
          },
        },
        root: ROOT_PROP,
      },
      required: ["answers"],
    },
  },
  {
    name: "archwright_remember",
    description:
      "Record durable memory entries (decisions, facts, rules, gotchas, incidents, qualifications, WIP). Text is redacted and deduplicated.",
    inputSchema: {
      type: "object",
      properties: { entries: { type: "array", items: { type: "object" } }, root: ROOT_PROP },
      required: ["entries"],
    },
  },
  {
    name: "archwright_recall",
    description:
      "Deterministically recall relevant memory, decisions, features, and confirmed evidence for a query, with sources.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        kind: { type: "string", enum: MEMORY_KINDS },
        area: { type: "string", enum: AREA_IDS },
        fileAnchor: { type: "string", description: "Boost entries anchored to this file or directory." },
        limit: { type: "number", description: "Maximum hits (default 5)." },
        root: ROOT_PROP,
      },
      required: ["query"],
    },
  },
  {
    name: "archwright_conformance",
    description:
      "Run deterministic conformance checks against the repo. baseline=true accepts current debt; waivers record durable decisions.",
    inputSchema: {
      type: "object",
      properties: {
        baseline: {
          type: "boolean",
          description: "Snapshot current failures/warnings as accepted debt.",
        },
        waivers: {
          type: "array",
          items: { type: "object" },
          description: "Waive checks by id with a reason; recorded as decisions.",
        },
        root: ROOT_PROP,
      },
    },
  },
  {
    name: "archwright_enforce",
    description:
      "Emit CI adapters and guardrails (preview by default; apply=true writes with backups). Never overwrites unmanaged files.",
    inputSchema: {
      type: "object",
      properties: {
        targets: {
          type: "array",
          items: { type: "string" },
          description:
            "check-script, github-actions, gitlab-ci, circleci, jenkins, pre-commit, codeowners, dependency-cruiser, semgrep, gitattributes, or all. Omit for applicable defaults.",
        },
        apply: {
          type: "boolean",
          description: "Write artifacts (default false = preview only). Existing files are backed up.",
        },
        root: ROOT_PROP,
      },
    },
  },
  {
    name: "archwright_overview",
    description:
      "Aggregate every charter under a root: confidence, open questions, decisions, features, memory, and optional artifacts.",
    inputSchema: {
      type: "object",
      properties: {
        depth: { type: "number", description: "Maximum directory depth to search (default 4)." },
        root: ROOT_PROP,
      },
    },
  },
  {
    name: "archwright_status",
    description: "Current spec summary + confidence + open questions.",
    inputSchema: { type: "object", properties: { root: ROOT_PROP } },
  },
  {
    name: "archwright_config",
    description:
      "Read or update Archwright config (threshold, answer length, retention, output paths, locale, memory location). Omit fields to read.",
    inputSchema: {
      type: "object",
      properties: {
        confidenceThreshold: {
          type: "number",
          description: "Required confidence (50-100) before generation is allowed.",
        },
        minAnswerLength: { type: "number", description: "Minimum answer length (1-50) to count as resolved." },
        backupRetention: { type: "number", description: "Number of backup snapshots to keep (1-100)." },
        docsDir: { type: "string", description: "Directory for generated charter docs (default docs)." },
        agentsFile: { type: "string", description: "Root charter file (default AGENTS.md)." },
        locale: { type: "string", description: "Preferred question locale (en, es)." },
        memoryLocation: {
          type: "string",
          enum: ["repo", "local"],
          description: "Store memory in the spec (repo) or in .archwright/memory.local.json (local).",
        },
        conformancePacks: {
          type: "array",
          items: { type: "string" },
          description: "Extra conformance packs to run even when not auto-detected.",
        },
        maxScanFiles: {
          type: "number",
          description: "Maximum files a repository scan may visit (100-1,000,000; default 200000).",
        },
        root: ROOT_PROP,
      },
    },
  },
];

export const RESOURCES = [
  { uri: "archwright://playbook/init", name: "Greenfield intake playbook", mimeType: "text/markdown" },
  { uri: "archwright://playbook/adopt", name: "Existing-project playbook", mimeType: "text/markdown" },
  { uri: "archwright://playbook/feature", name: "Feature intake playbook", mimeType: "text/markdown" },
  { uri: "archwright://spec", name: "Current spec", mimeType: "application/json" },
  { uri: "archwright://graph", name: "Context graph", mimeType: "application/json" },
  { uri: "archwright://memory", name: "Memory and qualification ledger", mimeType: "application/json" },
  { uri: "archwright://conformance", name: "Conformance report", mimeType: "application/json" },
  { uri: "archwright://evidence", name: "Latest evidence scan", mimeType: "application/json" },
];

export const PROMPTS = [
  { name: "init", description: "Greenfield intake playbook." },
  { name: "adopt", description: "Existing-project adoption playbook." },
  { name: "feature", description: "Feature intake playbook." },
];

/** Resolve a prompt name to its playbook text, or null when unknown. */
export function promptText(name: string): string | null {
  if (name === "init") return INIT_PLAYBOOK;
  if (name === "adopt") return ADOPT_PLAYBOOK;
  if (name === "feature") return FEATURE_PLAYBOOK;
  return null;
}

async function requireSpec(root: string): Promise<Spec> {
  const spec = await loadSpec(root);
  if (!spec) throw new Error(`No Archwright spec found at ${root}. Run archwright_init first.`);
  return spec;
}

export async function dispatch(
  name: string,
  args: Record<string, unknown>,
  onProgress?: ProgressHandler,
): Promise<unknown> {
  const a = args as any;
  const root = resolveRoot(typeof a.root === "string" ? a.root : undefined);

  switch (name) {
    case "archwright_init": {
      const mode = a.mode === "adopt" ? "adopt" : "new";
      let spec = await loadSpec(root);
      const created = spec === null;
      if (!spec) spec = emptySpec();
      const config = await loadConfig(root);
      if (mode === "adopt") {
        const report = await audit(root, { onProgress });
        const prefillApplied = applyPrefill(spec, report.prefill);
        seedChecklist(spec, config.locale);
        await saveSpec(root, spec);
        // Adopted charters start in preview mode unless the user picked a mode.
        if (config.generateMode === undefined) {
          await saveConfig(root, { ...config, generateMode: "suggest" });
        }
        return {
          root,
          created,
          audit: report,
          prefillApplied,
          spec,
          playbook: ADOPT_PLAYBOOK,
          nextQuestions: selectQuestions(spec),
        };
      }
      // A "new" charter on an existing repo still gets low-risk prefill; medium+
      // answers avoid speculative low-confidence guesses.
      const report = await audit(root, { onProgress });
      const prefillApplied = applyPrefill(spec, report.prefill, { minConfidence: "medium" });
      seedChecklist(spec, config.locale);
      await saveSpec(root, spec);
      return {
        root,
        created,
        audit: report,
        prefillApplied,
        spec,
        playbook: INIT_PLAYBOOK,
        nextQuestions: selectQuestions(spec),
      };
    }

    case "archwright_update_project": {
      const spec = await requireSpec(root);
      const config = await loadConfig(root);
      const result = updateProject(spec, a as ProjectPatch);
      seedChecklist(spec, config.locale);
      const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
      await saveSpec(root, spec);
      return { root, ...result, spec, confidence };
    }

    case "archwright_questions": {
      const spec = await requireSpec(root);
      const area = typeof a.area === "string" ? (a.area as AreaId) : undefined;
      const limit = typeof a.limit === "number" ? a.limit : undefined;
      return { root, questions: selectQuestions(spec, { area, limit }) };
    }

    case "archwright_record_answers": {
      const spec = await requireSpec(root);
      const answers = (a.answers ?? []) as { id: string; answer?: string; status?: "open" | "answered" | "na" }[];
      const reset = a.reset && typeof a.reset === "object" ? (a.reset as ResetOptions) : undefined;
      const resetResult = reset ? resetAnswers(spec, reset) : undefined;
      const result = applyAnswers(spec, answers);
      const config = await loadConfig(root);
      const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
      await saveSpec(root, spec);
      return { root, ...result, ...(resetResult ? { reset: resetResult.reset } : {}), confidence };
    }

    case "archwright_confidence": {
      const spec = await requireSpec(root);
      const config = await loadConfig(root);
      const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
      await saveSpec(root, spec);
      return { root, ...confidence };
    }

    case "archwright_propose": {
      const spec = await requireSpec(root);
      return { root, ...propose(spec) };
    }

    case "archwright_apply_decisions": {
      const spec = await requireSpec(root);
      const incoming = (a.decisions ?? []) as DecisionInput[];
      const featureRef = typeof a.feature === "string" ? a.feature : undefined;
      const result = appendDecisions(spec, incoming, featureRef);
      await saveSpec(root, spec);
      return { root, decisions: spec.decisions, added: result.decisions, linkedFeature: result.linkedFeature };
    }

    case "archwright_generate": {
      const spec = await requireSpec(root);
      const result = await generate(spec, root, {
        force: Boolean(a.force),
        ack: Boolean(a.ack),
        dryRun: Boolean(a.dryRun),
        mode: typeof a.mode === "string" ? (a.mode as GenerateMode) : undefined,
        backup: a.backup === undefined ? undefined : Boolean(a.backup),
      });
      if (result.mode !== "write") return { root, ...result };
      const validation = await validate(root);
      return { root, ...result, validation };
    }

    case "archwright_context": {
      const task = typeof a.task === "string" ? a.task : "";
      let graph;
      try {
        graph = JSON.parse(await fs.readFile(graphPath(root), "utf8"));
      } catch {
        graph = buildGraph();
      }
      const areas = Array.isArray(a.areas)
        ? (a.areas as unknown[]).filter((x): x is AreaId => typeof x === "string" && (AREA_IDS as string[]).includes(x))
        : [];
      const result = readSetForTask(graph, task, { areas });
      const spec = await loadSpec(root);
      if (!spec) return { root, ...result, recall: [], citations: [] };
      const config = await loadConfig(root);
      const memory = await loadAllMemory(root, spec, config);
      const hits = retrieve(buildMemoryIndex(spec, memory), task, { limit: 5 });
      return { root, ...result, recall: hits, citations: citationsFor(hits) };
    }

    case "archwright_feature": {
      const spec = await requireSpec(root);
      const description = typeof a.description === "string" ? a.description.trim() : "";
      if (!description) throw new Error("archwright_feature requires a non-empty description.");
      let graph;
      try {
        graph = JSON.parse(await fs.readFile(graphPath(root), "utf8"));
      } catch {
        graph = buildGraph();
      }
      const explicitAreas = Array.isArray(a.areas)
        ? (a.areas as unknown[]).filter((x): x is AreaId => typeof x === "string" && (AREA_IDS as string[]).includes(x))
        : [];
      const name = typeof a.name === "string" ? a.name : undefined;
      const status = typeof a.status === "string" ? (a.status as FeatureStatus) : undefined;
      const answers = Array.isArray(a.answers) ? (a.answers as FeatureAnswer[]) : undefined;
      const analysis = analyzeFeature(spec, graph, { description, name, areas: explicitAreas });
      let recorded = null;
      if (a.record !== false) {
        recorded = recordFeature(spec, { description, name, status, answers }, analysis.feature.areas);
        await saveSpec(root, spec);
      }
      return { root, recorded, ...analysis };
    }

    case "archwright_sync": {
      const spec = await requireSpec(root);
      const drift = await detectDrift(spec, root);
      if (!a.apply) return { root, ...drift };
      const result = await generate(spec, root, { mode: "write", force: Boolean(a.force), ack: Boolean(a.ack) });
      const validation = await validate(root);
      return { root, drift, applied: result, validation };
    }

    case "archwright_validate": {
      return { root, ...(await validate(root)) };
    }

    case "archwright_audit": {
      const report = await audit(root, { onProgress });
      const consolidated = a.consolidate ? await consolidate(root, report, { apply: Boolean(a.apply) }) : null;
      let prefillApplied: { fields: string[]; answers: string[] } | null = null;
      if (a.prefill) {
        const spec = await requireSpec(root);
        const config = await loadConfig(root);
        prefillApplied = applyPrefill(spec, report.prefill);
        seedChecklist(spec, config.locale);
        await saveSpec(root, spec);
      }
      return {
        ...report,
        ...(consolidated ? { consolidated } : {}),
        ...(prefillApplied ? { prefillApplied } : {}),
      };
    }

    case "archwright_scan": {
      const spec = await requireSpec(root);
      const result = await scanEvidence(root, { onProgress });
      const applied = applySuggestions(spec, result.suggestions);
      const config = await loadConfig(root);
      const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
      await saveSpec(root, spec);
      return { ...result, root, applied, confidence };
    }

    case "archwright_confirm": {
      const spec = await requireSpec(root);
      const updates = Array.isArray(a.answers) ? (a.answers as Confirmation[]) : [];
      const result = confirmSuggestions(spec, updates);
      const config = await loadConfig(root);
      const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
      await saveSpec(root, spec);
      return { root, ...result, confidence };
    }

    case "archwright_remember": {
      const spec = await requireSpec(root);
      const config = await loadConfig(root);
      const inputs = Array.isArray(a.entries) ? (a.entries as MemoryEntryInput[]) : [];
      if (inputs.length === 0) throw new Error("archwright_remember requires at least one entry.");
      for (const entry of inputs) {
        if (!entry || typeof entry.text !== "string" || !MEMORY_KINDS.includes(entry.kind)) {
          throw new Error(`Each memory entry needs a valid kind (${MEMORY_KINDS.join(", ")}) and text.`);
        }
      }
      const existing = await loadAllMemory(root, spec, config);
      const result = recordMemory(existing, inputs);
      let note: string | undefined;
      if (memoryLocationFor(config) === "local") {
        const local = await loadLocalMemory(root);
        await saveLocalMemory(root, [...local, ...result.added]);
        note =
          "Memory stored in .archwright/memory.local.json; add it to .gitignore to keep it out of version control.";
      } else {
        spec.memory = result.entries;
        await saveSpec(root, spec);
      }
      return { root, ...result, total: result.entries.length, ...(note ? { note } : {}) };
    }

    case "archwright_recall": {
      const spec = await requireSpec(root);
      const config = await loadConfig(root);
      const query = typeof a.query === "string" ? a.query : "";
      const kind =
        typeof a.kind === "string" && MEMORY_KINDS.includes(a.kind as MemoryEntryInput["kind"])
          ? (a.kind as MemoryEntryInput["kind"])
          : undefined;
      const area =
        typeof a.area === "string" && (AREA_IDS as string[]).includes(a.area) ? (a.area as AreaId) : undefined;
      const fileAnchor = typeof a.fileAnchor === "string" ? a.fileAnchor : undefined;
      const limit = typeof a.limit === "number" ? a.limit : undefined;
      const opts: RecallOptions = {
        ...(kind ? { kind } : {}),
        ...(area ? { area } : {}),
        ...(fileAnchor ? { fileAnchor } : {}),
        ...(limit !== undefined ? { limit } : {}),
      };
      const memory = await loadAllMemory(root, spec, config);
      const hits = retrieve(buildMemoryIndex(spec, memory), query, opts);
      return { root, query, hits, citations: citationsFor(hits), ledger: qualificationLedger(memory) };
    }

    case "archwright_conformance": {
      const waivers = Array.isArray(a.waivers) ? (a.waivers as ConformanceWaiverInput[]) : undefined;
      return await runConformance(root, {
        baseline: Boolean(a.baseline),
        ...(waivers && waivers.length > 0 ? { waivers } : {}),
        onProgress,
      });
    }

    case "archwright_enforce": {
      const targets = Array.isArray(a.targets)
        ? (a.targets as unknown[]).filter((entry): entry is string => typeof entry === "string")
        : undefined;
      return await enforce(root, { targets, apply: Boolean(a.apply), onProgress });
    }

    case "archwright_overview": {
      const depth = typeof a.depth === "number" ? Math.max(0, Math.min(10, Math.round(a.depth))) : undefined;
      return await aggregateCharters(root, depth);
    }

    case "archwright_status": {
      const spec = await loadSpec(root);
      if (!spec) return { root, initialized: false };
      const config = await loadConfig(root);
      const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
      const openQuestions = confidence.openItems.length;
      const memory = await loadAllMemory(root, spec, config);
      return {
        root,
        initialized: true,
        project: spec.project,
        confidence,
        openQuestions,
        decisions: spec.decisions.length,
        features: (spec.features ?? []).length,
        memory: memory.length,
        qualifications: qualificationLedger(memory).total,
        memoryLocation: memoryLocationFor(config),
        generatedAt: spec.generatedAt,
      };
    }

    case "archwright_next": {
      return { root, ...(await nextStep(root)) };
    }

    case "archwright_config": {
      const current = await loadConfig(root);
      const patch: ArchwrightConfig = {};
      if (a.confidenceThreshold !== undefined) {
        if (typeof a.confidenceThreshold !== "number" || !Number.isFinite(a.confidenceThreshold)) {
          throw new Error("confidenceThreshold must be a number between 50 and 100.");
        }
        patch.confidenceThreshold = normalizeThreshold(a.confidenceThreshold);
      }
      if (a.minAnswerLength !== undefined) {
        if (typeof a.minAnswerLength !== "number" || !Number.isFinite(a.minAnswerLength)) {
          throw new Error("minAnswerLength must be a number between 1 and 50.");
        }
        patch.minAnswerLength = normalizeMinAnswerLength(a.minAnswerLength);
      }
      if (a.backupRetention !== undefined) {
        if (typeof a.backupRetention !== "number" || !Number.isFinite(a.backupRetention)) {
          throw new Error("backupRetention must be a number between 1 and 100.");
        }
        patch.backupRetention = normalizeBackupRetention(a.backupRetention);
      }
      if (a.docsDir !== undefined) {
        if (typeof a.docsDir !== "string") throw new Error("docsDir must be a string.");
        patch.docsDir = normalizeDocsDir(a.docsDir);
      }
      if (a.agentsFile !== undefined) {
        if (typeof a.agentsFile !== "string") throw new Error("agentsFile must be a string.");
        patch.agentsFile = normalizeAgentsFile(a.agentsFile);
      }
      if (a.locale !== undefined) {
        if (typeof a.locale !== "string" || !SUPPORTED_LOCALES.includes(a.locale)) {
          throw new Error(`locale must be one of: ${SUPPORTED_LOCALES.join(", ")}.`);
        }
        patch.locale = a.locale;
      }
      if (a.memoryLocation !== undefined) {
        if (a.memoryLocation !== "repo" && a.memoryLocation !== "local") {
          throw new Error("memoryLocation must be 'repo' or 'local'.");
        }
        patch.memoryLocation = a.memoryLocation;
      }
      if (a.conformancePacks !== undefined) {
        if (
          !Array.isArray(a.conformancePacks) ||
          a.conformancePacks.some((entry: unknown) => typeof entry !== "string")
        ) {
          throw new Error("conformancePacks must be an array of strings.");
        }
        patch.conformancePacks = a.conformancePacks;
      }
      if (a.maxScanFiles !== undefined) {
        if (typeof a.maxScanFiles !== "number" || !Number.isFinite(a.maxScanFiles)) {
          throw new Error("maxScanFiles must be a number between 100 and 1000000.");
        }
        patch.maxScanFiles = normalizeMaxScanFiles(a.maxScanFiles);
      }

      if (Object.keys(patch).length === 0) {
        return { root, config: current, effectiveThreshold: normalizeThreshold(current.confidenceThreshold) };
      }
      const next: ArchwrightConfig = { ...current, ...patch };
      await saveConfig(root, next);
      return { root, config: next, effectiveThreshold: normalizeThreshold(next.confidenceThreshold) };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

/**
 * Adopt the client's workspace root (MCP `roots/list`) as the project root.
 * Only file:// URIs are supported; explicit `root` args and ARCHWRIGHT_ROOT still win.
 */
async function registerClientRoots(server: Server): Promise<void> {
  if (!server.getClientCapabilities()?.roots) return;
  try {
    const { roots } = await server.listRoots();
    for (const root of roots) {
      if (!root.uri.startsWith("file:")) continue;
      try {
        setMcpRoot(fileURLToPath(root.uri));
        return;
      } catch {
        // Ignore malformed file URIs and keep looking.
      }
    }
  } catch {
    // Client declined or does not implement roots/list; fall back to env/cwd.
  }
}

async function main(): Promise<void> {
  const server = new Server(
    { name: "archwright", version: "1.0.1" },
    { capabilities: { tools: {}, resources: {}, prompts: {} } },
  );
  server.oninitialized = () => {
    void registerClientRoots(server);
  };

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const { name } = request.params;
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    const progressToken = (request.params as { _meta?: { progressToken?: string | number } })._meta?.progressToken;
    const onProgress: ProgressHandler | undefined =
      progressToken === undefined
        ? undefined
        : (info) => {
            void Promise.resolve(
              extra.sendNotification({
                method: "notifications/progress",
                params: {
                  progressToken,
                  progress: info.progress,
                  ...(info.total !== undefined ? { total: info.total } : {}),
                  message: info.message,
                },
              }),
            ).catch(() => {
              // Progress is best-effort; never fail the tool call over a notification.
            });
          };
    try {
      const result = await dispatch(name, args, onProgress);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { isError: true, content: [{ type: "text", text: message }] };
    }
  });

  server.setRequestHandler(ListPromptsRequestSchema, async () => ({ prompts: PROMPTS }));

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const text = promptText(request.params.name);
    if (!text) throw new Error(`Unknown prompt: ${request.params.name}`);
    return {
      description: `${request.params.name} playbook`,
      messages: [{ role: "user" as const, content: { type: "text" as const, text } }],
    };
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: RESOURCES }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const uri = request.params.uri;
    const root = resolveRoot();
    let text = "";
    if (uri === "archwright://playbook/init") {
      text = INIT_PLAYBOOK;
    } else if (uri === "archwright://playbook/adopt") {
      text = ADOPT_PLAYBOOK;
    } else if (uri === "archwright://playbook/feature") {
      text = FEATURE_PLAYBOOK;
    } else if (uri === "archwright://spec") {
      const spec = await loadSpec(root);
      text = JSON.stringify(spec ?? {}, null, 2);
    } else if (uri === "archwright://graph") {
      try {
        text = await fs.readFile(graphPath(root), "utf8");
      } catch {
        text = JSON.stringify(buildGraph(), null, 2);
      }
    } else if (uri === "archwright://memory") {
      const spec = await loadSpec(root);
      if (!spec) {
        text = JSON.stringify({ memory: [], ledger: qualificationLedger([]) }, null, 2);
      } else {
        const config = await loadConfig(root);
        const memory = await loadAllMemory(root, spec, config);
        text = JSON.stringify({ memory, ledger: qualificationLedger(memory) }, null, 2);
      }
    } else if (uri === "archwright://conformance") {
      text = JSON.stringify(await runConformance(root), null, 2);
    } else if (uri === "archwright://evidence") {
      try {
        text = await fs.readFile(evidencePath(root), "utf8");
      } catch {
        text = JSON.stringify({ suggestions: [], decisionCandidates: [], facts: null }, null, 2);
      }
    } else {
      throw new Error(`Unknown resource: ${uri}`);
    }
    const isJson = [
      "archwright://spec",
      "archwright://graph",
      "archwright://memory",
      "archwright://conformance",
      "archwright://evidence",
    ].includes(uri);
    const mimeType = isJson ? "application/json" : "text/markdown";
    return { contents: [{ uri, mimeType, text }] };
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isEntry = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
