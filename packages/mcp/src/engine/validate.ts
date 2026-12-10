import { promises as fs } from "node:fs";
import path from "node:path";
import { AREA_IDS, Graph } from "../types.js";
import { docAuthorityFor } from "./paths.js";
import { graphPath, loadConfig } from "./spec.js";

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

const NODE_CAP = 12;

export async function validate(root: string): Promise<ValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  let graph: Graph;
  try {
    graph = JSON.parse(await fs.readFile(graphPath(root), "utf8")) as Graph;
  } catch {
    return {
      ok: false,
      errors: [".archwright/graph.json is missing or invalid. Run archwright_generate first."],
      warnings,
    };
  }

  const config = await loadConfig(root);
  const nodeIds = Object.keys(graph.nodes);
  if (nodeIds.length > NODE_CAP) errors.push(`Node cap exceeded: ${nodeIds.length} > ${NODE_CAP}.`);

  const rootPath = path.join(root, graph.root);
  let agents = "";
  try {
    agents = await fs.readFile(rootPath, "utf8");
  } catch {
    errors.push(`Root file missing: ${graph.root}`);
  }

  for (const area of AREA_IDS) {
    const node = graph.nodes[area];
    if (!node) {
      errors.push(`Missing node for area "${area}".`);
      continue;
    }
    const nodePaths = node.paths && node.paths.length > 0 ? node.paths : [node.path];
    const external = docAuthorityFor(config, area) === "external";
    for (const rel of nodePaths) {
      try {
        const content = await fs.readFile(path.join(root, rel), "utf8");
        // External docs are user-owned; only Archwright-managed docs must carry front-matter.
        if (!external && !content.includes(`id: ${area}`)) {
          errors.push(`${rel}: missing front-matter "id: ${area}".`);
        }
      } catch {
        errors.push(`${rel}: file not found.`);
      }
    }
    for (const dep of node.reads) {
      if (!AREA_IDS.includes(dep)) errors.push(`${area}: reads unknown node "${dep}".`);
    }
    if (node.relevant_when.length === 0) warnings.push(`${area}: no relevant_when triggers; routing cannot reach it.`);
    if (agents && !nodePaths.some((rel) => agents.includes(rel))) {
      errors.push(`${node.path}: not referenced by ${graph.root} (orphan).`);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}
