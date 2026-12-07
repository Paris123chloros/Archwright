import { AreaId, Graph } from "../types.js";

export interface ContextResult {
  nodes: AreaId[];
  reason: Record<string, string>;
  invariantsHint: string;
}

export function readSetForTask(graph: Graph, task: string): ContextResult {
  const lower = task.toLowerCase();
  const tokens = new Set(lower.split(/[^a-z0-9]+/).filter(Boolean));
  const matched = new Set<AreaId>();
  const reason: Record<string, string> = {};

  for (const area of Object.keys(graph.nodes) as AreaId[]) {
    const node = graph.nodes[area];
    const hit = node.relevant_when.find((k) => tokens.has(k.toLowerCase()) || lower.includes(k.toLowerCase()));
    if (hit) {
      matched.add(area);
      reason[area] = `matched "${hit}"`;
    }
  }

  const queue = [...matched];
  while (queue.length > 0) {
    const id = queue.pop() as AreaId;
    for (const dep of graph.nodes[id].reads) {
      if (!matched.has(dep)) {
        matched.add(dep);
        reason[dep] = `required by ${id}`;
        queue.push(dep);
      }
    }
  }

  if (matched.size === 0) {
    matched.add("product");
    reason.product = "default anchor (no trigger matched)";
  }

  return {
    nodes: [...matched],
    reason,
    invariantsHint: "Always honor the invariants in AGENTS.md before acting.",
  };
}
