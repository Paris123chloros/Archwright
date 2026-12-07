import { promises as fs } from "node:fs";
import path from "node:path";
import { AREA_IDS, ConfidenceReport, Spec } from "../types.js";
import { computeConfidence } from "./confidence.js";
import { propose } from "./propose.js";
import { buildGraph, renderAgents, renderDecisions, renderDoc } from "../templates/docs.js";
import { archwrightDir, graphPath, saveSpec } from "./spec.js";
import { seedChecklist } from "./questions.js";

export interface GenerateOptions {
  force?: boolean;
  ack?: boolean;
}

export interface GenerateResult {
  files: string[];
  confidence: ConfidenceReport;
}

export async function generate(spec: Spec, root: string, opts: GenerateOptions = {}): Promise<GenerateResult> {
  seedChecklist(spec);
  const confidence = computeConfidence(spec);

  if (!confidence.meetsThreshold && !(opts.force && opts.ack)) {
    throw new Error(
      `Confidence ${confidence.overall}% is below ${confidence.threshold}%. ` +
        `Under-specified areas: ${confidence.underSpecified.join(", ")}. ` +
        `Resolve them, or override with force=true and ack=true.`,
    );
  }

  const proposal = propose(spec);
  const graph = buildGraph();
  const docsDir = path.join(root, "docs");
  await fs.mkdir(docsDir, { recursive: true });
  await fs.mkdir(archwrightDir(root), { recursive: true });

  const files: string[] = [];
  async function write(rel: string, content: string): Promise<void> {
    const abs = path.join(root, rel);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, content.endsWith("\n") ? content : content + "\n", "utf8");
    files.push(rel.split(path.sep).join("/"));
  }

  for (const area of AREA_IDS) {
    await write(path.join("docs", `${area}.md`), renderDoc(area, spec, proposal, graph));
  }
  await write(path.join("docs", "decisions.md"), renderDecisions(spec));
  await write("AGENTS.md", renderAgents(spec, graph));
  await write(path.join(".archwright", "graph.json"), JSON.stringify(graph, null, 2));

  spec.generatedAt = new Date().toISOString();
  await saveSpec(root, spec);
  files.push(".archwright/spec.json");

  return { files, confidence };
}
