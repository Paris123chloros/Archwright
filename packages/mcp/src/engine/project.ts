import { AREA_IDS, AreaId, Invariant, ProjectInfo, ProjectType, Spec, Stack, Team } from "../types.js";
import { PRESETS, presetNames } from "../data/presets.js";

const PROJECT_TYPES: ProjectType[] = ["web-app", "api", "mobile", "library", "data-ml", "other"];
const STACK_KEYS = ["frontend", "backend", "database", "infra"] as const;
const PROJECT_LIST_KEYS = ["users", "nonGoals"] as const;

export interface StringListPatch {
  users?: string[];
  nonGoals?: string[];
}

export interface InvariantInput {
  id?: string;
  text: string;
  owner: AreaId;
}

export interface ProjectPatch {
  /** Named starting preset (saas, api, cli, mobile, library, data-ml). */
  preset?: string;
  project?: Partial<ProjectInfo>;
  stack?: Partial<Stack>;
  compliance?: string[];
  team?: Partial<Team>;
  invariants?: InvariantInput[];
  /** Add items to the existing lists instead of replacing them. */
  append?: {
    project?: StringListPatch;
    stack?: Partial<Stack>;
    compliance?: string[];
    invariants?: InvariantInput[];
  };
  /** Remove items (case-insensitive for strings, by id for invariants). */
  remove?: {
    project?: StringListPatch;
    stack?: Partial<Stack>;
    compliance?: string[];
    invariantIds?: string[];
  };
}

export interface UpdateProjectResult {
  changed: string[];
  warnings: string[];
}

function fail(message: string): never {
  throw new Error(message);
}

function stringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) fail(`${field} must be an array of strings.`);
  return value
    .map((item, i) => {
      if (typeof item !== "string") fail(`${field}[${i}] must be a string.`);
      return item.trim();
    })
    .filter(Boolean);
}

function stringValue(value: unknown, field: string): string {
  if (typeof value !== "string") fail(`${field} must be a string.`);
  return value.trim();
}

function addUnique(base: string[], add: string[]): string[] {
  const seen = new Set(base.map((x) => x.toLowerCase()));
  const result = [...base];
  for (const item of add) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      result.push(item);
      seen.add(key);
    }
  }
  return result;
}

function removeItems(base: string[], remove: string[]): string[] {
  const drop = new Set(remove.map((x) => x.toLowerCase()));
  return base.filter((item) => !drop.has(item.toLowerCase()));
}

function normalizeInvariants(list: InvariantInput[], reserved: Set<string> = new Set()): Invariant[] {
  const explicitIds = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    const inv = list[i];
    if (!inv || typeof inv !== "object") fail(`invariants[${i}] must be an object.`);
    if (typeof inv.id === "string" && inv.id.trim()) {
      const id = inv.id.trim();
      if (explicitIds.has(id)) fail(`Duplicate invariant id "${id}".`);
      explicitIds.add(id);
    }
  }

  const used = new Set(explicitIds);
  let n = 1;
  return list.map((inv, i) => {
    const owner = inv.owner;
    if (typeof owner !== "string" || !(AREA_IDS as string[]).includes(owner)) {
      fail(`invariants[${i}].owner must be one of: ${AREA_IDS.join(", ")}.`);
    }
    const text = stringValue(inv.text, `invariants[${i}].text`);
    if (!text) fail(`invariants[${i}].text must not be empty.`);
    let id = typeof inv.id === "string" && inv.id.trim() ? inv.id.trim() : "";
    if (!id) {
      while (used.has(`INV-${n}`) || reserved.has(`INV-${n}`)) n++;
      id = `INV-${n}`;
      used.add(id);
      n++;
    }
    return { id, text, owner: owner as AreaId };
  });
}

function applyStack(
  spec: Spec,
  patch: Partial<Stack> | undefined,
  mode: "replace" | "append" | "remove",
  changed: string[],
): void {
  if (!patch) return;
  for (const key of STACK_KEYS) {
    const raw = (patch as Record<string, unknown>)[key];
    if (raw === undefined) continue;
    const values = stringArray(raw, `stack.${key}`);
    spec.stack[key] =
      mode === "replace"
        ? values
        : mode === "append"
          ? addUnique(spec.stack[key], values)
          : removeItems(spec.stack[key], values);
    changed.push(`stack.${key}`);
  }
}

/**
 * Apply a validated project update. Replacement fields overwrite; `append` and
 * `remove` operate on the existing lists so callers can add one persona without
 * re-sending the whole list.
 */
