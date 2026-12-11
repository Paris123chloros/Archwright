import { promises as fs } from "node:fs";
import path from "node:path";

/** Directories that are always skipped, regardless of ignore files. */
const ALWAYS_SKIP_DIRS = new Set([
  ".git",
  ".archwright",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".gradle",
  ".idea",
  "target",
  "vendor",
  "generated",
  ".venv",
  "venv",
  "__pycache__",
]);

const DEFAULT_MAX_FILES = 200_000;
const IGNORE_FILES = [".gitignore", ".dockerignore"];

export interface ProgressInfo {
  stage: "scan" | "checks" | "writing";
  /** Work completed so far (files scanned or checks run). */
  progress: number;
  /** Expected total when known; scans discover files as they go. */
  total?: number;
  message: string;
}

export type ProgressHandler = (info: ProgressInfo) => void;

export interface WalkOptions {
  /** Stop after this many files and mark the result truncated. */
  maxFiles?: number;
  /** Optional progress callback; throttled to keep notifications bounded. */
  onProgress?: ProgressHandler;
}

export interface WalkResult {
  /** Repo-relative file paths, using forward slashes. */
  files: string[];
  /** True when the walk stopped at the file cap before finishing. */
  truncated: boolean;
}

export interface CompiledPattern {
  regex: RegExp;
  negated: boolean;
  dirOnly: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function globToRegex(glob: string): string {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (char === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          out += "(?:.*/)?";
        } else {
          out += ".*";
        }
      } else {
        out += "[^/]*";
      }
    } else if (char === "?") {
      out += "[^/]";
    } else {
      out += escapeRegExp(char);
    }
  }
  return out;
}

function compilePattern(line: string): CompiledPattern | null {
  let pattern = line.trim();
  if (!pattern || pattern.startsWith("#")) return null;

  const negated = pattern.startsWith("!");
  if (negated) pattern = pattern.slice(1);

  const dirOnly = pattern.endsWith("/");
  if (dirOnly) pattern = pattern.slice(0, -1);

  // A slash in the middle anchors the pattern to the ignore file's directory (the root).
  const anchored = pattern.startsWith("/") || pattern.includes("/");
  if (pattern.startsWith("/")) pattern = pattern.slice(1);
  if (!pattern) return null;

  const body = globToRegex(pattern);
  const suffix = dirOnly ? "(?:/.*)?$" : "$";
  const source = anchored ? `^${body}${suffix}` : `(?:^|/)${body}${suffix}`;
  return { regex: new RegExp(source), negated, dirOnly };
}

function compilePatterns(lines: string[]): CompiledPattern[] {
  const compiled: CompiledPattern[] = [];
  for (const line of lines) {
    const pattern = compilePattern(line);
    if (pattern) compiled.push(pattern);
  }
  return compiled;
}

function isIgnored(rel: string, isDir: boolean, patterns: CompiledPattern[]): boolean {
  let ignored = false;
  for (const pattern of patterns) {
    // A directory-only pattern cannot match a file path directly; the directory
    // is pruned before its contents are ever visited.
    if (pattern.dirOnly && !isDir) continue;
    if (pattern.regex.test(rel)) ignored = !pattern.negated;
  }
  return ignored;
}

/** Load and compile `.gitignore` and `.dockerignore` patterns from the repository root. */
export async function loadIgnorePatterns(root: string): Promise<CompiledPattern[]> {
  const lines: string[] = [];
  for (const file of IGNORE_FILES) {
    try {
      const text = await fs.readFile(path.join(root, file), "utf8");
      lines.push(...text.split(/\r?\n/));
    } catch {
      // Missing ignore files are fine.
    }
  }
  return compilePatterns(lines);
}

/**
 * Walk a repository deterministically, honoring always-skip dirs and root-level
 * ignore files. Bounded by `maxFiles` so huge repos fail safe instead of hanging.
 */
export async function walkRepository(root: string, opts: WalkOptions = {}): Promise<WalkResult> {
  const maxFiles = opts.maxFiles ?? DEFAULT_MAX_FILES;
  const patterns = await loadIgnorePatterns(root);
  const files: string[] = [];
  let truncated = false;

  const report = (): void => {
    if (!opts.onProgress) return;
    try {
      opts.onProgress({ stage: "scan", progress: files.length, message: `Scanned ${files.length} file(s).` });
    } catch {
      // A failing progress handler must never break the scan.
    }
  };

  async function walk(dir: string): Promise<void> {
    if (truncated) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (truncated) return;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (entry.isDirectory()) {
        if (ALWAYS_SKIP_DIRS.has(entry.name)) continue;
        if (isIgnored(rel, true, patterns)) continue;
        await walk(full);
      } else if (entry.isFile()) {
        if (isIgnored(rel, false, patterns)) continue;
        files.push(rel);
        if (files.length % 250 === 0) report();
        if (files.length >= maxFiles) {
          truncated = true;
          return;
        }
      }
    }
  }

  await walk(root);
  report();
  return { files, truncated };
}
