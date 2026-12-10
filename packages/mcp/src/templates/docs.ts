import { AREA_IDS, AreaId, Graph, Spec } from "../types.js";
import { Proposal } from "../engine/propose.js";
import { normalizeAgentsFile, normalizeDocsDir } from "../engine/paths.js";

export interface GraphOptions {
  docsDir?: string;
  agentsFile?: string;
  docPaths?: Partial<Record<AreaId, string[]>>;
}

function pathsFor(area: AreaId, docs: string, docPaths?: Partial<Record<AreaId, string[]>>): string[] {
  const configured = docPaths?.[area];
  const cleaned = Array.isArray(configured)
    ? configured.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
  return cleaned.length > 0 ? cleaned : [`${docs}/${area}.md`];
}

export function buildGraph(opts: GraphOptions = {}): Graph {
  const docs = normalizeDocsDir(opts.docsDir);
  const agents = normalizeAgentsFile(opts.agentsFile);
  const nodes: Graph["nodes"] = {
    product: {
      path: `${docs}/product.md`,
      reads: [],
      relevant_when: ["scope", "users", "features", "non-goals", "success"],
      owns_invariants: [],
    },
    data: {
      path: `${docs}/data.md`,
      reads: ["product", "architecture", "security"],
      relevant_when: ["schema", "entities", "pii", "privacy", "retention", "migration"],
      owns_invariants: [],
    },
    architecture: {
      path: `${docs}/architecture.md`,
      reads: ["product"],
      relevant_when: ["api", "endpoint", "service", "component", "stack", "data-model", "integration"],
      owns_invariants: [],
    },
    security: {
      path: `${docs}/security.md`,
      reads: ["product", "architecture"],
      relevant_when: [
        "auth",
        "authentication",
        "authorization",
        "secret",
        "pii",
        "compliance",
        "threat",
        "vulnerability",
      ],
      owns_invariants: [],
    },
    governance: {
      path: `${docs}/governance.md`,
      reads: ["architecture"],
      relevant_when: ["review", "branch", "merge", "test", "process", "release"],
      owns_invariants: [],
    },
    ops: {
      path: `${docs}/ops.md`,
      reads: ["governance", "architecture"],
      relevant_when: ["deploy", "ci", "cd", "environment", "infra", "monitoring", "backup"],
      owns_invariants: [],
    },
  };
  for (const area of AREA_IDS) {
    const paths = pathsFor(area, docs, opts.docPaths);
    nodes[area].path = paths[0];
    nodes[area].paths = paths;
  }
  return { version: 1, root: agents, decisions: `${docs}/decisions.md`, nodes };
}

function fmtList(arr: string[]): string {
  return `[${arr.join(", ")}]`;
}

function frontMatter(area: AreaId, graph: Graph): string {
  const node = graph.nodes[area];
  return [
    "---",
    `id: ${area}`,
    `reads: ${fmtList(node.reads)}`,
    `relevant_when: ${fmtList(node.relevant_when)}`,
    `owns_invariants: ${fmtList(node.owns_invariants)}`,
    `updated: ${new Date().toISOString().slice(0, 10)}`,
    "---",
    "",
    "",
  ].join("\n");
}

function answersFor(spec: Spec, area: AreaId): { q: string; a: string }[] {
  return spec.areas[area].checklist
    .filter((i) => i.status !== "open" && (i.answer ?? "").trim().length > 0)
    .map((i) => ({ q: i.q, a: (i.answer ?? "").trim() }));
}

function bullets(title: string, items: string[]): string {
  const lines = items.length > 0 ? items.map((i) => `- ${i}`) : ["- TBD"];
  return [`## ${title}`, "", ...lines, "", ""].join("\n");
}

