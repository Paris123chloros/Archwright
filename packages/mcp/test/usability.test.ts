import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec, loadSpec, saveSpec } from "../src/engine/spec.js";
import { computeConfidence, normalizeThreshold } from "../src/engine/confidence.js";
import { applyAnswers, resetAnswers, seedChecklist } from "../src/engine/questions.js";
import { readSetForTask } from "../src/engine/context.js";
import { nextStep } from "../src/engine/next.js";
import { generate } from "../src/engine/generate.js";
import { buildGraph } from "../src/templates/docs.js";
import { AreaId } from "../src/types.js";

function answerAll(spec: ReturnType<typeof emptySpec>): void {
  for (const area of Object.keys(spec.areas) as AreaId[]) {
    for (const item of spec.areas[area].checklist) {
      item.status = "answered";
      item.answer = "answer";
    }
  }
}

describe("answer editing and reset", () => {
  it("reopens an item so it counts against confidence again", () => {
    const spec = emptySpec();
    answerAll(spec);
    expect(computeConfidence(spec).overall).toBe(100);

    applyAnswers(spec, [{ id: "product-scope", status: "open" }]);
    const reopened = spec.areas.product.checklist.find((i) => i.id === "product-scope");
    expect(reopened?.status).toBe("open");
    expect(reopened?.answer).toBe("");
    expect(computeConfidence(spec).overall).toBeLessThan(100);
  });

  it("resolves an open item when an answer is supplied without a status", () => {
    const spec = emptySpec();
    applyAnswers(spec, [{ id: "product-scope", answer: "A tool for agents" }]);
    const item = spec.areas.product.checklist.find((i) => i.id === "product-scope");
    expect(item?.status).toBe("answered");
    expect(item?.answer).toBe("A tool for agents");
  });

  it("resets by area, by ids, and all", () => {
    const spec = emptySpec();
    answerAll(spec);

    expect(resetAnswers(spec, { area: "ops" }).reset).toBe(spec.areas.ops.checklist.length);
    expect(spec.areas.ops.checklist.every((i) => i.status === "open")).toBe(true);
    expect(spec.areas.product.checklist.every((i) => i.status !== "open")).toBe(true);

    resetAnswers(spec, { ids: ["product-scope"] });
    expect(spec.areas.product.checklist.find((i) => i.id === "product-scope")?.status).toBe("open");

    const total = Object.values(spec.areas).reduce((n, a) => n + a.checklist.length, 0);
    expect(resetAnswers(spec, { all: true }).reset).toBe(total);
    expect(computeConfidence(spec).overall).toBe(0);
  });

  it("does nothing without a scope", () => {
    const spec = emptySpec();
    answerAll(spec);
    expect(resetAnswers(spec).reset).toBe(0);
    expect(computeConfidence(spec).overall).toBe(100);
  });
});

describe("confidence blockers and threshold", () => {
  it("reports the open items that block the threshold", () => {
    const spec = emptySpec();
    applyAnswers(spec, [{ id: "product-scope", answer: "valid answer" }]);
    const report = computeConfidence(spec);
    expect(report.openItems.some((i) => i.id === "product-scope")).toBe(false);
    expect(report.openItems.some((i) => i.id === "product-users")).toBe(true);
  });

  it("honors a custom threshold within 50-100", () => {
    const spec = emptySpec();
    answerAll(spec);
    // Reopen one product item: product drops to 80%, everything else stays at 100%.
    applyAnswers(spec, [{ id: "product-scope", status: "open" }]);
    expect(computeConfidence(spec, 95).meetsThreshold).toBe(true);
    expect(computeConfidence(spec, 99).meetsThreshold).toBe(false);
    expect(normalizeThreshold(10)).toBe(50);
    expect(normalizeThreshold(150)).toBe(100);
  });
});

describe("context routing", () => {
  it("routes natural login phrasing to security", () => {
    const res = readSetForTask(buildGraph(), "login is broken");
    expect(res.nodes).toContain("security");
    expect(res.reason.security).toContain("matched");
  });

  it("matches plural and inflected forms", () => {
    const res = readSetForTask(buildGraph(), "deployments are failing");
    expect(res.nodes).toContain("ops");
  });

  it("honors explicit area overrides", () => {
    const res = readSetForTask(buildGraph(), "login is broken", { areas: ["ops"] });
    expect(res.nodes).toContain("ops");
    expect(res.reason.ops).toBe("explicitly requested");
  });

  it("does not route short trigger tokens as substrings", () => {
    const res = readSetForTask(buildGraph(), "write the decision for this");
    expect(res.nodes).not.toContain("ops");
  });
});

