import {
  AREA_IDS,
  AnswerStatus,
  AreaId,
  ChecklistItem,
  ProjectType,
  QuestionDef,
  ResetOptions,
  Spec,
} from "../types.js";
import { QUESTION_BANK } from "../data/questions.js";
import { localizeQuestion } from "../data/locales.js";

/** Areas that make sense for each project type; irrelevant areas are not seeded. */
export const AREAS_FOR_TYPE: Record<ProjectType, AreaId[]> = {
  "web-app": [...AREA_IDS],
  api: [...AREA_IDS],
  mobile: [...AREA_IDS],
  "data-ml": [...AREA_IDS],
  library: ["product", "architecture", "security", "governance", "ops"],
  other: [...AREA_IDS],
};

export function areasForType(type: ProjectType): AreaId[] {
  return AREAS_FOR_TYPE[type] ?? AREA_IDS;
}

export function questionsForType(type: ProjectType): QuestionDef[] {
  return QUESTION_BANK.filter((q) => !q.projectTypes || q.projectTypes.includes(type));
}

function hasProjectContext(spec: Spec): boolean {
  const p = spec.project;
  const stack = [...spec.stack.frontend, ...spec.stack.backend, ...spec.stack.database, ...spec.stack.infra];
  const answered = AREA_IDS.some((area) => spec.areas[area].checklist.some((i) => (i.answer ?? "").trim().length > 0));
  return Boolean(
    p.name.trim() ||
    p.description.trim() ||
    p.scale.trim() ||
    p.users.some((u) => u.trim()) ||
    p.nonGoals.some((n) => n.trim()) ||
    stack.some((s) => s.trim()) ||
    answered,
  );
}

/** Everything the user has told us, used to decide whether a question is relevant. */
function signalText(spec: Spec): string {
  const p = spec.project;
  const parts = [
    p.name,
    p.description,
    p.scale,
    ...p.users,
    ...p.nonGoals,
    ...spec.compliance,
    ...spec.stack.frontend,
    ...spec.stack.backend,
    ...spec.stack.database,
    ...spec.stack.infra,
  ];
  for (const area of AREA_IDS) {
    for (const item of spec.areas[area].checklist) {
      if ((item.answer ?? "").trim()) parts.push(item.answer as string);
    }
  }
  return parts.join(" ").toLowerCase();
}

/**
 * Questions with `relevantWhen` are optional: they are seeded only once the
 * project context mentions one of their triggers. Without any context yet we
 * defer them rather than guessing.
 */
export function isQuestionRelevant(def: QuestionDef, spec: Spec): boolean {
  if (!def.relevantWhen || def.relevantWhen.length === 0) return true;
  if (!hasProjectContext(spec)) return false;
  const text = signalText(spec);
  const tokens = new Set(text.split(/[^a-z0-9]+/).filter(Boolean));
  return def.relevantWhen.some((trigger) => {
    const t = trigger.toLowerCase();
    return tokens.has(t) || (t.length >= 4 && text.includes(t));
  });
}

export function seedChecklist(spec: Spec, locale?: string): void {
  const bank = questionsForType(spec.project.type);
  const areas = new Set(areasForType(spec.project.type));
  const byId = new Map(bank.map((def) => [def.id, def]));
  for (const area of AREA_IDS) {
    if (!areas.has(area)) {
      // Drop questions that no longer apply, but keep anything already answered.
      spec.areas[area].checklist = spec.areas[area].checklist.filter((i) => i.status !== "open");
      continue;
    }
    for (const item of spec.areas[area].checklist) {
      const def = byId.get(item.id);
      if (def) item.q = localizeQuestion(def.id, def.question, locale);
    }
    const existing = new Set(spec.areas[area].checklist.map((i) => i.id));
    for (const def of bank) {
      if (def.area !== area || existing.has(def.id)) continue;
      if (!isQuestionRelevant(def, spec)) continue;
      spec.areas[area].checklist.push({
        id: def.id,
        q: localizeQuestion(def.id, def.question, locale),
        status: "open",
      });
    }
  }
}

export interface QuestionBatch {
  area: AreaId;
  confidence: number;
  items: { id: string; q: string }[];
}

export function selectQuestions(spec: Spec, opts: { area?: AreaId; limit?: number } = {}): QuestionBatch[] {
  const limit = opts.limit ?? 8;
  const areas = opts.area
    ? [opts.area]
    : [...AREA_IDS].sort((a, b) => spec.areas[a].confidence - spec.areas[b].confidence);

  const batches: QuestionBatch[] = [];
  let remaining = limit;
  for (const area of areas) {
    if (remaining <= 0) break;
    const open = spec.areas[area].checklist.filter((i) => i.status === "open");
    if (open.length === 0) continue;
    const items = open.slice(0, remaining).map((i) => ({ id: i.id, q: i.q }));
    remaining -= items.length;
    batches.push({ area, confidence: spec.areas[area].confidence, items });
  }
  return batches;
}

export function applyAnswers(
  spec: Spec,
  answers: { id: string; answer?: string; status?: AnswerStatus }[],
): { updated: number; unknown: string[] } {
  const index = new Map<string, ChecklistItem>();
  for (const area of AREA_IDS) {
    for (const item of spec.areas[area].checklist) index.set(item.id, item);
  }
  let updated = 0;
  const unknown: string[] = [];
  for (const a of answers) {
    const item = index.get(a.id);
    if (!item) {
      unknown.push(a.id);
      continue;
    }
    if (a.answer !== undefined) item.answer = a.answer;
    if (a.status !== undefined) {
      item.status = a.status;
    } else if (item.status === "open") {
      // Providing an answer without an explicit status resolves the item.
      item.status = "answered";
    }
    // Reopening an item should not leave a stale answer behind.
    if (item.status === "open" && a.answer === undefined) item.answer = "";
    updated++;
  }
  return { updated, unknown };
}

/** Reopen checklist items so they count against confidence again. */
export function resetAnswers(spec: Spec, opts: ResetOptions = {}): { reset: number } {
  const ids = new Set(opts.ids ?? []);
  const scoped = opts.all || ids.size > 0 || Boolean(opts.area);
  if (!scoped) return { reset: 0 };

  let reset = 0;
  for (const area of AREA_IDS) {
    if (opts.area && opts.area !== area) continue;
    for (const item of spec.areas[area].checklist) {
      if (!opts.all && ids.size > 0 && !ids.has(item.id)) continue;
      item.status = "open";
      item.answer = "";
      reset++;
    }
  }
  return { reset };
}
