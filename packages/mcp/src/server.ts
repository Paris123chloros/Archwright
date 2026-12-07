#!/usr/bin/env node
import { promises as fs } from "node:fs";
import path from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { AREA_IDS, AreaId, Decision, Invariant, ProjectInfo, Stack, Team, Spec } from "./types.js";
import { emptySpec, graphPath, loadSpec, saveSpec } from "./engine/spec.js";
import { computeConfidence } from "./engine/confidence.js";
import { applyAnswers, seedChecklist, selectQuestions } from "./engine/questions.js";
import { propose } from "./engine/propose.js";
import { generate } from "./engine/generate.js";
import { validate } from "./engine/validate.js";
import { readSetForTask } from "./engine/context.js";
import { audit, consolidate } from "./engine/audit.js";
import { buildGraph } from "./templates/docs.js";
import { ADOPT_PLAYBOOK, INIT_PLAYBOOK } from "./data/playbooks.js";

const ROOT = process.env.ARCHWRIGHT_ROOT ? path.resolve(process.env.ARCHWRIGHT_ROOT) : process.cwd();

const TOOLS = [
  {
    name: "archwright_init",
    description: "Initialize Archwright. mode='new' for greenfield, 'adopt' for an existing project. Returns the playbook and first questions.",
    inputSchema: { type: "object", properties: { mode: { type: "string", enum: ["new", "adopt"] } }, required: ["mode"] },
  },
  {
    name: "archwright_update_project",
    description: "Update structured project fields (project, stack, compliance, team, invariants).",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "object" },
        stack: { type: "object" },
        compliance: { type: "array", items: { type: "string" } },
        team: { type: "object" },
        invariants: { type: "array", items: { type: "object" } },
      },
    },
  },
  {
    name: "archwright_questions",
    description: "Return the next batch of adaptive questions, prioritizing the least-covered areas.",
    inputSchema: { type: "object", properties: { area: { type: "string" }, limit: { type: "number" } } },
  },
  {
    name: "archwright_record_answers",
    description: "Record answers to checklist questions by id, then return updated confidence.",
    inputSchema: { type: "object", properties: { answers: { type: "array", items: { type: "object" } } }, required: ["answers"] },
  },
  {
    name: "archwright_confidence",
    description: "Compute per-area and overall confidence from checklist coverage (deterministic).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "archwright_propose",
    description: "Assemble a baseline architecture/security/governance proposal from the current spec.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "archwright_apply_decisions",
    description: "Append approved decisions to the spec and decision log.",
    inputSchema: { type: "object", properties: { decisions: { type: "array", items: { type: "object" } } }, required: ["decisions"] },
  },
  {
    name: "archwright_generate",
    description: "Write the canonical docs + graph from the spec. Refuses below the confidence threshold unless force+ack.",
    inputSchema: { type: "object", properties: { force: { type: "boolean" }, ack: { type: "boolean" } } },
  },
  {
    name: "archwright_context",
    description: "Return the minimal set of archwright nodes relevant to a task (context router).",
    inputSchema: { type: "object", properties: { task: { type: "string" } }, required: ["task"] },
  },
  {
    name: "archwright_validate",
    description: "Validate the generated graph and docs (reachability, orphans, front-matter, node cap).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "archwright_audit",
    description: "Audit an existing project for docs, stack, and markdown sprawl. consolidate=true moves sprawl to docs/archive/.",
    inputSchema: { type: "object", properties: { consolidate: { type: "boolean" } } },
  },
  {
    name: "archwright_status",
    description: "Return current spec summary, confidence, and open-question count.",
    inputSchema: { type: "object", properties: {} },
  },
];

const RESOURCES = [
  { uri: "archwright://playbook/init", name: "Greenfield intake playbook", mimeType: "text/markdown" },
  { uri: "archwright://playbook/adopt", name: "Existing-project playbook", mimeType: "text/markdown" },
  { uri: "archwright://spec", name: "Current spec", mimeType: "application/json" },
  { uri: "archwright://graph", name: "Context graph", mimeType: "application/json" },
];

async function requireSpec(): Promise<Spec> {
  const spec = await loadSpec(ROOT);
  if (!spec) throw new Error("No archwright spec found. Run archwright_init first.");
  return spec;
}

