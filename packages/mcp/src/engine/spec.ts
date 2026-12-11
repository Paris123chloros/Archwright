import { promises as fs } from "node:fs";
import path from "node:path";
import { AREA_IDS, ArchwrightConfig, AreaId, AreaState, Spec } from "../types.js";
import { normalizeConfig } from "./paths.js";
import { seedChecklist } from "./questions.js";

/** Bump when the spec shape changes; `migrateSpec` upgrades older files on load. */
export const SPEC_VERSION = 2;

export function archwrightDir(root: string): string {
  return path.join(root, ".archwright");
}

export function specPath(root: string): string {
  return path.join(archwrightDir(root), "spec.json");
}

export function graphPath(root: string): string {
  return path.join(archwrightDir(root), "graph.json");
}

export function configPath(root: string): string {
  return path.join(archwrightDir(root), "config.json");
}

export function evidencePath(root: string): string {
  return path.join(archwrightDir(root), "evidence.json");
}

/** Local-only memory file (used when config `memoryLocation` is `local`). */
export function localMemoryPath(root: string): string {
  return path.join(archwrightDir(root), "memory.local.json");
}

/** Accepted conformance debt, so new failures stand out. */
export function conformanceBaselinePath(root: string): string {
  return path.join(archwrightDir(root), "conformance-baseline.json");
}

export function emptySpec(): Spec {
  const areas = {} as Record<AreaId, AreaState>;
  for (const area of AREA_IDS) areas[area] = { confidence: 0, checklist: [] };

  const spec: Spec = {
    version: SPEC_VERSION,
    project: { name: "", type: "other", description: "", users: [], scale: "", nonGoals: [] },
    stack: { frontend: [], backend: [], database: [], infra: [] },
    compliance: ["OWASP-Top10"],
    team: { size: null, reviewModel: "" },
    invariants: [],
    areas,
    decisions: [],
    features: [],
    memory: [],
    generatedAt: null,
    generatedHash: null,
  };

  seedChecklist(spec);
  return spec;
}

/**
 * Upgrade a loaded spec to the current shape. Fields added after the first release
 * are filled in; future migrations (for example a v2 memory store) hook in here.
 */
export function migrateSpec(spec: Spec): Spec {
  // v1 -> v2: add the memory store. Older charters load unchanged and save as v2.
  spec.version = SPEC_VERSION;
  if (!Array.isArray(spec.features)) spec.features = [];
  if (!Array.isArray(spec.decisions)) spec.decisions = [];
  if (!Array.isArray(spec.memory)) spec.memory = [];
  if (spec.generatedHash === undefined) spec.generatedHash = null;
  for (const feature of spec.features) {
    if (!Array.isArray(feature.answers)) feature.answers = [];
    if (!Array.isArray(feature.decisionIds)) feature.decisionIds = [];
  }
  for (const entry of spec.memory) {
    if (!Array.isArray(entry.tags)) entry.tags = [];
  }
  return spec;
}

export async function loadSpec(root: string): Promise<Spec | null> {
  try {
    const raw = await fs.readFile(specPath(root), "utf8");
    return migrateSpec(JSON.parse(raw) as Spec);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function saveSpec(root: string, spec: Spec): Promise<void> {
  await fs.mkdir(archwrightDir(root), { recursive: true });
  await fs.writeFile(specPath(root), JSON.stringify(spec, null, 2) + "\n", "utf8");
}

export async function loadConfig(root: string): Promise<ArchwrightConfig> {
  try {
    const raw = await fs.readFile(configPath(root), "utf8");
    return normalizeConfig(JSON.parse(raw) as ArchwrightConfig);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
}

export async function saveConfig(root: string, config: ArchwrightConfig): Promise<void> {
  await fs.mkdir(archwrightDir(root), { recursive: true });
  await fs.writeFile(configPath(root), JSON.stringify(normalizeConfig(config), null, 2) + "\n", "utf8");
}
