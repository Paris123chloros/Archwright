import { ConfidenceReport, OpenItem } from "../types.js";
import { computeConfidence } from "./confidence.js";
import { loadConfig, loadSpec } from "./spec.js";
import { detectDrift } from "./drift.js";

export type NextStage = "init" | "questions" | "propose" | "sync" | "validate";

export interface NextStep {
  stage: NextStage;
  /** The tool the agent should call next. */
  tool: string;
  arguments: Record<string, unknown>;
  message: string;
  confidence?: ConfidenceReport;
  openQuestions?: number;
  blocking?: OpenItem[];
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
