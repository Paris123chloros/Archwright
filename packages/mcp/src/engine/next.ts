import { promises as fs } from "node:fs";
import path from "node:path";
import { AreaId, ConfidenceReport, OpenItem, Spec } from "../types.js";
import { computeConfidence } from "./confidence.js";
import { evidencePath, loadConfig, loadSpec } from "./spec.js";
import { detectDrift } from "./drift.js";

export type NextStage = "init" | "scan" | "confirm" | "questions" | "propose" | "sync" | "conformance" | "validate";

export interface SuggestedItem {
  area: AreaId;
  id: string;
  q: string;
  source?: string;
}

export interface NextStep {
  stage: NextStage;
  /** The tool the agent should call next. */
  tool: string;
  arguments: Record<string, unknown>;
  message: string;
  confidence?: ConfidenceReport;
  openQuestions?: number;
  blocking?: OpenItem[];
  /** Suggested answers awaiting confirmation, when stage is `confirm`. */
  suggested?: SuggestedItem[];
}

function suggestedItems(spec: Spec): SuggestedItem[] {
  const items: SuggestedItem[] = [];
  for (const area of Object.keys(spec.areas) as AreaId[]) {
    for (const item of spec.areas[area].checklist) {
      if (item.status === "suggested") {
        items.push({ area, id: item.id, q: item.q, ...(item.source ? { source: item.source } : {}) });
      }
    }
  }
  return items;
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function hasRepoSignals(root: string): Promise<boolean> {
  for (const marker of ["package.json", ".git", "pyproject.toml", "go.mod", "Cargo.toml"]) {
    if (await pathExists(path.join(root, marker))) return true;
  }
  return false;
}

function questionsStep(confidence: ConfidenceReport): NextStep {
  return {
    stage: "questions",
    tool: "archwright_questions",
    arguments: { limit: 8 },
    message:
      `Confidence ${confidence.overall}% is below ${confidence.threshold}%. ` +
      `${confidence.openItems.length} question(s) are still open. Ask them in plain language, then record the answers.`,
    confidence,
    openQuestions: confidence.openItems.length,
    blocking: confidence.openItems.slice(0, 10),
  };
}

/**
 * A deterministic "what should happen next" pointer so the agent does not have
 * to re-derive the playbook on every turn.
 */
export async function nextStep(root: string): Promise<NextStep> {
  const spec = await loadSpec(root);
  if (!spec) {
    return {
      stage: "init",
      tool: "archwright_init",
      arguments: { mode: "new" },
      message:
        "No Archwright charter found. Initialize one with mode='new' (greenfield) or 'adopt' (existing project) and follow the returned playbook.",
    };
  }

  const config = await loadConfig(root);
  const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);

  const suggestions = suggestedItems(spec);
  if (suggestions.length > 0) {
    return {
      stage: "confirm",
      tool: "archwright_confirm",
      arguments: { answers: [] },
      message: `${suggestions.length} suggested answer(s) from evidence await confirmation. Review them, then call archwright_confirm with accept/edit/reject decisions.`,
      confidence,
      openQuestions: suggestions.length,
      suggested: suggestions,
    };
  }

  if (!spec.generatedAt && !(await pathExists(evidencePath(root))) && (await hasRepoSignals(root))) {
    return {
      stage: "scan",
      tool: "archwright_scan",
      arguments: {},
      message:
        "Repository signals found but no evidence gathered yet. Call archwright_scan to prefill answers, then confirm them.",
      confidence,
      openQuestions: confidence.openItems.length,
    };
  }

  if (!confidence.meetsThreshold) return questionsStep(confidence);

  if (!spec.generatedAt) {
    return {
      stage: "propose",
      tool: "archwright_propose",
      arguments: {},
      message:
        `Confidence ${confidence.overall}% meets the ${confidence.threshold}% threshold. ` +
        "Assemble the proposal, review it with the user, then call archwright_generate.",
      confidence,
      openQuestions: confidence.openItems.length,
    };
  }

  const drift = await detectDrift(spec, root);
  // Drift detection can seed newly-relevant questions; re-check before advising.
  const latest = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
  if (!latest.meetsThreshold) return questionsStep(latest);

  if (drift.missing.length > 0 || drift.stale.length > 0) {
    return {
      stage: "sync",
      tool: "archwright_sync",
      arguments: { apply: true },
      message: `${drift.summary} Call archwright_sync with apply=true to regenerate and reconcile (existing docs are backed up).`,
      confidence: latest,
      openQuestions: latest.openItems.length,
    };
  }

  if (drift.code.evidenceStale.length > 0) {
    return {
      stage: "scan",
      tool: "archwright_scan",
      arguments: {},
      message: `${drift.code.summary} Call archwright_scan to refresh evidence, then confirm the new suggestions.`,
      confidence: latest,
      openQuestions: latest.openItems.length,
    };
  }

  if (drift.code.factChanges.length > 0) {
    return {
      stage: "conformance",
      tool: "archwright_conformance",
      arguments: {},
      message: `${drift.code.summary} Run archwright_conformance, then update the affected charter answers.`,
      confidence: latest,
      openQuestions: latest.openItems.length,
    };
  }

  return {
    stage: "validate",
    tool: "archwright_validate",
    arguments: {},
    message:
      "The charter is in sync. Validate graph integrity and fix any reported errors. " +
      "Use archwright_feature when the user adds or changes a feature.",
    confidence: latest,
    openQuestions: latest.openItems.length,
  };
}