async function dispatch(name: string, args: Record<string, unknown>): Promise<unknown> {
  const a = args as any;

  switch (name) {
    case "archwright_init": {
      const mode = a.mode === "adopt" ? "adopt" : "new";
      let spec = await loadSpec(ROOT);
      const created = spec === null;
      if (!spec) {
        spec = emptySpec();
        await saveSpec(ROOT, spec);
      }
      if (mode === "adopt") {
        const report = await audit(ROOT);
        return { root: ROOT, created, audit: report, spec, playbook: ADOPT_PLAYBOOK, nextQuestions: selectQuestions(spec) };
      }
      return { root: ROOT, created, spec, playbook: INIT_PLAYBOOK, nextQuestions: selectQuestions(spec) };
    }

    case "archwright_update_project": {
      const spec = await requireSpec();
      if (a.project) Object.assign(spec.project, a.project as Partial<ProjectInfo>);
      if (a.stack) Object.assign(spec.stack, a.stack as Partial<Stack>);
      if (Array.isArray(a.compliance)) spec.compliance = a.compliance as string[];
      if (a.team) Object.assign(spec.team, a.team as Partial<Team>);
      if (Array.isArray(a.invariants)) spec.invariants = a.invariants as Invariant[];
      seedChecklist(spec);
      const confidence = computeConfidence(spec);
      await saveSpec(ROOT, spec);
      return { spec, confidence };
    }

    case "archwright_questions": {
      const spec = await requireSpec();
      const area = typeof a.area === "string" ? (a.area as AreaId) : undefined;
      const limit = typeof a.limit === "number" ? a.limit : undefined;
      return { questions: selectQuestions(spec, { area, limit }) };
    }

    case "archwright_record_answers": {
      const spec = await requireSpec();
      const answers = (a.answers ?? []) as { id: string; answer?: string; status?: "answered" | "na" }[];
      const result = applyAnswers(spec, answers);
      const confidence = computeConfidence(spec);
      await saveSpec(ROOT, spec);
      return { ...result, confidence };
    }

    case "archwright_confidence": {
      const spec = await requireSpec();
      const confidence = computeConfidence(spec);
      await saveSpec(ROOT, spec);
      return confidence;
    }

    case "archwright_propose": {
      const spec = await requireSpec();
      return propose(spec);
    }

    case "archwright_apply_decisions": {
      const spec = await requireSpec();
      const incoming = (a.decisions ?? []) as Partial<Decision>[];
      const start = spec.decisions.length + 1;
      const date = new Date().toISOString().slice(0, 10);
      incoming.forEach((d, i) => {
        spec.decisions.push({
          id: d.id ?? `D${start + i}`,
          date: d.date ?? date,
          area: (d.area ?? "architecture") as AreaId,
          what: d.what ?? "",
          why: d.why ?? "",
        });
      });
      await saveSpec(ROOT, spec);
      return { decisions: spec.decisions };
    }

    case "archwright_generate": {
      const spec = await requireSpec();
      const result = await generate(spec, ROOT, { force: Boolean(a.force), ack: Boolean(a.ack) });
      const validation = await validate(ROOT);
      return { ...result, validation };
    }

    case "archwright_context": {
      const task = typeof a.task === "string" ? a.task : "";
      let graph;
      try {
        graph = JSON.parse(await fs.readFile(graphPath(ROOT), "utf8"));
      } catch {
        graph = buildGraph();
      }
      return readSetForTask(graph, task);
    }

    case "archwright_validate": {
      return validate(ROOT);
    }

    case "archwright_audit": {
      const report = await audit(ROOT);
      if (a.consolidate) {
        const moved = await consolidate(ROOT, report);
        return { ...report, consolidated: moved };
      }
      return report;
    }

    case "archwright_status": {
      const spec = await loadSpec(ROOT);
      if (!spec) return { initialized: false };
      const confidence = computeConfidence(spec);
      const openQuestions = AREA_IDS.reduce(
        (n, area) => n + spec.areas[area].checklist.filter((i) => i.status === "open").length,
        0,
      );
      return {
        initialized: true,
        project: spec.project,
        confidence,
        openQuestions,
        decisions: spec.decisions.length,
        generatedAt: spec.generatedAt,
      };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

async function main(): Promise<void> {
  const server = new Server(
    { name: "archwright", version: "0.1.0" },
    { capabilities: { tools: {}, resources: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name } = request.params;
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    try {
      const result = await dispatch(name, args);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { isError: true, content: [{ type: "text", text: message }] };
    }
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: RESOURCES }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const uri = request.params.uri;
    let text = "";
    if (uri === "archwright://playbook/init") {
      text = INIT_PLAYBOOK;
    } else if (uri === "archwright://playbook/adopt") {
      text = ADOPT_PLAYBOOK;
    } else if (uri === "archwright://spec") {
      const spec = await loadSpec(ROOT);
      text = JSON.stringify(spec ?? {}, null, 2);
    } else if (uri === "archwright://graph") {
      try {
        text = await fs.readFile(graphPath(ROOT), "utf8");
      } catch {
        text = JSON.stringify(buildGraph(), null, 2);
      }
    } else {
      throw new Error(`Unknown resource: ${uri}`);
    }
    const mimeType = uri === "archwright://spec" || uri === "archwright://graph" ? "application/json" : "text/markdown";
    return { contents: [{ uri, mimeType, text }] };
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
