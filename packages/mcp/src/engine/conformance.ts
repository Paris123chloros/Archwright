import { promises as fs } from "node:fs";
import path from "node:path";
import { AreaId, Decision, Spec } from "../types.js";
import { appendDecisions, DecisionInput } from "./decisions.js";
import { conformanceBaselinePath, loadConfig, loadSpec, saveSpec } from "./spec.js";
import { walkRepository } from "./scan.js";
import type { ProgressHandler } from "./scan.js";
import { detectRepoFacts, readRepoFile } from "./checks/facts.js";
import { selectChecks, ConformanceCheck, CheckOutcome, RepoFacts } from "./checks/index.js";
import { CheckSeverity } from "./checks/types.js";

export interface ConformanceWaiverInput {
  /** Check id to waive, e.g. "secret-scan". */
  id: string;
  reason?: string;
  date?: string;
}

export interface ConformanceWaiver {
  id: string;
  reason: string;
}

export type ConformanceStatus = "pass" | "fail" | "warn" | "skip" | "waived" | "baselined";

export interface ConformanceResult {
  id: string;
  title: string;
  area: AreaId;
  severity: CheckSeverity;
  pack: string;
  status: ConformanceStatus;
  message: string;
  evidence?: string[];
}

export interface ConformanceBaselineInfo {
  file: string;
  applied: boolean;
  /** Check ids recorded as existing debt. */
  debt: string[];
}

export interface ConformanceReport {
  root: string;
  ok: boolean;
  archetypes: string[];
  facts: RepoFacts;
  checks: ConformanceResult[];
  counts: Record<ConformanceStatus, number>;
  waivers: ConformanceWaiver[];
  recordedWaiverIds: string[];
  baseline: ConformanceBaselineInfo | null;
  summary: string;
}

export interface RunConformanceOptions {
  /** Snapshot the current failures/warnings as accepted debt. */
  baseline?: boolean;
  /** Record waiver decisions before running. */
  waivers?: ConformanceWaiverInput[];
  /** Optional progress callback for long scans and check batches. */
  onProgress?: ProgressHandler;
}

interface BaselineFile {
  version: 1;
  generatedAt: string;
  checks: { id: string; severity: string }[];
}

const WAIVER_RE = /^CONFORMANCE-WAIVER\s+([a-z0-9-]+)\s*:\s*(.*)$/i;

/** Waivers are durable decisions, so parse them back out of `spec.decisions`. */
export function conformanceWaivers(spec: Spec): Map<string, string> {
  const waivers = new Map<string, string>();
  for (const decision of spec.decisions ?? []) {
    const match = WAIVER_RE.exec(decision.what.trim());
    if (!match) continue;
    waivers.set(match[1].toLowerCase(), decision.why.trim() || "No reason given");
  }
  return waivers;
}

export function recordConformanceWaivers(
  spec: Spec,
  inputs: ConformanceWaiverInput[],
  checks: ConformanceCheck[],
): Decision[] {
  const known = new Map(checks.map((check) => [check.id, check]));
  const decisions: DecisionInput[] = [];
  for (const input of inputs) {
    if (!input || typeof input.id !== "string") continue;
    const check = known.get(input.id);
    if (!check) throw new Error(`Unknown conformance check: ${input.id}`);
    decisions.push({
      area: check.area,
      what: `CONFORMANCE-WAIVER ${check.id}: ${check.title}`,
      why: (input.reason ?? "").trim() || "No reason given",
      ...(input.date ? { date: input.date } : {}),
    });
  }
  return appendDecisions(spec, decisions).decisions;
}

async function readBaseline(root: string): Promise<BaselineFile | null> {
  try {
    const raw = await fs.readFile(conformanceBaselinePath(root), "utf8");
    const parsed = JSON.parse(raw) as BaselineFile;
    return Array.isArray(parsed.checks) ? parsed : null;
  } catch {
    return null;
  }
}

