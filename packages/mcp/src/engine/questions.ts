import { AREA_IDS, AreaId, ChecklistItem, ProjectType, QuestionDef, Spec } from "../types.js";
import { QUESTION_BANK } from "../data/questions.js";

export function questionsForType(type: ProjectType): QuestionDef[] {
  return QUESTION_BANK.filter((q) => !q.projectTypes || q.projectTypes.includes(type));
}

export function seedChecklist(spec: Spec): void {
  const bank = questionsForType(spec.project.type);
  for (const area of AREA_IDS) {
    const existing = new Set(spec.areas[area].checklist.map((i) => i.id));
    for (const def of bank) {
      if (def.area !== area || existing.has(def.id)) continue;
      spec.areas[area].checklist.push({ id: def.id, q: def.question, status: "open" });
    }
  }
}

export interface QuestionBatch {
  area: AreaId;
  confidence: number;
  items: { id: string; q: string }[];
}

export function selectQuestions(
  spec: Spec,
  opts: { area?: AreaId; limit?: number } = {},
): QuestionBatch[] {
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
  answers: { id: string; answer?: string; status?: "answered" | "na" }[],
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
    item.answer = a.answer ?? item.answer;
    item.status = a.status ?? "answered";
    updated++;
  }
  return { updated, unknown };
}
