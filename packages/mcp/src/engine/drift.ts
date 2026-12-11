import { Spec } from "../types.js";
import { detectCodeDrift, CodeDriftReport } from "./code-drift.js";
import { generate, PlannedFile } from "./generate.js";
import { specHash } from "./hash.js";
import { loadConfig } from "./spec.js";
import { normalizeAgentsFile, normalizeDocsDir } from "./paths.js";

export interface DriftReport {
  generatedAt: string | null;
  /** True when the semantic spec content differs from what was last generated. */
  specChanged: boolean;
  missing: string[];
  /** All charter files that differ from the spec. */
  stale: string[];
  /** Files that differ while the spec is unchanged (hand edits). */
  manualEdits: string[];
  /** Files that differ because the spec changed since generation. */
  staleFromSpec: string[];
  unchanged: string[];
  /** Code↔evidence↔fact drift, so sync/next can recommend a rescan. */
  code: CodeDriftReport;
  summary: string;
}

function isCharterFile(path: string, docsDir: string, agentsFile: string): boolean {
  return path === agentsFile || path.startsWith(`${docsDir}/`);
}

/**
 * Compare the charter on disk with what the current spec would generate.
 * Uses a content hash to distinguish hand edits from spec changes.
 */
export async function detectDrift(spec: Spec, root: string): Promise<DriftReport> {
  // Capture this before the dry-run seeds any newly-relevant questions.
  const currentHash = specHash(spec);
  const specChanged = !spec.generatedAt || spec.generatedHash !== currentHash;

  const config = await loadConfig(root);
  const docsDir = normalizeDocsDir(config.docsDir);
  const agentsFile = normalizeAgentsFile(config.agentsFile);

  const preview = await generate(spec, root, { dryRun: true });
  const plan: PlannedFile[] = preview.plan.filter((p) => isCharterFile(p.path, docsDir, agentsFile));
  const missing = plan.filter((p) => p.status === "create").map((p) => p.path);
  const stale = plan.filter((p) => p.status === "update").map((p) => p.path);
  const unchanged = plan.filter((p) => p.status === "unchanged").map((p) => p.path);

  const manualEdits = specChanged ? [] : [...stale];
  const staleFromSpec = specChanged ? [...stale] : [];

  let summary: string;
  if (!spec.generatedAt) {
    summary = "The charter has not been generated yet. Run archwright_generate or archwright_sync with apply=true.";
  } else if (missing.length > 0) {
    summary = `${missing.length} charter file(s) are missing.`;
  } else if (stale.length > 0 && specChanged) {
    summary = `The spec changed since generation; ${stale.length} charter file(s) are stale.`;
  } else if (stale.length > 0) {
    summary = `${stale.length} charter file(s) contain manual edits that are not in the spec.`;
  } else {
    summary = "The charter is in sync with the spec.";
  }

  const code = await detectCodeDrift(spec, root);

  return {
    generatedAt: spec.generatedAt,
    specChanged,
    missing,
    stale,
    manualEdits,
    staleFromSpec,
    unchanged,
    code,
    summary,
  };
}
