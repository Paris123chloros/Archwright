import { promises as fs } from "node:fs";
import path from "node:path";
import { AREA_IDS, ConfidenceReport, Spec } from "../types.js";
import { computeConfidence } from "./confidence.js";
import { propose } from "./propose.js";
import { buildGraph, renderAgents, renderDecisions, renderDoc } from "../templates/docs.js";
import { archwrightDir, loadConfig } from "./spec.js";
import { seedChecklist } from "./questions.js";
import { specHash } from "./hash.js";
import { normalizeAgentsFile, normalizeBackupRetention, normalizeDocsDir } from "./paths.js";

export interface GenerateOptions {
  force?: boolean;
  ack?: boolean;
  /** Compute the file plan without writing anything. */
  dryRun?: boolean;
  /** Back up existing user-facing docs before overwriting them. Defaults to true. */
  backup?: boolean;
}

export type PlannedStatus = "create" | "update" | "unchanged";

export interface PlannedFile {
  path: string;
  status: PlannedStatus;
  content: string;
}

export interface GenerateResult {
  files: string[];
  confidence: ConfidenceReport;
  dryRun: boolean;
  plan: PlannedFile[];
  backups: string[];
}

/** Normalize line endings/trailing newlines so whitespace-only churn is not "changed". */
function normalize(content: string): string {
  return content.replace(/\r\n/g, "\n").replace(/\n+$/, "\n");
}

function backupStamp(iso: string): string {
  return iso.replace(/[:.]/g, "-");
}

/** Remove old backup snapshots, keeping the newest `keep` directories. */
export async function pruneBackups(root: string, keep: number): Promise<string[]> {
  const dir = path.join(archwrightDir(root), "backups");
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const snapshots = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const remove = snapshots.slice(0, Math.max(0, snapshots.length - keep));
  for (const name of remove) {
    await fs.rm(path.join(dir, name), { recursive: true, force: true });
  }
  return remove;
}

export async function generate(spec: Spec, root: string, opts: GenerateOptions = {}): Promise<GenerateResult> {
  const config = await loadConfig(root);
  seedChecklist(spec, config.locale);
  const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);

  // A dry run never writes, so it is safe to preview even below the threshold.
  if (!confidence.meetsThreshold && !opts.dryRun && !(opts.force && opts.ack)) {
    throw new Error(
      `Confidence ${confidence.overall}% is below ${confidence.threshold}%. ` +
        `Under-specified areas: ${confidence.underSpecified.join(", ")}. ` +
        `Resolve them, or override with force=true and ack=true.`,
    );
  }

  const now = new Date().toISOString();
  const dryRun = Boolean(opts.dryRun);
  const docsDir = normalizeDocsDir(config.docsDir);
  const agentsFile = normalizeAgentsFile(config.agentsFile);
  const generatedHash = specHash(spec);
  if (!dryRun) {
    spec.generatedAt = now;
    spec.generatedHash = generatedHash;
  }
  // In a dry run, describe the spec as it would be written without mutating the caller's object.
  const specForFile: Spec = dryRun ? { ...spec, generatedAt: now, generatedHash } : spec;

  const proposal = propose(spec);
  const graph = buildGraph({ docsDir, agentsFile });
  const contents: { rel: string; content: string }[] = [];

  for (const area of AREA_IDS) {
    contents.push({ rel: `${docsDir}/${area}.md`, content: renderDoc(area, spec, proposal, graph) });
  }
  contents.push({ rel: `${docsDir}/decisions.md`, content: renderDecisions(spec) });
  contents.push({ rel: agentsFile, content: renderAgents(spec, graph) });
  contents.push({ rel: ".archwright/graph.json", content: JSON.stringify(graph, null, 2) });
  contents.push({ rel: ".archwright/spec.json", content: JSON.stringify(specForFile, null, 2) });

  const plan: PlannedFile[] = [];
  for (const { rel, content } of contents) {
    const abs = path.join(root, rel);
    const written = normalize(content.endsWith("\n") ? content : content + "\n");
    let status: PlannedStatus = "create";
    try {
      const existing = await fs.readFile(abs, "utf8");
      status = normalize(existing) === written ? "unchanged" : "update";
    } catch {
      status = "create";
    }
    plan.push({ path: rel.split(path.sep).join("/"), status, content: written });
  }

  const isUserFacing = (rel: string): boolean => rel === agentsFile || rel.startsWith(`${docsDir}/`);

  const backups: string[] = [];
  if (!dryRun) {
    const stamp = backupStamp(now);
    for (const entry of plan) {
      if (entry.status === "unchanged") continue;
      const abs = path.join(root, entry.path);
      if (entry.status === "update" && opts.backup !== false && isUserFacing(entry.path)) {
        const backupRel = path.join(".archwright", "backups", stamp, entry.path);
        const backupAbs = path.join(root, backupRel);
        await fs.mkdir(path.dirname(backupAbs), { recursive: true });
        await fs.copyFile(abs, backupAbs);
        backups.push(backupRel.split(path.sep).join("/"));
      }
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, entry.content, "utf8");
    }
    await fs.mkdir(archwrightDir(root), { recursive: true });
    await pruneBackups(root, normalizeBackupRetention(config.backupRetention));
  }

  return {
    files: plan.map((p) => p.path),
    confidence,
    dryRun,
    plan,
    backups,
  };
}
