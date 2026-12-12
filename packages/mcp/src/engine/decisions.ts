import { AreaId, Decision, Spec } from "../types.js";
import { findFeature } from "./feature.js";

export interface DecisionInput {
  id?: string;
  date?: string;
  area?: AreaId;
  what?: string;
  why?: string;
  /** Explicit feature id; takes precedence over the feature reference. */
  featureId?: string;
}

export interface AppendDecisionsResult {
  decisions: Decision[];
  linkedFeature: { id: string; name: string } | null;
}

/**
 * Append decisions and optionally link them to a feature by id or name.
 * Linking also records the decision ids on the feature so the product doc can
 * show which decisions shaped it.
 */
export function appendDecisions(spec: Spec, incoming: DecisionInput[], featureRef?: string): AppendDecisionsResult {
  const feature = featureRef ? findFeature(spec, featureRef) : undefined;
  if (featureRef && !feature) {
    throw new Error(`No feature matching "${featureRef}". Record it with archwright_feature first.`);
  }

  const start = spec.decisions.length + 1;
  const date = new Date().toISOString().slice(0, 10);
  const added: Decision[] = [];

  incoming.forEach((d, i) => {
    const id = d.id ?? `D${start + i}`;
    const featureId = d.featureId ?? feature?.id;
    const decision: Decision = {
      id,
      date: d.date ?? date,
      area: (d.area ?? "architecture") as AreaId,
      what: d.what ?? "",
      why: d.why ?? "",
      ...(featureId ? { featureId } : {}),
    };
    spec.decisions.push(decision);
    added.push(decision);
    if (feature) {
      if (!Array.isArray(feature.decisionIds)) feature.decisionIds = [];
      if (!feature.decisionIds.includes(id)) feature.decisionIds.push(id);
    }
  });

  return {
    decisions: added,
    linkedFeature: feature ? { id: feature.id, name: feature.name } : null,
  };
}

/**
 * Re-append decisions from a previous charter that are not part of the current
 * canonical set. Canonical decisions keep their generated ids; preserved
 * decisions keep their original id when free and are renumbered otherwise.
 */
export function preserveDecisions(spec: Spec, previous: Decision[], canonicalWhats: Set<string>): Decision[] {
  const seenWhats = new Set(spec.decisions.map((decision) => decision.what.trim()));
  const usedIds = new Set(spec.decisions.map((decision) => decision.id));
  const preserved: Decision[] = [];
  let next = spec.decisions.length + 1;

  for (const decision of previous) {
    const what = (decision.what ?? "").trim();
    if (!what || canonicalWhats.has(what) || seenWhats.has(what)) continue;

    let id = decision.id;
    if (!id || usedIds.has(id)) {
      while (usedIds.has(`D${next}`)) next++;
      id = `D${next++}`;
    }
    usedIds.add(id);
    seenWhats.add(what);

    const kept: Decision = { ...decision, id };
    spec.decisions.push(kept);
    preserved.push(kept);
  }

  return preserved;
}