async function writeBaseline(root: string, results: ConformanceResult[]): Promise<void> {
  const file = conformanceBaselinePath(root);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const payload: BaselineFile = {
    version: 1,
    generatedAt: new Date().toISOString(),
    checks: results
      .filter((result) => result.status === "fail" || result.status === "warn")
      .map((result) => ({ id: result.id, severity: result.severity })),
  };
  await fs.writeFile(file, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

/**
 * Run deterministic conformance checks against a repository. Checks are a
 * registry of generic rules plus archetype-detected packs. Waivers are recorded
 * as decisions, and an optional baseline accepts the current debt without
 * hiding new failures.
 */
export async function runConformance(root: string, opts: RunConformanceOptions = {}): Promise<ConformanceReport> {
  const spec = await loadSpec(root);
  const config = await loadConfig(root);
  const { files, truncated } = await walkRepository(root, {
    maxFiles: config.maxScanFiles,
    onProgress: opts.onProgress,
  });
  const sorted = [...files].sort();
  const facts = await detectRepoFacts(root, sorted, truncated);
  const checks = selectChecks(config, facts);
  const read = (rel: string) => readRepoFile(root, rel);

  let recorded: Decision[] = [];
  if (opts.waivers && opts.waivers.length > 0) {
    if (!spec) throw new Error("No Archwright spec found; run archwright_init before recording waivers.");
    recorded = recordConformanceWaivers(spec, opts.waivers, checks);
    await saveSpec(root, spec);
  }

  const waiverMap = spec ? conformanceWaivers(spec) : new Map<string, string>();

  const results: ConformanceResult[] = [];
  for (const check of checks) {
    let outcome: CheckOutcome;
    try {
      outcome = await check.run({ root, spec, config, facts, files: sorted, read });
    } catch (err) {
      outcome = {
        status: "fail",
        message: `Check failed to run: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    // A warning-level check can report a problem, but it cannot fail the gate.
    let status: ConformanceStatus = outcome.status;
    if (status === "fail" && check.severity !== "error") status = "warn";
    const waiver = waiverMap.get(check.id);
    if (waiver && (status === "fail" || status === "warn")) status = "waived";

    results.push({
      id: check.id,
      title: check.title,
      area: check.area,
      severity: check.severity,
      pack: check.pack,
      status,
      message: status === "waived" ? `${outcome.message} (waived: ${waiver})` : outcome.message,
      ...(outcome.evidence ? { evidence: outcome.evidence } : {}),
    });

    if (opts.onProgress) {
      try {
        opts.onProgress({
          stage: "checks",
          progress: results.length,
          total: checks.length,
          message: `Ran ${results.length}/${checks.length} conformance checks.`,
        });
      } catch {
        // Progress reporting must not affect the result.
      }
    }
  }

  const baselineFile = conformanceBaselinePath(root);
  let baseline: ConformanceBaselineInfo | null = null;
  if (opts.baseline) {
    const debt = results
      .filter((result) => result.status === "fail" || result.status === "warn")
      .map((result) => result.id);
    await writeBaseline(root, results);
    baseline = { file: baselineFile, applied: true, debt };
  } else {
    const existing = await readBaseline(root);
    if (existing) {
      const debt = new Set(existing.checks.map((check) => check.id));
      for (const result of results) {
        if ((result.status === "fail" || result.status === "warn") && debt.has(result.id)) {
          result.status = "baselined";
          result.message = `${result.message} (baselined)`;
        }
      }
      baseline = {
        file: baselineFile,
        applied: true,
        debt: existing.checks.map((check) => check.id),
      };
    }
  }

  const counts: Record<ConformanceStatus, number> = {
    pass: 0,
    fail: 0,
    warn: 0,
    skip: 0,
    waived: 0,
    baselined: 0,
  };
  for (const result of results) counts[result.status]++;

  const ok = !results.some((result) => result.status === "fail" && result.severity === "error");
  const summary =
    `${counts.fail} error(s), ${counts.warn} warning(s), ${counts.waived} waived, ` +
    `${counts.baselined} baselined, ${counts.pass} passed, ${counts.skip} skipped.`;

  return {
    root,
    ok,
    archetypes: facts.archetypes,
    facts,
    checks: results,
    counts,
    waivers: [...waiverMap].map(([id, reason]) => ({ id, reason })),
    recordedWaiverIds: recorded.map((decision) => decision.id),
    baseline,
    summary,
  };
}