export function renderDoc(area: AreaId, spec: Spec, proposal: Proposal, graph: Graph): string {
  const title = area.charAt(0).toUpperCase() + area.slice(1);
  let body = `${frontMatter(area, graph)}# ${title}\n\n`;

  const answers = answersFor(spec, area);
  if (answers.length > 0) {
    body += "## Decisions\n\n";
    for (const a of answers) body += `- **${a.q}** ${a.a}\n`;
    body += "\n";
  }

  if (area === "product") {
    body += bullets("Scope", [spec.project.description || "TBD"]);
    body += bullets("Users", spec.project.users);
    body += bullets("Non-goals", spec.project.nonGoals);
    const features = spec.features ?? [];
    if (features.length > 0) {
      body += bullets(
        "Features",
        features.map((f) => {
          const status = f.status ? ` [${f.status}]` : "";
          const decisions = (f.decisionIds ?? []).length > 0 ? ` — decisions: ${f.decisionIds.join(", ")}` : "";
          return `${f.id} — ${f.name}${status} (${f.areas.join(", ")}): ${f.description}${decisions}`;
        }),
      );
      const answered = features.filter((f) => (f.answers ?? []).length > 0);
      if (answered.length > 0) {
        body += "## Feature details\n\n";
        for (const f of answered) {
          body += `### ${f.id} — ${f.name}\n\n`;
          for (const a of f.answers) body += `- **${a.question}** ${a.answer}\n`;
          body += "\n";
        }
      }
    }
  } else if (area === "architecture") {
    body += `## Style\n\n${proposal.architecture.style}\n\n`;
    body += "## Layers\n\n";
    for (const l of proposal.architecture.layers)
      body += `- **${l.layer}:** ${l.recommended.join(", ")} — ${l.rationale}\n`;
    body += "\n";
    body += bullets("Proposed structure", proposal.architecture.structure);
  } else if (area === "security") {
    body += "## Controls\n\n";
    for (const c of proposal.security)
      body += `- [${c.priority.toUpperCase()}] **${c.id} — ${c.title}** (${c.source}): ${c.description}\n`;
    body += "\n";
  } else if (area === "governance") {
    body += "## Rules\n\n";
    for (const g of proposal.governance)
      body += `- **${g.id}** (${g.category}): ${g.description} Rationale: ${g.rationale}\n`;
    body += "\n";
  } else if (area === "data") {
    body += bullets("Principles", proposal.data);
  } else if (area === "ops") {
    body += bullets("Principles", proposal.ops);
  }

  const inv = spec.invariants.filter((i) => i.owner === area);
  if (inv.length > 0)
    body += bullets(
      "Invariants",
      inv.map((i) => `${i.id}: ${i.text}`),
    );

  return body;
}

export function renderDecisions(spec: Spec): string {
  let body = "# Decisions\n\nAppend-only log of durable choices and their rationale.\n\n";
  if (spec.decisions.length === 0) {
    body += "_No decisions recorded yet._\n";
  } else {
    for (const d of spec.decisions) {
      const feature = d.featureId ? (spec.features ?? []).find((f) => f.id === d.featureId) : undefined;
      const link = feature ? ` (feature: ${feature.id} — ${feature.name})` : "";
      body += `- **${d.id}** (${d.date}, ${d.area}): ${d.what} — ${d.why}${link}\n`;
    }
  }
  return body;
}

export function renderAgents(spec: Spec, graph: Graph): string {
  const lines: string[] = [];
  lines.push(`# ${graph.root} — Project Charter`);
  lines.push("");
  lines.push("This file is the entry point of the project's context graph. Read it first, always.");
  lines.push("");
  lines.push("## Before you start any task");
  lines.push("");
  lines.push(
    "1. Call the `archwright_context` tool with a one-line description of the task to load the minimal relevant context.",
  );
  lines.push("2. Read the files it returns, then proceed. Do not load unrelated nodes.");
  lines.push("");
  lines.push("## Hard invariants (do not violate)");
  lines.push("");
  if (spec.invariants.length === 0) {
    lines.push("- None recorded yet. Add invariants via `archwright_update_project`.");
  } else {
    for (const inv of spec.invariants) lines.push(`- **${inv.id}** (${inv.owner}): ${inv.text}`);
  }
  lines.push("");
  lines.push("## Context graph (read only the branch that matches the task)");
  lines.push("");
  lines.push("| If the task touches | Read |");
  lines.push("|---|---|");
  for (const area of AREA_IDS) {
    const node = graph.nodes[area];
    const paths = node.paths && node.paths.length > 0 ? node.paths : [node.path];
    lines.push(`| ${node.relevant_when.join(", ")} | ${paths.join(", ")} |`);
  }
  lines.push("");
  lines.push("## Working agreement");
  lines.push("");
  lines.push("1. Plan the change and state which archwright nodes it touches.");
  lines.push("2. Confirm with the user before any risky or destructive action.");
  lines.push("3. Implement in small, reviewable steps.");
  lines.push("4. Test: run the build and tests; never claim success without running them.");
  lines.push(
    `5. Update the archwright when a durable decision changes: edit the relevant node and append to ${graph.decisions ?? "docs/decisions.md"} (record the why).`,
  );
  lines.push("");
  lines.push("## Update protocol");
  lines.push("");
  lines.push(`- Change to how the system is built: update ${graph.nodes.architecture.path}.`);
  lines.push(`- Change to data handling or privacy: update ${graph.nodes.data.path} and ${graph.nodes.security.path}.`);
  lines.push(
    `- Change to process/CI/reviews/releases: update ${graph.nodes.governance.path} and ${graph.nodes.ops.path}.`,
  );
  lines.push(
    "- New feature: run archwright_feature, answer the returned questions, and update only the affected nodes.",
  );
  lines.push(`- Every durable decision: append to ${graph.decisions ?? "docs/decisions.md"}.`);
  lines.push("");
  lines.push("---");
  lines.push(
    `Generated by Archwright for ${spec.project.name || "this project"}. Regenerate with archwright_generate after spec changes.`,
  );
  return lines.join("\n") + "\n";
}
