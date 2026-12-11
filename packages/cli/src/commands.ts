import { promises as fs } from "node:fs";
import path from "node:path";
import {
  AREA_IDS,
  computeConfidence,
  discoverCharters,
  graphPath,
  loadConfig,
  loadSpec,
  nextStep,
  normalizeThreshold,
  specPath,
  validate,
  conformanceBaselinePath,
  evidencePath,
  loadAllMemory,
  localMemoryPath,
  memoryLocationFor,
  CONFIG_VERSION,
  DEFAULT_MAX_SCAN_FILES,
} from "archwright-mcp";

import type { ArchwrightConfig, AggregateReport, ConformanceReport, EnforceResult, ImportResult } from "archwright-mcp";

export async function buildStatus(root: string): Promise<string> {
  const spec = await loadSpec(root);
  if (!spec) {
    return `No Archwright charter found at ${root}.\nRun "archwright wizard" to create one.`;
  }
  const config = await loadConfig(root);
  const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
  const step = await nextStep(root);

  const perArea = AREA_IDS.map((area) => `${area} ${confidence.perArea[area]}%`).join("  ");
  const lines = [
    `Archwright status — ${root}`,
    "",
    `Project: ${spec.project.name || "(unnamed)"} (${spec.project.type})`,
    `Confidence: ${confidence.overall}% (target ${confidence.threshold}%)`,
    `  ${perArea}`,
    `Open questions: ${confidence.openItems.length}`,
    `Decisions: ${spec.decisions.length}  |  Features: ${(spec.features ?? []).length}`,
    `Generated: ${spec.generatedAt ?? "never"}`,
    "",
    `Next: ${step.stage} — ${step.message}`,
  ];

  if (confidence.openItems.length > 0) {
    lines.push("", "Blocking questions:");
    for (const item of confidence.openItems.slice(0, 10)) {
      lines.push(`  - [${item.area}] ${item.id}: ${item.q}`);
    }
    if (confidence.openItems.length > 10) {
      lines.push(`  … ${confidence.openItems.length - 10} more (run "archwright status" after answering).`);
    }
  }

  return lines.join("\n");
}

