import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec } from "../src/engine/spec.js";
import { updateProject } from "../src/engine/project.js";
import { appendDecisions } from "../src/engine/decisions.js";
import { recordFeature, recordFeatureAnswers, setFeatureStatus } from "../src/engine/feature.js";
import { detectDrift } from "../src/engine/drift.js";
import { applyPrefill } from "../src/engine/prefill.js";
import { audit } from "../src/engine/audit.js";
import { generate } from "../src/engine/generate.js";
import { AreaId } from "../src/types.js";

function answerAll(spec: ReturnType<typeof emptySpec>): void {
  for (const area of Object.keys(spec.areas) as AreaId[]) {
    for (const item of spec.areas[area].checklist) {
      item.status = "answered";
      item.answer = "answer";
    }
  }
}

describe("update_project validation and list semantics", () => {
  it("replaces, appends, and removes list items", () => {
    const spec = emptySpec();
    const res = updateProject(spec, {
      project: { name: "App", users: ["Owner"] },
      append: { project: { users: ["owner", "Admin"] }, compliance: ["GDPR"] },
      remove: { compliance: ["OWASP-Top10"] },
    });
    expect(spec.project.users).toEqual(["Owner", "Admin"]);
    expect(spec.compliance).toEqual(["GDPR"]);
    expect(res.changed).toContain("project.users");
    expect(res.changed).toContain("compliance");
  });

  it("rejects invalid types, fields, and invariant owners", () => {
    const spec = emptySpec();
    expect(() => updateProject(spec, { project: { type: "desktop" as never } })).toThrow(/project\.type/);
    expect(() => updateProject(spec, { project: { users: "not-an-array" as never } })).toThrow(/project\.users/);
    expect(() => updateProject(spec, { invariants: [{ id: "INV-1", text: "x", owner: "nope" as never }] })).toThrow(
      /owner/,
    );
    expect(() => updateProject(spec, { invariants: [{ id: "INV-1", text: "", owner: "security" }] })).toThrow(/text/);
  });

  it("auto-assigns unique invariant ids and dedupes them", () => {
    const spec = emptySpec();
    spec.invariants = [{ id: "INV-1", text: "Existing", owner: "security" }];
    updateProject(spec, {
      append: { invariants: [{ text: "No secrets in logs", owner: "security" }] },
    });
    expect(spec.invariants.map((i) => i.id)).toEqual(["INV-1", "INV-2"]);
  });
});

describe("feature answers and decision linkage", () => {
  it("stores answers and links decisions to a feature", () => {
    const spec = emptySpec();
    const recorded = recordFeature(spec, { description: "Add check-in", name: "Check-in" }, [
      "product",
      "architecture",
    ]);
    recordFeatureAnswers(spec, "CHECK-IN", [{ question: "How?", answer: "QR code" }]);
    setFeatureStatus(spec, recorded.feature.id, "shipped");

    const linked = appendDecisions(spec, [{ what: "Use QR", why: "fast entry" }], "Check-in");
    expect(linked.linkedFeature?.id).toBe(recorded.feature.id);
    expect(spec.decisions[0].featureId).toBe(recorded.feature.id);
    expect(recorded.feature.decisionIds).toContain(spec.decisions[0].id);
    expect(recorded.feature.answers).toHaveLength(1);
    expect(recorded.feature.status).toBe("shipped");
  });

  it("updates an answer instead of duplicating the question", () => {
    const spec = emptySpec();
    recordFeature(spec, { description: "Add check-in", name: "Check-in" }, ["product"]);
    recordFeatureAnswers(spec, "Check-in", [{ question: "How?", answer: "QR" }]);
    recordFeatureAnswers(spec, "Check-in", [{ question: "how?", answer: "NFC" }]);
    const feature = spec.features[0];
    expect(feature.answers).toHaveLength(1);
    expect(feature.answers[0].answer).toBe("NFC");
  });

  it("throws when linking to an unknown feature", () => {
    const spec = emptySpec();
    expect(() => appendDecisions(spec, [{ what: "x", why: "y" }], "missing")).toThrow(/No feature/);
  });

  it("renders status, answers, and decision links into the product doc", async () => {
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "FeatureDoc";
    recordFeature(spec, { description: "Add check-in", name: "Check-in", status: "shipped" }, ["product"]);
    recordFeatureAnswers(spec, "Check-in", [{ question: "How?", answer: "QR code" }]);
    appendDecisions(spec, [{ what: "Use QR", why: "fast entry" }], "Check-in");

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-featdoc-"));
    await generate(spec, dir);
    const product = await fs.readFile(path.join(dir, "docs", "product.md"), "utf8");
    const decisions = await fs.readFile(path.join(dir, "docs", "decisions.md"), "utf8");
    expect(product).toContain("[shipped]");
    expect(product).toContain("QR code");
    expect(decisions).toContain("feature: F1");

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("drift detection", () => {
  it("reports stale and missing charter files", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-drift-"));
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Drift";
    await generate(spec, dir);

    const clean = await detectDrift(spec, dir);
    expect(clean.stale).toHaveLength(0);
    expect(clean.missing).toHaveLength(0);

    await fs.appendFile(path.join(dir, "docs", "security.md"), "\nEDITED\n", "utf8");
    await fs.rm(path.join(dir, "docs", "ops.md"));

    const drift = await detectDrift(spec, dir);
    expect(drift.stale).toContain("docs/security.md");
    expect(drift.missing).toContain("docs/ops.md");
    expect(drift.summary).toMatch(/missing/);

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("adopt prefill", () => {
  it("derives project, stack, compliance, and answers from the repo", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-prefill-"));
    await fs.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "acme-app",
        description: "Payments dashboard",
        dependencies: { react: "^18", next: "^14", pg: "^8", stripe: "^15" },
      }),
      "utf8",
    );
    await fs.writeFile(
      path.join(dir, "README.md"),
      [
        "# Acme Dashboard",
        "",
        "A dashboard where small businesses track payments.",
        "",
        "## Features",
        "- View payments",
        "- Export reports",
        "",
        "## Users",
        "- Owner",
        "- Accountant",
        "",
        "We are GDPR compliant.",
      ].join("\n"),
      "utf8",
    );

    const report = await audit(dir);
    const prefill = report.prefill;
    expect(prefill.project.name).toBe("Acme Dashboard");
    expect(prefill.detectedType).toBe("web-app");
    expect(prefill.stack.frontend).toContain("React");
    expect(prefill.stack.database).toContain("PostgreSQL");
    expect(prefill.compliance).toContain("GDPR");
    expect(prefill.answers.map((a) => a.id)).toContain("arch-stack");
    expect(prefill.answers.map((a) => a.id)).toContain("product-features");

    const spec = emptySpec();
    const applied = applyPrefill(spec, prefill);
    expect(spec.project.name).toBe("Acme Dashboard");
    expect(spec.project.users).toEqual(["Owner", "Accountant"]);
    expect(spec.project.type).toBe("web-app");
    expect(spec.stack.frontend).toContain("React");
    expect(spec.compliance).toContain("GDPR");
    expect(applied.answers).toContain("product-features");
    expect(spec.areas.product.checklist.find((i) => i.id === "product-features")?.status).toBe("answered");

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("does not overwrite existing project fields", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-prefill-"));
    await fs.writeFile(path.join(dir, "README.md"), "# Repo Name\n\nRepo description.\n", "utf8");
    const report = await audit(dir);

    const spec = emptySpec();
    spec.project.name = "Human Chosen";
    applyPrefill(spec, report.prefill);
    expect(spec.project.name).toBe("Human Chosen");

    await fs.rm(dir, { recursive: true, force: true });
  });
});
