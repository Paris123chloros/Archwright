import { AREA_IDS, AreaId, Decision, Feature, FeatureAnswer, FeatureStatus, Graph, Invariant, Spec } from "../types.js";
import { expandDependencies, matchAreas } from "./context.js";
import { GovernanceItem, SecurityControlItem, governanceFor, securityControlsFor } from "./propose.js";

export interface FeatureInput {
  description: string;
  name?: string;
  areas?: AreaId[];
  status?: FeatureStatus;
  answers?: FeatureAnswer[];
}

export interface FeatureQuestion {
  area: AreaId;
  question: string;
}

export interface FeatureAnalysis {
  feature: { name: string; description: string; areas: AreaId[] };
  reason: Record<string, string>;
  docUpdates: { area: AreaId; path: string; why: string }[];
  guardrails: {
    invariants: Invariant[];
    securityControls: SecurityControlItem[];
    governance: GovernanceItem[];
  };
  relatedDecisions: Decision[];
  questions: FeatureQuestion[];
  nextSteps: string[];
}

export interface RecordedFeature {
  feature: Feature;
  created: boolean;
}

/**
 * Prompts to resolve before building a feature. These are bounded to the areas
 * the feature actually touches, so intake stays focused instead of re-asking
 * the whole project charter.
 */
export const FEATURE_QUESTIONS: FeatureQuestion[] = [
  { area: "product", question: "Which user problem does this feature solve, and how will you know it worked?" },
  {
    area: "product",
    question: "Which existing users or flows does it change, and does it touch any recorded non-goal?",
  },

  { area: "data", question: "What new entities, fields, or relationships does it add?" },
  { area: "data", question: "Does it collect new personal or sensitive data, and what is its retention?" },

  { area: "architecture", question: "What new endpoints, components, or integrations does it introduce?" },
  {
    area: "architecture",
    question: "Does it fit the current module boundaries, or does it need an architectural change?",
  },

  { area: "security", question: "Does it add a new authentication/authorization surface or new inputs to validate?" },
  { area: "security", question: "Which existing security controls does it touch, and are new controls required?" },

  { area: "governance", question: "Does this need a design review, a feature flag, or a staged rollout?" },
  { area: "governance", question: "What tests and docs must accompany it before merge?" },

  { area: "ops", question: "Does it need new environment config, infrastructure, or monitoring?" },
  { area: "ops", question: "What is the rollback plan if it misbehaves in production?" },
];

export function routeFeature(
  graph: Graph,
  description: string,
  explicit: AreaId[] = [],
): { areas: AreaId[]; reason: Record<string, string> } {
  const reason: Record<string, string> = {};
  const matched = new Set<AreaId>();

  for (const [area, why] of matchAreas(graph, description)) {
    matched.add(area);
    reason[area] = why;
  }

  // A feature is a product capability realized through the architecture, so
  // both anchor nodes are always in scope.
  for (const base of ["product", "architecture"] as AreaId[]) {
    if (!matched.has(base)) {
      matched.add(base);
      reason[base] = "default feature scope";
    }
  }

  for (const area of explicit) {
    if (!AREA_IDS.includes(area) || matched.has(area)) continue;
    matched.add(area);
    reason[area] = "explicitly requested";
  }

  expandDependencies(graph, matched, reason);

  return { areas: AREA_IDS.filter((area) => matched.has(area)), reason };
}

