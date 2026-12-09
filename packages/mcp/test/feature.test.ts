import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec, loadSpec } from "../src/engine/spec.js";
import { analyzeFeature, recordFeature } from "../src/engine/feature.js";
import { generate } from "../src/engine/generate.js";
import { buildGraph } from "../src/templates/docs.js";

function answerAll(spec: ReturnType<typeof emptySpec>): void {
  const areas = Object.keys(spec.areas) as (keyof typeof spec.areas)[];
  for (const area of areas) {
    for (const item of spec.areas[area].checklist) {
      item.status = "answered";
      item.answer = "answer";
    }
  }
}

describe("feature intake", () => {
  it("defaults to product and architecture and always returns questions", () => {
    const spec = emptySpec();
    const a = analyzeFeature(spec, buildGraph(), { description: "Add a tipping feature for organizers" });

    expect(a.feature.areas).toContain("product");
    expect(a.feature.areas).toContain("architecture");
    expect(a.questions.length).toBeGreaterThan(0);
    expect(a.docUpdates.map((d) => d.area)).toEqual(a.feature.areas);
  });

  it("routes auth and PII to security and data with guardrails", () => {
    const spec = emptySpec();
    spec.compliance = ["OWASP-Top10", "GDPR"];
    spec.invariants = [{ id: "INV-1", text: "Never log secrets or passwords.", owner: "security" }];
    spec.decisions.push({ id: "D1", date: "2026-01-01", area: "security", what: "Use MFA", why: "reduce risk" });

    const a = analyzeFeature(spec, buildGraph(), {
      description: "Add authentication and store profile entities containing pii",
    });

    expect(a.feature.areas).toContain("security");
    expect(a.feature.areas).toContain("data");
    expect(a.guardrails.invariants.map((i) => i.id)).toContain("INV-1");
    expect(a.guardrails.securityControls.length).toBeGreaterThan(0);
    expect(a.relatedDecisions.map((d) => d.id)).toContain("D1");
  });

  it("honors explicitly requested areas", () => {
    const spec = emptySpec();
    const a = analyzeFeature(spec, buildGraph(), { description: "Add nightly background jobs", areas: ["ops"] });
    expect(a.feature.areas).toContain("ops");
  });

  it("records features and updates instead of duplicating on re-record", () => {
    const spec = emptySpec();
    const graph = buildGraph();
    const a = analyzeFeature(spec, graph, { description: "Add event check-in", name: "Check-in" });

    const first = recordFeature(spec, { description: "Add event check-in", name: "Check-in" }, a.feature.areas);
    expect(first.created).toBe(true);
    expect(spec.features).toHaveLength(1);
    expect(spec.features[0].id).toBe("F1");

    const second = recordFeature(spec, { description: "Add QR event check-in", name: "Check-in" }, a.feature.areas);
    expect(second.created).toBe(false);
    expect(spec.features).toHaveLength(1);
    expect(spec.features[0].description).toBe("Add QR event check-in");
  });

  it("renders recorded features into the product doc", async () => {
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Test";
    recordFeature(spec, { description: "Add event check-in", name: "Check-in" }, ["product", "architecture"]);

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-feature-"));
    await generate(spec, dir);

    const product = await fs.readFile(path.join(dir, "docs", "product.md"), "utf8");
    expect(product).toContain("Check-in");
    expect(product).toContain("F1");

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("normalizes legacy specs that predate the features array", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-legacy-"));
    await fs.mkdir(path.join(dir, ".archwright"), { recursive: true });
    await fs.writeFile(path.join(dir, ".archwright", "spec.json"), JSON.stringify({ version: 1 }), "utf8");

    const spec = await loadSpec(dir);
    expect(spec?.features).toEqual([]);

    await fs.rm(dir, { recursive: true, force: true });
  });
});