export function updateProject(spec: Spec, patch: ProjectPatch): UpdateProjectResult {
  const changed: string[] = [];
  const warnings: string[] = [];

  if (patch.preset !== undefined) {
    const preset = PRESETS[patch.preset.trim().toLowerCase()];
    if (!preset) {
      fail(`Unknown preset "${patch.preset}". Known presets: ${presetNames().join(", ")}.`);
    }
    if (spec.project.type === "other") {
      spec.project.type = preset.type;
      changed.push("project.type");
    }
    for (const key of STACK_KEYS) {
      const values = preset.stack[key];
      if (spec.stack[key].length === 0 && values && values.length > 0) {
        spec.stack[key] = [...values];
        changed.push(`stack.${key}`);
      }
    }
    if (preset.compliance && preset.compliance.length > 0) {
      spec.compliance = addUnique(spec.compliance, preset.compliance);
      changed.push("compliance");
    }
    if (preset.reviewModel && !spec.team.reviewModel.trim()) {
      spec.team.reviewModel = preset.reviewModel;
      changed.push("team.reviewModel");
    }
  }

  if (patch.project) {
    const p = patch.project;
    if (p.name !== undefined) {
      spec.project.name = stringValue(p.name, "project.name");
      changed.push("project.name");
    }
    if (p.description !== undefined) {
      spec.project.description = stringValue(p.description, "project.description");
      changed.push("project.description");
    }
    if (p.scale !== undefined) {
      spec.project.scale = stringValue(p.scale, "project.scale");
      changed.push("project.scale");
    }
    if (p.type !== undefined) {
      if (!PROJECT_TYPES.includes(p.type)) {
        fail(`project.type must be one of: ${PROJECT_TYPES.join(", ")}.`);
      }
      spec.project.type = p.type;
      changed.push("project.type");
    }
    if (p.users !== undefined) {
      spec.project.users = stringArray(p.users, "project.users");
      changed.push("project.users");
    }
    if (p.nonGoals !== undefined) {
      spec.project.nonGoals = stringArray(p.nonGoals, "project.nonGoals");
      changed.push("project.nonGoals");
    }
  }

  if (patch.append?.project) {
    for (const key of PROJECT_LIST_KEYS) {
      const raw = patch.append.project[key];
      if (raw === undefined) continue;
      spec.project[key] = addUnique(spec.project[key], stringArray(raw, `append.project.${key}`));
      changed.push(`project.${key}`);
    }
  }

  if (patch.remove?.project) {
    for (const key of PROJECT_LIST_KEYS) {
      const raw = patch.remove.project[key];
      if (raw === undefined) continue;
      spec.project[key] = removeItems(spec.project[key], stringArray(raw, `remove.project.${key}`));
      changed.push(`project.${key}`);
    }
  }

  if (patch.stack) applyStack(spec, patch.stack, "replace", changed);
  if (patch.append?.stack) applyStack(spec, patch.append.stack, "append", changed);
  if (patch.remove?.stack) applyStack(spec, patch.remove.stack, "remove", changed);

  if (patch.compliance !== undefined) {
    spec.compliance = stringArray(patch.compliance, "compliance");
    changed.push("compliance");
  }
  if (patch.append?.compliance !== undefined) {
    spec.compliance = addUnique(spec.compliance, stringArray(patch.append.compliance, "append.compliance"));
    changed.push("compliance");
  }
  if (patch.remove?.compliance !== undefined) {
    spec.compliance = removeItems(spec.compliance, stringArray(patch.remove.compliance, "remove.compliance"));
    changed.push("compliance");
  }

  if (patch.team) {
    if (patch.team.size !== undefined) {
      if (
        patch.team.size !== null &&
        (typeof patch.team.size !== "number" || !Number.isFinite(patch.team.size) || patch.team.size < 0)
      ) {
        fail("team.size must be a non-negative number or null.");
      }
      spec.team.size = patch.team.size;
      changed.push("team.size");
    }
    if (patch.team.reviewModel !== undefined) {
      spec.team.reviewModel = stringValue(patch.team.reviewModel, "team.reviewModel");
      changed.push("team.reviewModel");
    }
  }

  if (patch.invariants !== undefined) {
    if (!Array.isArray(patch.invariants)) fail("invariants must be an array.");
    spec.invariants = normalizeInvariants(patch.invariants);
    changed.push("invariants");
  }
  if (patch.append?.invariants !== undefined) {
    if (!Array.isArray(patch.append.invariants)) fail("append.invariants must be an array.");
    const existing = new Set(spec.invariants.map((i) => i.id));
    const additions = normalizeInvariants(patch.append.invariants, existing);
    const ids = new Set(existing);
    for (const inv of additions) {
      if (ids.has(inv.id)) {
        spec.invariants = spec.invariants.map((entry) => (entry.id === inv.id ? inv : entry));
        warnings.push(`Replaced invariant "${inv.id}" via append.`);
      } else {
        spec.invariants.push(inv);
        ids.add(inv.id);
      }
    }
    changed.push("invariants");
  }
  if (patch.remove?.invariantIds !== undefined) {
    const drop = new Set(stringArray(patch.remove.invariantIds, "remove.invariantIds"));
    spec.invariants = spec.invariants.filter((i) => !drop.has(i.id));
    changed.push("invariants");
  }

  return { changed: [...new Set(changed)], warnings };
}
