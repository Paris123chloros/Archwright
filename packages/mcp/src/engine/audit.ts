import { promises as fs } from "node:fs";
import path from "node:path";
import { derivePrefill, Prefill } from "./prefill.js";
import { walkRepository } from "./scan.js";
import type { ProgressHandler } from "./scan.js";
import { loadConfig } from "./spec.js";

export interface AuditReport {
  root: string;
  existingArchwright: boolean;
  canonicalDocs: string[];
  otherMarkdown: string[];
  /** Non-canonical docs that are never moved (README, community files). */
  protectedMarkdown: string[];
  stackHints: { files: string[]; languages: string[] };
  prefill: Prefill;
  notes: string[];
  /** True when the scan hit the file cap before finishing. */
  truncated: boolean;
}

const CANONICAL = new Set([
  "AGENTS.md",
  "docs/product.md",
  "docs/architecture.md",
  "docs/security.md",
  "docs/governance.md",
  "docs/data.md",
  "docs/ops.md",
  "docs/decisions.md",
]);

const LANG_EXT: Record<string, string> = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".py": "Python",
  ".go": "Go",
  ".rs": "Rust",
  ".java": "Java",
  ".rb": "Ruby",
  ".php": "PHP",
};

const PROTECTED_BASENAMES = new Set([
  "readme.md",
  "contributing.md",
  "security.md",
  "changelog.md",
  "code_of_conduct.md",
  "authors.md",
  "notice.md",
  "license.md",
  "governance.md",
  "support.md",
  "codeowners",
]);
const PROTECTED_PREFIXES = [".github/", "docs/archive/"];

/** Community/README docs that consolidation must never move. */
export function isProtectedDoc(rel: string): boolean {
  const lower = rel.toLowerCase();
  if (PROTECTED_PREFIXES.some((prefix) => lower.startsWith(prefix))) return true;
  const base = lower.split("/").pop() ?? lower;
  return PROTECTED_BASENAMES.has(base);
}

export async function audit(root: string, opts: { onProgress?: ProgressHandler } = {}): Promise<AuditReport> {
  const config = await loadConfig(root);
  const { files, truncated } = await walkRepository(root, {
    maxFiles: config.maxScanFiles,
    onProgress: opts.onProgress,
  });

  const markdown = files.filter((f) => f.toLowerCase().endsWith(".md"));
  const canonicalDocs = markdown.filter((f) => CANONICAL.has(f));
  const otherMarkdown = markdown.filter((f) => !CANONICAL.has(f));
  const protectedMarkdown = otherMarkdown.filter((rel) => isProtectedDoc(rel));

  const stackFiles = files.filter((f) =>
    [
      "package.json",
      "pyproject.toml",
      "requirements.txt",
      "go.mod",
      "Cargo.toml",
      "pom.xml",
      "Gemfile",
      "composer.json",
    ].includes(path.basename(f)),
  );

  const languages = new Set<string>();
  for (const f of files) {
    const lang = LANG_EXT[path.extname(f).toLowerCase()];
    if (lang) languages.add(lang);
  }

  const notes: string[] = [];
  if (otherMarkdown.length > 0)
    notes.push(`${otherMarkdown.length} non-canonical markdown file(s) found; consider consolidating (docs/archive/).`);
  if (protectedMarkdown.length > 0)
    notes.push(`${protectedMarkdown.length} protected README/community file(s) will not be moved.`);
  if (canonicalDocs.length === 0) notes.push("No archwright documents found; this looks greenfield or unadopted.");
  if (truncated) notes.push("Repository scan stopped at the file cap; results may be incomplete.");

  const prefill = await derivePrefill(root, files);
  notes.push(...prefill.notes);

  return {
    root,
    existingArchwright: canonicalDocs.length > 0,
    canonicalDocs,
    otherMarkdown,
    protectedMarkdown,
    stackHints: { files: stackFiles, languages: [...languages].sort() },
    prefill,
    notes,
    truncated,
  };
}

export interface ConsolidateResult {
  /** Whether files were actually moved. */
  applied: boolean;
  moved: string[];
  /** Moves that would happen (empty when `apply` is true). */
  proposed: string[];
  /** Protected or already-archived files that were deliberately skipped. */
  skipped: string[];
}

/**
 * Consolidate non-canonical markdown into docs/archive/. Report-only by default;
 * only `apply: true` moves files, and protected community docs are never moved.
 */
export async function consolidate(
  root: string,
  report: AuditReport,
  opts: { apply?: boolean } = {},
): Promise<ConsolidateResult> {
  const proposed: string[] = [];
  const skipped: string[] = [];
  for (const rel of report.otherMarkdown) {
    if (rel.startsWith("docs/archive/")) continue;
    if (isProtectedDoc(rel)) {
      skipped.push(rel);
      continue;
    }
    proposed.push(rel);
  }

  if (!opts.apply) {
    return { applied: false, moved: [], proposed, skipped };
  }

  const archive = path.join(root, "docs", "archive");
  await fs.mkdir(archive, { recursive: true });
  const moved: string[] = [];
  for (const rel of proposed) {
    const src = path.join(root, rel);
    const dest = path.join(archive, rel.split("/").join("__"));
    try {
      await fs.rename(src, dest);
    } catch {
      await fs.copyFile(src, dest);
      await fs.unlink(src);
    }
    moved.push(`${rel} -> docs/archive/${path.basename(dest)}`);
  }
  return { applied: true, moved, proposed: [], skipped };
}