describe("next step", () => {
  it("asks for init when there is no spec", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-next-"));
    const step = await nextStep(dir);
    expect(step.stage).toBe("init");
    expect(step.tool).toBe("archwright_init");
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("moves from questions to propose to validate", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-next-"));
    const spec = emptySpec();

    await saveSpec(dir, spec);
    const open = await nextStep(dir);
    expect(open.stage).toBe("questions");
    expect(open.openQuestions).toBeGreaterThan(0);

    answerAll(spec);
    await saveSpec(dir, spec);
    const proposeStep = await nextStep(dir);
    expect(proposeStep.stage).toBe("propose");

    spec.generatedAt = new Date().toISOString();
    await saveSpec(dir, spec);
    const syncStep = await nextStep(dir);
    expect(syncStep.stage).toBe("sync");

    await generate(spec, dir);
    const validateStep = await nextStep(dir);
    expect(validateStep.stage).toBe("validate");

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("respects a configured threshold", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-next-"));
    const spec = emptySpec();
    answerAll(spec);
    for (const area of Object.keys(spec.areas) as AreaId[]) {
      const item = spec.areas[area].checklist[0];
      if (item) item.status = "open";
    }
    await saveSpec(dir, spec);
    await fs.mkdir(path.join(dir, ".archwright"), { recursive: true });
    await fs.writeFile(
      path.join(dir, ".archwright", "config.json"),
      JSON.stringify({ confidenceThreshold: 50 }),
      "utf8",
    );

    const step = await nextStep(dir);
    expect(step.stage).toBe("propose");

    const loaded = await loadSpec(dir);
    expect(loaded?.project.name).toBe("");
    await fs.rm(dir, { recursive: true, force: true });
  });
});

function idsFor(spec: ReturnType<typeof emptySpec>, area: AreaId): string[] {
  return spec.areas[area].checklist.map((i) => i.id);
}

function clearChecklists(spec: ReturnType<typeof emptySpec>): void {
  for (const area of Object.keys(spec.areas) as AreaId[]) spec.areas[area].checklist = [];
}

describe("type-aware and adaptive checklists", () => {
  it("skips the data area for libraries", () => {
    const spec = emptySpec();
    spec.project.type = "library";
    clearChecklists(spec);
    seedChecklist(spec);
    expect(spec.areas.data.checklist).toHaveLength(0);
    expect(spec.areas.product.checklist.length).toBeGreaterThan(0);
    expect(computeConfidence(spec).perArea.data).toBe(100);
  });

  it("defers optional questions until their trigger appears", () => {
    const spec = emptySpec();
    spec.project.type = "web-app";
    clearChecklists(spec);
    seedChecklist(spec);

    expect(idsFor(spec, "data")).toContain("data-pii");
    expect(idsFor(spec, "data")).not.toContain("data-retention");
    expect(idsFor(spec, "architecture")).not.toContain("arch-integrations");
    expect(idsFor(spec, "ops")).not.toContain("ops-backup");

    spec.project.description = "A SaaS app where users store profiles in PostgreSQL";
    seedChecklist(spec);

    expect(idsFor(spec, "data")).toContain("data-retention");
    expect(idsFor(spec, "data")).toContain("data-integrity");
    expect(idsFor(spec, "ops")).toContain("ops-backup");
  });
});

describe("generate preview and backups", () => {
  it("previews the plan without writing files", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-preview-"));
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Preview";

    const result = await generate(spec, dir, { dryRun: true });
    expect(result.dryRun).toBe(true);
    expect(result.files).toContain("AGENTS.md");
    expect(result.plan.find((p) => p.path === "AGENTS.md")?.status).toBe("create");
    expect(spec.generatedAt).toBeNull();
    await expect(fs.access(path.join(dir, "AGENTS.md"))).rejects.toBeTruthy();

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("backs up edited docs before overwriting them", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-backup-"));
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Backup";

    await generate(spec, dir);
    const agents = path.join(dir, "AGENTS.md");
    await fs.appendFile(agents, "\nHAND EDIT\n", "utf8");

    const second = await generate(spec, dir);
    expect(second.plan.find((p) => p.path === "AGENTS.md")?.status).toBe("update");
    const agentBackup = second.backups.find((b) => b.endsWith("AGENTS.md"));
    expect(agentBackup).toBeTruthy();
    const backedUp = await fs.readFile(path.join(dir, agentBackup as string), "utf8");
    expect(backedUp).toContain("HAND EDIT");

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("reports unchanged files so regeneration is quiet", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-idempotent-"));
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Idempotent";

    await generate(spec, dir);
    const second = await generate(spec, dir);
    expect(second.plan.find((p) => p.path === "AGENTS.md")?.status).toBe("unchanged");
    expect(second.backups).toHaveLength(0);

    await fs.rm(dir, { recursive: true, force: true });
  });
});
