import { existsSync } from "node:fs";
import path from "node:path";

const MARKERS = [".archwright", "AGENTS.md", ".git", "package.json"];

let mcpRoot: string | null = null;

/** Set the workspace root advertised by the MCP client (via `roots/list`). */
export function setMcpRoot(root: string | null): void {
  mcpRoot = root;
}

export function detectProjectRoot(start: string): string {
  let dir = path.resolve(start);
  for (;;) {
    for (const marker of MARKERS) {
      if (existsSync(path.join(dir, marker))) return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(start);
}

export function resolveRoot(override?: string | null): string {
  if (typeof override === "string" && override.trim().length > 0) {
    return path.resolve(override.trim());
  }
  const envRoot = process.env.ARCHWRIGHT_ROOT;
  if (envRoot && envRoot.trim().length > 0) {
    return path.resolve(envRoot.trim());
  }
  if (mcpRoot) {
    return path.resolve(mcpRoot);
  }
  return detectProjectRoot(process.cwd());
}
