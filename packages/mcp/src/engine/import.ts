import { promises as fs } from "node:fs";
import path from "node:path";
import { configPath, graphPath, loadConfig, loadSpec, specPath } from "./spec.js";
import { normalizeBackupRetention } from "./paths.js";
import { pruneBackups } from "./generate.js";

export type ImportFileStatus = "create" | "update" | "unchanged" | "skipped";

export interface ImportFile {
  path: string;
  status: ImportFileStatus;
  note?: string;
}

export interface ImportResult {
  root: string;
  from: string;
  applied: boolean;
  files: ImportFile[];
  backups: string[];
  notes: string[];
}

export interface ImportOptions {
  /** Directory containing the source charter (`.archwright/spec.json`). */
  from: string;
  /** Write files. Defaults to false (preview only). */
  apply?: boolean;
}

interface SourceGraph {
  root?: string;
  decisions?: string;
  nodes?: Record<string, { path?: string; paths?: string[] }>;
}

function toRel(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "").trim();
}

function isSafeRelative(value: string): boolean {
  if (!value) return false;
  if (value.startsWith("/") || /^[a-zA-Z]:/.test(value)) return false;
  return !value.split("/").some((segment) => segment === ".." || segment === "");
}

function normalize(content: string): string {
  return content.replace(/\r\n/g, "\n").replace(/\n+$/, "\n");
}

async function readIfExists(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, "utf8");
  } catch {
    return null;
  }
}

async function readSourceGraph(from: string): Promise<SourceGraph | null> {
  try {
    return JSON.parse(await fs.readFile(graphPath(from), "utf8")) as SourceGraph;
  } catch {
    return null;
  }
}

/**
 * Import a charter (spec, graph, optional config, and generated docs) from a
 * source directory. Preview by default. Control files (`.archwright/*`) are
 * updated with a backup; project docs are only created when missing, so an
 * import never clobbers existing documentation.
 */
export async function importCharter(root: string, opts: ImportOptions): Promise<ImportResult> {
  const from = path.resolve(opts.from);
  if (from === path.resolve(root)) throw new Error("Source and destination roots are the same.");

  const spec = await loadSpec(from);
  if (!spec) throw new Error(`No Archwright spec found in ${from}. Run archwright_init or export a charter first.`);

  const graph = await readSourceGraph(from);
  const entries = new Map<string, "control" | "doc">();
  const add = (rel: string | undefined, kind: "control" | "doc") => {
    if (!rel) return;
    const cleaned = toRel(rel);
    if (!isSafeRelative(cleaned)) return;
    if (!entries.has(cleaned)) entries.set(cleaned, kind);
  };

  add(path.relative(from, specPath(from)), "control");
  add(path.relative(from, graphPath(from)), "control");
  add(path.relative(from, configPath(from)), "control");
  if (graph) {
    add(graph.root, "doc");
    add(graph.decisions, "doc");
    for (const node of Object.values(graph.nodes ?? {})) {
      for (const rel of node.paths ?? []) add(rel, "doc");
      add(node.path, "doc");
    }
  }

  const files: ImportFile[] = [];
  const pending: { rel: string; source: string; content: string; status: "create" | "update" }[] = [];
  for (const [rel, kind] of [...entries].sort(([a], [b]) => a.localeCompare(b))) {
    const source = path.join(from, rel);
    const content = await readIfExists(source);
    if (content === null) continue;
    const dest = path.join(root, rel);
    const existing = await readIfExists(dest);

    if (existing === null) {
      files.push({ path: rel, status: "create" });
      pending.push({ rel, source, content, status: "create" });
    } else if (normalize(existing) === normalize(content)) {
      files.push({ path: rel, status: "unchanged" });
    } else if (kind === "control") {
      files.push({ path: rel, status: "update" });
      pending.push({ rel, source, content, status: "update" });
    } else {
      files.push({
        path: rel,
        status: "skipped",
        note: "Existing doc left untouched; import never overwrites project docs.",
      });
    }
  }

  const backups: string[] = [];
  if (opts.apply) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    for (const entry of pending) {
      const dest = path.join(root, entry.rel);
      if (entry.status === "update") {
        const backupRel = path.join(".archwright", "backups", stamp, entry.rel);
        const backupAbs = path.join(root, backupRel);
        await fs.mkdir(path.dirname(backupAbs), { recursive: true });
        await fs.copyFile(dest, backupAbs);
        backups.push(backupRel.split(path.sep).join("/"));
      }
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, normalize(entry.content), "utf8");
    }
    const config = await loadConfig(root);
    await pruneBackups(root, normalizeBackupRetention(config.backupRetention));
  }

  const notes: string[] = [];
  if (!opts.apply) notes.push("Preview only. Re-run with apply=true to write; existing control files are backed up.");
  if (!graph) notes.push("No graph.json in the source; only the spec/config were considered.");
  if (files.some((file) => file.status === "skipped")) {
    notes.push("Some docs already exist and were skipped; review them before regenerating.");
  }

  return { root, from, applied: Boolean(opts.apply), files, backups, notes };
}
