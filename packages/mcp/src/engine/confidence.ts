import { AREA_IDS, AreaId, AreaState, ChecklistItem, ConfidenceReport, OpenItem, Spec } from "../types.js";

export const CONFIDENCE_THRESHOLD = 95;
export const MIN_CONFIDENCE_THRESHOLD = 50;
export const DEFAULT_MIN_ANSWER_LENGTH = 3;

/** Keep custom thresholds inside a sane range so a typo cannot disable the gate. */
export function normalizeThreshold(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return CONFIDENCE_THRESHOLD;
  return Math.min(100, Math.max(MIN_CONFIDENCE_THRESHOLD, Math.round(value)));
}

export function normalizeMinAnswerLength(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_MIN_ANSWER_LENGTH;
  return Math.min(50, Math.max(1, Math.round(value)));
}

/**
 * An item is resolved when it is explicitly N/A, or answered with at least
 * `minAnswerLength` trimmed characters. This stops "idk" from inflating the score.
 */
export function isResolved(item: ChecklistItem, minAnswerLength: number = DEFAULT_MIN_ANSWER_LENGTH): boolean {
  if (item.status === "na") return true;
  if (item.status !== "answered") return false;
  return (item.answer ?? "").trim().length >= minAnswerLength;
}

export function areaConfidence(area: AreaState, minAnswerLength: number = DEFAULT_MIN_ANSWER_LENGTH): number {
  const total = area.checklist.length;
  if (total === 0) return 100;
  const resolved = area.checklist.filter((i) => isResolved(i, minAnswerLength)).length;
  return Math.round((resolved / total) * 100);
}

export function computeConfidence(
  spec: Spec,
  threshold: number = CONFIDENCE_THRESHOLD,
  minAnswerLength: number = DEFAULT_MIN_ANSWER_LENGTH,
): ConfidenceReport {
  const minLength = normalizeMinAnswerLength(minAnswerLength);
  const perArea = {} as Record<AreaId, number>;
  const openItems: OpenItem[] = [];
  let suggested = 0;
  let confirmed = 0;
  let withSource = 0;
  let total = 0;
  for (const area of AREA_IDS) {
    const value = areaConfidence(spec.areas[area], minLength);
    perArea[area] = value;
    spec.areas[area].confidence = value;
    for (const item of spec.areas[area].checklist) {
      total++;
      if (item.source) withSource++;
      if (item.status === "suggested") suggested++;
      const resolved = isResolved(item, minLength);
      if (item.source && resolved) confirmed++;
      if (resolved) continue;
      openItems.push({
        area,
        id: item.id,
        q: item.q,
        reason: item.status === "answered" ? "short" : item.status === "suggested" ? "suggested" : "open",
      });
    }
  }
  const effectiveThreshold = normalizeThreshold(threshold);
  const overall = Math.round(AREA_IDS.reduce((sum, area) => sum + perArea[area], 0) / AREA_IDS.length);
  const underSpecified = AREA_IDS.filter((area) => perArea[area] < effectiveThreshold);
  return {
    perArea,
    overall,
    threshold: effectiveThreshold,
    meetsThreshold: overall >= effectiveThreshold,
    underSpecified,
    openItems,
    evidenceCoverage: {
      suggested,
      confirmed,
      total,
      percent: total > 0 ? Math.round((withSource / total) * 100) : 0,
    },
  };
}
