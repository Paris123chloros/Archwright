import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec } from "../src/engine/spec.js";
import { computeConfidence } from "../src/engine/confidence.js";
import { applyAnswers, selectQuestions } from "../src/engine/questions.js";
import { propose } from "../src/engine/propose.js";
import { generate } from "../src/engine/generate.js";
import { validate } from "../src/engine/validate.js";
import { readSetForTask } from "../src/engine/context.js";
import { buildGraph } from "../src/templates/docs.js";
import { AreaId } from "../src/types.js";

function answerAll(spec: ReturnType<typeof emptySpec>): void {
  const areas = Object.keys(spec.areas) as AreaId[];
  for (const area of areas) {
    for (const item of spec.areas[area].checklist) {
      item.status = "answered";
      item.answer = "answer";
    }
  }
}

describe("confidence", () => {
  it("starts below threshold and reaches 100 when all resolved", () => {
    const spec = emptySpec();
    expect(computeConfidence(spec).meetsThreshold).toBe(false);
    answerAll(spec);
    const c = computeConfidence(spec);
    expect(c.overall).toBe(100);
    expect(c.meetsThreshold).toBe(true);
  });
});

describe("questions and answers", () => {
  it("selects open questions and records answers", () => {
    const spec = emptySpec();
    const batches = selectQuestions(spec, { limit: 5 });
    expect(batches.length).toBeGreaterThan(0);
    const ids = batches.flatMap((b) => b.items.map((i) => i.id));
    const res = applyAnswers(
      spec,
      ids.map((id) => ({ id, answer: "answer" })),
    );
    expect(res.updated).toBe(ids.length);
  });
});

describe("propose", () => {
  it("always includes OWASP controls and governance", () => {
    const p = propose(emptySpec());
    expect(p.security.some((c) => c.id.startsWith("OWASP-A"))).toBe(true);
    expect(p.governance.length).toBeGreaterThan(0);
  });
});

describe("context router", () => {
  it("matches auth tasks to security and its dependencies", () => {
    const res = readSetForTask(buildGraph(), "fix the auth login endpoint");
    expect(res.nodes).toContain("security");
    expect(res.nodes).toContain("architecture");
  });
});

describe("generate and validate", () => {
  it("writes docs and produces a valid graph", async () => {
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Test";
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-"));
    const result = await generate(spec, dir);
    expect(result.confidence.meetsThreshold).toBe(true);
    const files = await fs.readdir(dir);
    expect(files).toContain("AGENTS.md");
    const v = await validate(dir);
    expect(v.ok).toBe(true);
    await fs.rm(dir, { recursive: true, force: true });
  });
});
