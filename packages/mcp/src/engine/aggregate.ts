import { promises as fs } from "node:fs";
import { AreaId } from "../types.js";
import { computeConfidence } from "./confidence.js";
import { discoverCharters } from "./charters.js";
import { conformanceBaselinePath, evidencePath, loadConfig, loadSpec } from "./spec.js";
import { loadAllMemory } from "./memory.js";

export interface CharterSummary {
  /** Path relative to the search root ("." for the root itself). */
  path: string;
  absolute: string;
  name: string;
  type: string;
  confidence: number;
  threshold: number;
  meetsThreshold: boolean;
  underSpecified: AreaId[];
  openQuestions: number;
  decisions: number;
  features: number;
  memory: number;
  qualifications: number;
  generatedAt: string | null;
  hasEvidence: boolean;
  hasBaseline: boolean;
}

export interface AggregateTotals {
  charters: number;
  confidence: number;
  openQuestions: number;
  decisions: number;
  features: number;
  memory: number;
  qualifications: number;
}

export interface AggregateReport {
  root: string;
  charters: CharterSummary[];
  totals: AggregateTotals;
  /** Charters below their threshold, with the areas blocking them. */
  underSpecified: { path: string; areas: AreaId[] }[];
  notes: string[];
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * Summarize every charter at or under `root`. Aggregate confidence is the
 * unweighted mean of each charter's overall confidence; totals are plain sums.
 * Deterministic: no tools, network, or model calls.
 */
export async function aggregateCharters(root: string, maxDepth = 4): Promise<AggregateReport> {
  const found = await discoverCharters(root, maxDepth);
  const charters: CharterSummary[] = [];

  for (const charter of found) {
    const spec = await loadSpec(charter.absolute);
    if (!spec) continue;
    const config = await loadConfig(charter.absolute);
    const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
    const memory = await loadAllMemory(charter.absolute, spec, config);
    const qualifications = memory.filter((entry) => entry.kind === "qualification").length;

    charters.push({
      path: charter.path,
      absolute: charter.absolute,
      name: charter.name,
      type: spec.project.type,
      confidence: confidence.overall,
      threshold: confidence.threshold,
      meetsThreshold: confidence.meetsThreshold,
      underSpecified: confidence.underSpecified,
      openQuestions: confidence.openItems.length,
      decisions: spec.decisions.length,
      features: (spec.features ?? []).length,
      memory: memory.length,
      qualifications,
      generatedAt: spec.generatedAt,
      hasEvidence: await exists(evidencePath(charter.absolute)),
      hasBaseline: await exists(conformanceBaselinePath(charter.absolute)),
    });
  }

  const totals = charters.reduce<AggregateTotals>(
    (acc, charter) => {
      acc.openQuestions += charter.openQuestions;
      acc.decisions += charter.decisions;
      acc.features += charter.features;
      acc.memory += charter.memory;
      acc.qualifications += charter.qualifications;
      return acc;
    },
    {
      charters: charters.length,
      confidence:
        charters.length === 0 ? 0 : Math.round(charters.reduce((sum, c) => sum + c.confidence, 0) / charters.length),
      openQuestions: 0,
      decisions: 0,
      features: 0,
      memory: 0,
      qualifications: 0,
    },
  );

  const underSpecified = charters
    .filter((charter) => !charter.meetsThreshold)
    .map((charter) => ({ path: charter.path, areas: charter.underSpecified }));

  const notes: string[] = [];
  if (charters.length === 0) notes.push("No Archwright charters found under this root.");
  if (charters.length > 1) notes.push(`${charters.length} charters aggregated (monorepo mode).`);
  if (underSpecified.length > 0)
    notes.push(`${underSpecified.length} charter(s) are below their confidence threshold.`);

  return { root, charters, totals, underSpecified, notes };
}
