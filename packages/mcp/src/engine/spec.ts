import { promises as fs } from "node:fs";
import path from "node:path";
import { AREA_IDS, AreaId, AreaState, Spec } from "../types.js";
import { seedChecklist } from "./questions.js";

export function archwrightDir(root: string): string {
  return path.join(root, ".archwright");
}

export function specPath(root: string): string {
  return path.join(archwrightDir(root), "spec.json");
}

export function graphPath(root: string): string {
  return path.join(archwrightDir(root), "graph.json");
}

export function emptySpec(): Spec {
  const areas = {} as Record<AreaId, AreaState>;
  for (const area of AREA_IDS) areas[area] = { confidence: 0, checklist: [] };

  const spec: Spec = {
    version: 1,
    project: { name: "", type: "other", description: "", users: [], scale: "", nonGoals: [] },
    stack: { frontend: [], backend: [], database: [], infra: [] },
    compliance: ["OWASP-Top10"],
    team: { size: null, reviewModel: "" },
    invariants: [],
    areas,
    decisions: [],
    features: [],
    generatedAt: null,
  };

  seedChecklist(spec);
  return spec;
}

export async function loadSpec(root: string): Promise<Spec | null> {
  try {
    const raw = await fs.readFile(specPath(root), "utf8");
    const spec = JSON.parse(raw) as Spec;
    // `features` was added after the first release; normalize legacy specs.
    if (!Array.isArray(spec.features)) spec.features = [];
    return spec;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function saveSpec(root: string, spec: Spec): Promise<void> {
  await fs.mkdir(archwrightDir(root), { recursive: true });
  await fs.writeFile(specPath(root), JSON.stringify(spec, null, 2) + "\n", "utf8");
}
