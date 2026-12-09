import { promises as fs } from "node:fs";
import path from "node:path";
import { loadSpec } from "./spec.js";

export interface CharterInfo {
  /** Path relative to the search root ("." for the root itself). */
  path: string;
  absolute: string;
  name: string;
  generatedAt: string | null;
  features: number;
}

const SKIP = new Set(["node_modules", ".git", "dist", "coverage", ".next", "build", "out", ".archwright", "docs"]);

/**
 * Find every Archwright charter at or under `root`, so monorepos with one
 * charter per package can be listed and addressed individually.
 */
export async function discoverCharters(root: string, maxDepth = 4): Promise<CharterInfo[]> {
  const base = path.resolve(root);
  const results: CharterInfo[] = [];

  async function walk(dir: string, depth: number): Promise<void> {
    const spec = await loadSpec(dir).catch(() => null);
    if (spec) {
      results.push({
        path: path.relative(base, dir) || ".",
        absolute: dir,
        name: spec.project.name || path.basename(dir),
        generatedAt: spec.generatedAt,
        features: (spec.features ?? []).length,
      });
    }
    if (depth >= maxDepth) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP.has(entry.name) || entry.name.startsWith(".")) continue;
      await walk(path.join(dir, entry.name), depth + 1);
    }
  }

  await walk(base, 0);
  return results.sort((a, b) => a.path.localeCompare(b.path));
}
