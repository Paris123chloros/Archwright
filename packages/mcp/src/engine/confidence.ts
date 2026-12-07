import { AREA_IDS, AreaId, AreaState, ConfidenceReport, Spec } from "../types.js";

export const CONFIDENCE_THRESHOLD = 95;

export function areaConfidence(area: AreaState): number {
  const total = area.checklist.length;
  if (total === 0) return 100;
  const resolved = area.checklist.filter((i) => i.status !== "open").length;
  return Math.round((resolved / total) * 100);
}

export function computeConfidence(spec: Spec): ConfidenceReport {
  const perArea = {} as Record<AreaId, number>;
  for (const area of AREA_IDS) {
    const value = areaConfidence(spec.areas[area]);
    perArea[area] = value;
    spec.areas[area].confidence = value;
  }
  const overall = Math.round(
    AREA_IDS.reduce((sum, area) => sum + perArea[area], 0) / AREA_IDS.length,
  );
  const underSpecified = AREA_IDS.filter((area) => perArea[area] < CONFIDENCE_THRESHOLD);
  return {
    perArea,
    overall,
    threshold: CONFIDENCE_THRESHOLD,
    meetsThreshold: overall >= CONFIDENCE_THRESHOLD,
    underSpecified,
  };
}