export interface DoctorCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface DoctorResult {
  ok: boolean;
  checks: DoctorCheck[];
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

export async function runDoctor(root: string): Promise<DoctorResult> {
  const checks: DoctorCheck[] = [];

  const nodeMajor = Number.parseInt(process.versions.node.split(".")[0] ?? "0", 10);
  checks.push({ name: "Node.js >= 18", ok: nodeMajor >= 18, detail: process.versions.node });

  const spec = await loadSpec(root).catch(() => null);
  checks.push({
    name: "Spec present",
    ok: spec !== null,
    detail: spec ? specPath(root) : "missing .archwright/spec.json",
  });

  const hasGraph = await exists(graphPath(root));
  checks.push({
    name: "Graph present",
    ok: hasGraph,
    detail: hasGraph ? graphPath(root) : "missing .archwright/graph.json",
  });

  const config: ArchwrightConfig = await loadConfig(root).catch(() => ({}));
  const thresholdOk =
    config.confidenceThreshold === undefined ||
    (typeof config.confidenceThreshold === "number" &&
      config.confidenceThreshold >= 50 &&
      config.confidenceThreshold <= 100);
  checks.push({
    name: "Config valid",
    ok: thresholdOk,
    detail:
      config.confidenceThreshold === undefined ? "default 95%" : `${normalizeThreshold(config.confidenceThreshold)}%`,
  });

  if (spec) {
    const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
    checks.push({
      name: "Confidence gate",
      ok: true,
      detail: `${confidence.overall}% of ${confidence.threshold}% (${confidence.openItems.length} open)`,
    });

    const memory = await loadAllMemory(root, spec, config);
    const location = memoryLocationFor(config);
    checks.push({
      name: "Memory",
      ok: true,
      detail: `${memory.length} entr${memory.length === 1 ? "y" : "ies"} (${location})`,
    });
    if (location === "local") {
      const localExists = await exists(localMemoryPath(root));
      checks.push({
        name: "Local memory file",
        ok: true,
        detail: localExists ? localMemoryPath(root) : "not created yet (memoryLocation=local)",
      });
    }
    const hasEvidence = await exists(evidencePath(root));
    checks.push({
      name: "Evidence scan",
      ok: true,
      detail: hasEvidence ? evidencePath(root) : "not run yet (optional); run archwright_scan",
    });
    const hasBaseline = await exists(conformanceBaselinePath(root));
    checks.push({
      name: "Conformance baseline",
      ok: true,
      detail: hasBaseline ? "present (accepted debt)" : "none (optional)",
    });
    checks.push({
      name: "Config schema",
      ok: true,
      detail: `v${config.configVersion ?? CONFIG_VERSION}; scan cap ${config.maxScanFiles ?? DEFAULT_MAX_SCAN_FILES}; unknown keys preserved`,
    });
  }

  if (hasGraph) {
    const result = await validate(root).catch((err: unknown) => ({
      ok: false,
      errors: [err instanceof Error ? err.message : String(err)],
      warnings: [],
    }));
    checks.push({
      name: "Charter validates",
      ok: result.ok,
      detail: result.ok ? "graph and docs are reachable" : result.errors.join("; "),
    });
  }

  return { ok: checks.every((c) => c.ok), checks };
}

export function formatDoctor(result: DoctorResult): string {
  const lines = ["Archwright doctor", ""];
  for (const check of result.checks) {
    lines.push(`${check.ok ? "[ok]" : "[!!]"} ${check.name} — ${check.detail}`);
  }
  lines.push("", result.ok ? "All checks passed." : "Some checks failed; see above.");
  return lines.join("\n");
}

export function resolveCliRoot(rootFlag: string | undefined, fallback: string): string {
  return rootFlag ? path.resolve(rootFlag) : fallback;
}

export function formatConformance(report: ConformanceReport): string {
  const lines = [`Archwright conformance — ${report.root}`, ""];
  if (report.archetypes.length > 0) lines.push(`Archetypes: ${report.archetypes.join(", ")}`);
  lines.push(`Checks: ${report.checks.length}`, "");

  for (const check of report.checks) {
    const tag =
      check.status === "pass"
        ? "[ok]"
        : check.status === "fail"
          ? "[!!]"
          : check.status === "warn"
            ? "[warn]"
            : check.status === "waived"
              ? "[waived]"
              : check.status === "baselined"
                ? "[baselined]"
                : "[skip]";
    lines.push(`${tag} ${check.id} — ${check.message}`);
    if (check.evidence && check.evidence.length > 0) lines.push(`      ${check.evidence.join(", ")}`);
  }

  lines.push("", `Summary: ${report.summary}`);
  lines.push(report.ok ? "Conformance passed." : "Conformance failed.");
  return lines.join("\n");
}

export function formatEnforce(result: EnforceResult): string {
  const lines = [`Archwright enforce — ${result.root}`, "", `Targets: ${result.targets.join(", ")}`, ""];
  for (const artifact of result.artifacts) {
    const tag =
      artifact.status === "create"
        ? "[create]"
        : artifact.status === "update"
          ? "[update]"
          : artifact.status === "unchanged"
            ? "[same]"
            : "[manual]";
    lines.push(`${tag} ${artifact.path} — ${artifact.title}`);
    if (artifact.note) lines.push(`      ${artifact.note}`);
  }
  const written = result.artifacts.filter((a) => a.status === "create" || a.status === "update").length;
  lines.push("");
  lines.push(result.applied ? `Wrote ${written} file(s).` : "Preview only; re-run with --apply to write.");
  if (result.backups.length > 0) lines.push(`Backed up ${result.backups.length} file(s).`);
  for (const note of result.notes) lines.push(`Note: ${note}`);
  return lines.join("\n");
}

export function formatOverview(report: AggregateReport): string {
  const lines = [`Archwright overview — ${report.root}`, ""];
  if (report.charters.length === 0) {
    lines.push("No Archwright charters found under this root.");
    return lines.join("\n");
  }

  lines.push(`Charters: ${report.totals.charters}`, "");
  for (const charter of report.charters) {
    const gate = charter.meetsThreshold
      ? "meets threshold"
      : `below threshold${charter.underSpecified.length > 0 ? `: ${charter.underSpecified.join(", ")}` : ""}`;
    lines.push(`- ${charter.path} — ${charter.name} (${charter.type})`);
    lines.push(`    confidence ${charter.confidence}% / ${charter.threshold}% (${gate})`);
    lines.push(
      `    open ${charter.openQuestions} | decisions ${charter.decisions} | features ${charter.features} | ` +
        `memory ${charter.memory} | qualifications ${charter.qualifications}`,
    );
    lines.push(
      `    generated ${charter.generatedAt ?? "never"} | evidence ${charter.hasEvidence ? "yes" : "no"} | ` +
        `baseline ${charter.hasBaseline ? "yes" : "no"}`,
    );
  }

  lines.push(
    "",
    `Totals: confidence ${report.totals.confidence}% | open ${report.totals.openQuestions} | ` +
      `decisions ${report.totals.decisions} | features ${report.totals.features} | ` +
      `memory ${report.totals.memory} | qualifications ${report.totals.qualifications}`,
  );
  for (const note of report.notes) lines.push(`Note: ${note}`);
  return lines.join("\n");
}

export function formatImport(result: ImportResult): string {
  const lines = [`Archwright import — ${result.from} -> ${result.root}`, ""];
  for (const file of result.files) {
    const tag =
      file.status === "create"
        ? "[create]"
        : file.status === "update"
          ? "[update]"
          : file.status === "unchanged"
            ? "[same]"
            : "[skip]";
    lines.push(`${tag} ${file.path}`);
    if (file.note) lines.push(`      ${file.note}`);
  }
  const written = result.files.filter((f) => f.status === "create" || f.status === "update").length;
  lines.push("");
  lines.push(result.applied ? `Wrote ${written} file(s).` : "Preview only; re-run with --apply to write.");
  if (result.backups.length > 0) lines.push(`Backed up ${result.backups.length} file(s).`);
  for (const note of result.notes) lines.push(`Note: ${note}`);
  return lines.join("\n");
}

export async function listCharters(root: string): Promise<string> {
  const charters = await discoverCharters(root);
  if (charters.length === 0) {
    return `No Archwright charters found under ${root}.`;
  }
  const lines = [`Archwright charters under ${root}:`, ""];
  for (const charter of charters) {
    const generated = charter.generatedAt ? `generated ${charter.generatedAt}` : "not generated";
    lines.push(`- ${charter.path} — ${charter.name} (${generated}, ${charter.features} feature(s))`);
  }
  return lines.join("\n");
}

interface ExportGraph {
  root: string;
  decisions?: string;
  nodes: Record<string, { path: string }>;
}

/** Copy the generated charter (root file + docs nodes) to an output directory. */
export async function exportCharter(root: string, outDir: string): Promise<{ out: string; files: string[] }> {
  let graph: ExportGraph;
  try {
    graph = JSON.parse(await fs.readFile(graphPath(root), "utf8")) as ExportGraph;
  } catch {
    throw new Error("No generated charter found. Run archwright_generate first.");
  }

  const out = path.resolve(outDir);
  const rels = new Set<string>([graph.root]);
  for (const node of Object.values(graph.nodes)) rels.add(node.path);
  if (graph.decisions) rels.add(graph.decisions);
  // Include the charter state so an export can be imported elsewhere.
  rels.add(".archwright/spec.json");
  rels.add(".archwright/graph.json");
  rels.add(".archwright/config.json");

  const files: string[] = [];
  for (const rel of rels) {
    if (!rel) continue;
    const src = path.join(root, rel);
    try {
      const content = await fs.readFile(src, "utf8");
      const dest = path.join(out, rel);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, content, "utf8");
      files.push(rel.split(path.sep).join("/"));
    } catch {
      // Skip files that were never generated.
    }
  }

  const spec = await loadSpec(root);
  const title = spec?.project.name || "Project";
  const index = [`# ${title} charter export`, "", ...files.map((rel) => `- [${rel}](${rel})`), ""].join("\n");
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(path.join(out, "index.md"), index, "utf8");
  files.push("index.md");

  return { out, files };
}