export function analyzeFeature(spec: Spec, graph: Graph, input: FeatureInput): FeatureAnalysis {
  const description = input.description.trim();
  const name = deriveFeatureName(input.name, description);
  const { areas, reason } = routeFeature(graph, description, input.areas);

  const invariants = spec.invariants.filter((i) => areas.includes(i.owner));
  const securityControls = areas.includes("security") ? securityControlsFor(spec) : [];
  // Process rules (review, CI, tests, docs, decisions) apply to every change.
  const governance = governanceFor(spec);

  const docUpdates = areas.map((area) => ({
    area,
    path: graph.nodes[area].path,
    why: reason[area] ?? "affected by the feature",
  }));

  const relatedDecisions = spec.decisions.filter((d) => areas.includes(d.area));
  const questions = FEATURE_QUESTIONS.filter((q) => areas.includes(q.area));

  const paths = docUpdates.map((d) => d.path).join(", ");
  const nextSteps = [
    `Answer the ${questions.length} feature question(s) above; ask the user instead of assuming.`,
    `Update only the affected nodes: ${paths}.`,
    "Record the durable decision (what and why) with archwright_apply_decisions once the user agrees.",
    "If you regenerate the charter, run archwright_validate and fix any reported errors.",
  ];

  return {
    feature: { name, description, areas },
    reason,
    docUpdates,
    guardrails: { invariants, securityControls, governance },
    relatedDecisions,
    questions,
    nextSteps,
  };
}

/**
 * Persist a feature on the spec. Re-recording a feature with the same name
 * updates it in place so repeated intake does not create duplicates.
 */
export function recordFeature(spec: Spec, input: FeatureInput, areas: AreaId[]): RecordedFeature {
  const description = input.description.trim();
  const name = deriveFeatureName(input.name, description);
  if (!Array.isArray(spec.features)) spec.features = [];

  const existing = spec.features.find((f) => f.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    existing.description = description;
    existing.areas = areas;
    if (input.status) existing.status = input.status;
    if (input.answers) existing.answers = mergeAnswers(existing.answers ?? [], input.answers);
    return { feature: existing, created: false };
  }

  const feature: Feature = {
    id: `F${spec.features.length + 1}`,
    date: new Date().toISOString().slice(0, 10),
    name,
    description,
    areas,
    status: input.status ?? "proposed",
    answers: mergeAnswers([], input.answers ?? []),
    decisionIds: [],
  };
  spec.features.push(feature);
  return { feature, created: true };
}

/** Find a feature by id (F1) or case-insensitive name. */
export function findFeature(spec: Spec, ref: string): Feature | undefined {
  const needle = ref.trim().toLowerCase();
  return (spec.features ?? []).find((f) => f.id.toLowerCase() === needle || f.name.toLowerCase() === needle);
}

function mergeAnswers(existing: FeatureAnswer[], incoming: FeatureAnswer[]): FeatureAnswer[] {
  const result = [...existing];
  const now = new Date().toISOString().slice(0, 10);
  for (const answer of incoming) {
    const question = (answer.question ?? "").trim();
    const text = (answer.answer ?? "").trim();
    if (!question || !text) continue;
    const idx = result.findIndex((a) => a.question.toLowerCase() === question.toLowerCase());
    const entry: FeatureAnswer = { question, answer: text, date: answer.date ?? now };
    if (idx >= 0) result[idx] = entry;
    else result.push(entry);
  }
  return result;
}

/** Attach answers to an existing feature, replacing answers to the same question. */
export function recordFeatureAnswers(
  spec: Spec,
  ref: string,
  answers: FeatureAnswer[],
): { feature: Feature; added: number } {
  const feature = findFeature(spec, ref);
  if (!feature) throw new Error(`No feature matching "${ref}". Record it with archwright_feature first.`);
  const before = feature.answers.length;
  feature.answers = mergeAnswers(feature.answers, answers);
  return { feature, added: feature.answers.length - before };
}

export function setFeatureStatus(spec: Spec, ref: string, status: FeatureStatus): Feature {
  const feature = findFeature(spec, ref);
  if (!feature) throw new Error(`No feature matching "${ref}". Record it with archwright_feature first.`);
  feature.status = status;
  return feature;
}

function deriveFeatureName(name: string | undefined, description: string): string {
  const explicit = (name ?? "").trim();
  if (explicit) return explicit;

  const first = description.split(/[.!?\n]/)[0].trim();
  const base = first.length > 0 ? first : description.trim();
  if (base.length === 0) return "Untitled feature";
  return base.length > 60 ? `${base.slice(0, 57).trimEnd()}...` : base;
}
