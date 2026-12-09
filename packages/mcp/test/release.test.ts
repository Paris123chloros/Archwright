import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec, loadSpec, saveConfig, saveSpec } from "../src/engine/spec.js";
import { applyAnswers, seedChecklist } from "../src/engine/questions.js";
import { computeConfidence } from "../src/engine/confidence.js";
import { generate, pruneBackups } from "../src/engine/generate.js";
import { detectDrift } from "../src/engine/drift.js";
import { updateProject } from "../src/engine/project.js";
import { discoverCharters } from "../src/engine/charters.js";
import { validate } from "../src/engine/validate.js";
import type { AreaId } from "../src/types.js";

function answerAll(spec: ReturnType<typeof emptySpec>): void {
  for (const area of Object.keys(spec.areas) as AreaId[]) {
    for (const item of spec.areas[area].checklist) {
      item.status = "answered";
      item.answer = "answer";
    }
  }
}

async function tempRoot(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe("answer quality gate", () => {
  it("flags short answers instead of counting them as resolved", () => {
    const spec = emptySpec();
    applyAnswers(spec, [{ id: "product-scope", answer: "ok" }]);
    const report = computeConfidence(spec);
    const item = report.openItems.find((i) => i.id === "product-scope");
    expect(item?.reason).toBe("short");

    const lenient = computeConfidence(spec, 95, 1);
    expect(lenient.openItems.some((i) => i.id === "product-scope")).toBe(false);
  });

  it("still treats N/A as resolved", () => {
    const spec = emptySpec();
    applyAnswers(spec, [{ id: "product-scope", status: "na" }]);
    expect(computeConfidence(spec).openItems.some((i) => i.id === "product-scope")).toBe(false);
  });
});

describe("drift classification", () => {
  it("classifies edits with an unchanged spec as manual edits", async () => {
    const dir = await tempRoot("archwright-drift-manual-");
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Drift Manual";
    await generate(spec, dir);

    await fs.appendFile(path.join(dir, "docs", "security.md"), "\nEDITED\n", "utf8");
    const drift = await detectDrift(spec, dir);
    expect(drift.specChanged).toBe(false);
    expect(drift.manualEdits).toContain("docs/security.md");
    expect(drift.staleFromSpec).toHaveLength(0);

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("classifies differences after a spec change as stale generation", async () => {
    const dir = await tempRoot("archwright-drift-spec-");
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Drift Spec";
    await generate(spec, dir);

    const item = spec.areas.product.checklist[0];
    item.answer = "A newly updated and detailed answer";
    await saveSpec(dir, spec);

    const drift = await detectDrift(spec, dir);
    expect(drift.specChanged).toBe(true);
    expect(drift.staleFromSpec).toContain("docs/product.md");
    expect(drift.manualEdits).toHaveLength(0);

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("backup retention", () => {
  it("keeps only the newest snapshots", async () => {
    const dir = await tempRoot("archwright-retention-");
    const backups = path.join(dir, ".archwright", "backups");
    for (let i = 1; i <= 5; i++) {
      await fs.mkdir(path.join(backups, `2020-01-0${i}T00-00-00-000Z`), { recursive: true });
    }
    const removed = await pruneBackups(dir, 2);
    expect(removed).toHaveLength(3);
    const remaining = (await fs.readdir(backups)).sort();
    expect(remaining).toHaveLength(2);
    expect(remaining[1]).toContain("2020-01-05");

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("presets", () => {
  it("applies a named preset without overwriting explicit values", () => {
    const spec = emptySpec();
    const result = updateProject(spec, { preset: "saas", project: { name: "Preset App" } });
    expect(spec.project.type).toBe("web-app");
    expect(spec.project.name).toBe("Preset App");
    expect(spec.stack.frontend.length).toBeGreaterThan(0);
    expect(spec.team.reviewModel).toBe("one reviewer");
    expect(result.changed).toContain("project.type");
  });

  it("rejects an unknown preset", () => {
    const spec = emptySpec();
    expect(() => updateProject(spec, { preset: "nope" })).toThrow(/Unknown preset/);
  });
});

describe("configurable output paths", () => {
  it("generates to a custom docs dir and charter file", async () => {
    const dir = await tempRoot("archwright-paths-");
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Paths";
    await saveConfig(dir, { docsDir: "spec", agentsFile: "CHARTER.md" });

    const result = await generate(spec, dir);
    expect(result.files).toContain("spec/product.md");
    expect(result.files).toContain("CHARTER.md");
    await fs.access(path.join(dir, "CHARTER.md"));
    await fs.access(path.join(dir, "spec", "product.md"));

    const validation = await validate(dir);
    expect(validation.ok).toBe(true);

    const drift = await detectDrift(spec, dir);
    expect(drift.stale).toHaveLength(0);
    expect(drift.missing).toHaveLength(0);

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("localized questions", () => {
  it("localizes the question bank and can switch back", () => {
    const spec = emptySpec();
    spec.project.type = "web-app";
    for (const area of Object.keys(spec.areas) as AreaId[]) spec.areas[area].checklist = [];

    seedChecklist(spec, "es");
    const spanish = spec.areas.product.checklist.find((i) => i.id === "product-scope");
    expect(spanish?.q).toMatch(/problema/);

    seedChecklist(spec, "en");
    const english = spec.areas.product.checklist.find((i) => i.id === "product-scope");
    expect(english?.q).toMatch(/problem/);
  });
});

describe("monorepo charter discovery", () => {
  it("finds nested charters", async () => {
    const dir = await tempRoot("archwright-charters-");
    for (const name of ["alpha", "beta"]) {
      await fs.mkdir(path.join(dir, name), { recursive: true });
      const spec = emptySpec();
      spec.project.name = name;
      await saveSpec(path.join(dir, name), spec);
    }

    const charters = await discoverCharters(dir);
    expect(charters.map((c) => c.path)).toEqual(["alpha", "beta"]);
    expect(charters.map((c) => c.name)).toEqual(["alpha", "beta"]);

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("legacy spec normalization", () => {
  it("adds generatedHash and feature arrays on load", async () => {
    const dir = await tempRoot("archwright-legacy-release-");
    await fs.mkdir(path.join(dir, ".archwright"), { recursive: true });
    await fs.writeFile(path.join(dir, ".archwright", "spec.json"), JSON.stringify({ version: 1 }), "utf8");
    const spec = await loadSpec(dir);
    expect(spec?.generatedHash).toBeNull();
    expect(spec?.features).toEqual([]);
    await fs.rm(dir, { recursive: true, force: true });
  });
});
