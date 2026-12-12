import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec, saveSpec } from "../src/engine/spec.js";
import { computeConfidence } from "../src/engine/confidence.js";
import { nextStep } from "../src/engine/next.js";
import { applySuggestions, confirmSuggestions, scanEvidence } from "../src/engine/evidence.js";
import { dispatch } from "../src/server.js";
import type { AreaId, ChecklistItem } from "../src/types.js";

async function tempRoot(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function write(dir: string, rel: string, content: string): Promise<void> {
  const full = path.join(dir, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, "utf8");
}

function findItem(spec: ReturnType<typeof emptySpec>, id: string): ChecklistItem | undefined {
  for (const area of Object.keys(spec.areas) as AreaId[]) {
    const item = spec.areas[area].checklist.find((entry) => entry.id === id);
    if (item) return item;
  }
  return undefined;
}

describe("evidence scan", () => {
  it("suggests answers from manifests, CI, governance, schema, env, and auth deps", async () => {
    const dir = await tempRoot("archwright-evidence-");
    await write(
      dir,
      "package.json",
      JSON.stringify({
        dependencies: { react: "^18", express: "^4", pg: "^8", passport: "^0.6", stripe: "^15" },
      }),
    );
    await write(
      dir,
      ".github/workflows/ci.yml",
      "jobs:\n  test:\n    steps:\n      - run: npm test\n      - run: eslint .\n",
    );
    await write(dir, "CODEOWNERS", "* @owner\n");
    await write(dir, "schema.prisma", "model User { id String @id }\n");
    await write(dir, ".env.example", "DATABASE_URL=\n");
    await write(dir, "README.md", "# Demo\n\nA demo app for teams.\n");

    const result = await scanEvidence(dir);
    const ids = result.suggestions.map((suggestion) => suggestion.id);
    for (const id of [
      "arch-stack",
      "arch-type",
      "arch-integrations",
      "ops-cicd",
      "gov-testing",
      "gov-review",
      "data-entities",
      "sec-secrets",
      "sec-auth",
    ]) {
      expect(ids).toContain(id);
    }
    expect(result.facts.hasCi).toBe(true);
    expect(result.facts.hasCodeowners).toBe(true);
    expect(result.facts.hasMigrations).toBe(true);
    expect(result.facts.hasEnvExample).toBe(true);
    await fs.access(result.evidenceFile);

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("applySuggestions", () => {
  it("marks open items suggested, creates missing relevant items, and never overwrites answers", () => {
    const spec = emptySpec();
    spec.project.type = "web-app";
    const users = findItem(spec, "product-users");
    expect(users).toBeTruthy();
    users!.status = "answered";
    users!.answer = "User answer";

    const result = applySuggestions(spec, [
      { id: "product-scope", answer: "Evidence scope", source: "README.md", confidence: "high" },
      { id: "product-users", answer: "Evidence users", source: "README.md", confidence: "high" },
      { id: "arch-integrations", answer: "Evidence integrations", source: "package.json", confidence: "high" },
      { id: "nope", answer: "x", source: "x", confidence: "low" },
    ]);

    expect(result.applied).toBeGreaterThanOrEqual(2);
    expect(result.skipped).toContain("nope");

    const scope = findItem(spec, "product-scope");
    expect(scope?.status).toBe("suggested");
    expect(scope?.source).toBe("README.md");
    expect(users?.status).toBe("answered");
    expect(users?.answer).toBe("User answer");

    const integrations = findItem(spec, "arch-integrations");
    expect(integrations?.status).toBe("suggested");
  });
});

describe("confirmSuggestions", () => {
  it("accepts, edits, and rejects suggestions", () => {
    const spec = emptySpec();
    applySuggestions(spec, [
      { id: "product-scope", answer: "Suggested scope", source: "README.md", confidence: "high" },
      { id: "product-users", answer: "Suggested users", source: "README.md", confidence: "high" },
      { id: "product-features", answer: "Suggested features", source: "README.md", confidence: "high" },
    ]);

    const result = confirmSuggestions(spec, [
      { id: "product-scope", decision: "accept" },
      { id: "product-users", decision: "edit", answer: "Edited users" },
      { id: "product-features", decision: "reject" },
      { id: "missing", decision: "accept" },
    ]);
    expect(result.updated).toBe(3);
    expect(result.unknown).toContain("missing");

    const scope = findItem(spec, "product-scope");
    expect(scope?.status).toBe("answered");
    expect(scope?.source).toBe("README.md");
    const users = findItem(spec, "product-users");
    expect(users?.answer).toBe("Edited users");
    expect(users?.status).toBe("answered");
    const features = findItem(spec, "product-features");
    expect(features?.status).toBe("open");
    expect(features?.answer).toBe("");
    expect(features?.source).toBeUndefined();
  });
});

describe("confidence excludes suggestions", () => {
  it("counts suggested items in evidence coverage but not in confidence", () => {
    const spec = emptySpec();
    applySuggestions(spec, [
      { id: "product-scope", answer: "Suggested scope", source: "README.md", confidence: "high" },
    ]);

    const before = computeConfidence(spec);
    expect(before.openItems.find((item) => item.id === "product-scope")?.reason).toBe("suggested");
    expect(before.evidenceCoverage.suggested).toBeGreaterThanOrEqual(1);
    expect(before.evidenceCoverage.percent).toBeGreaterThan(0);

    confirmSuggestions(spec, [{ id: "product-scope", decision: "accept" }]);
    const after = computeConfidence(spec);
    expect(after.overall).toBeGreaterThan(before.overall);
    expect(after.evidenceCoverage.confirmed).toBeGreaterThanOrEqual(1);
  });
});

describe("scan and confirm via dispatch", () => {
  it("suggests and confirms evidence end to end", async () => {
    const root = await tempRoot("archwright-evidence-e2e-");
    await write(root, "package.json", JSON.stringify({ dependencies: { react: "^18", pg: "^8" } }));
    await write(root, ".github/workflows/ci.yml", "steps:\n  - run: npm test\n");
    await dispatch("archwright_init", { mode: "new", root });

    const scan = (await dispatch("archwright_scan", { root })) as {
      suggestions: { id: string }[];
      confidence: { overall: number; evidenceCoverage: { suggested: number } };
    };
    expect(scan.suggestions.length).toBeGreaterThan(0);
    expect(scan.confidence.evidenceCoverage.suggested).toBeGreaterThan(0);
    const before = scan.confidence.overall;

    const confirmed = (await dispatch("archwright_confirm", {
      root,
      answers: scan.suggestions.map((suggestion) => ({ id: suggestion.id, decision: "accept" })),
    })) as { updated: number; confidence: { overall: number; evidenceCoverage: { suggested: number } } };
    expect(confirmed.updated).toBeGreaterThan(0);
    expect(confirmed.confidence.evidenceCoverage.suggested).toBe(0);
    expect(confirmed.confidence.overall).toBeGreaterThanOrEqual(before);

    await fs.rm(root, { recursive: true, force: true });
  });
});

describe("additional evidence extractors", () => {
  it("detects IaC, Firestore rules, observability deps, and ADR decisions", async () => {
    const dir = await tempRoot("archwright-evidence-more-");
    await write(dir, "package.json", JSON.stringify({ dependencies: { "@sentry/node": "^7", "prom-client": "^15" } }));
    await write(dir, "Dockerfile", "FROM node:20\n");
    await write(dir, "k8s/deployment.yaml", "kind: Deployment\n");
    await write(dir, "firestore.rules", "rules_version = '2';\n");
    await write(
      dir,
      "docs/adr/0001-use-postgres.md",
      "# Use PostgreSQL\n\n## Decision\n\nUse PostgreSQL for storage.\n",
    );

    const result = await scanEvidence(dir);
    const ids = result.suggestions.map((suggestion) => suggestion.id);
    expect(ids).toContain("ops-env");
    expect(ids).toContain("sec-auth");
    expect(ids).toContain("ops-observability");
    expect(result.decisionCandidates.length).toBeGreaterThan(0);
    expect(result.decisionCandidates[0].from).toBe("docs/adr/0001-use-postgres.md");
    expect(result.decisionCandidates[0].what).toContain("PostgreSQL");

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("ORM and infrastructure extractors", () => {
  it("detects Drizzle, SQLAlchemy, and ActiveRecord schemas", async () => {
    const drizzle = await tempRoot("archwright-evidence-drizzle-");
    await write(drizzle, "drizzle.config.ts", "export default {};\n");
    await write(
      drizzle,
      "src/db/schema.ts",
      "import { pgTable } from 'drizzle-orm/pg-core';\nexport const users = pgTable('users', {});\n",
    );
    const drizzleIds = (await scanEvidence(drizzle)).suggestions.map((suggestion) => suggestion.id);
    expect(drizzleIds).toContain("data-entities");
    await fs.rm(drizzle, { recursive: true, force: true });

    const sqlalchemy = await tempRoot("archwright-evidence-sqlalchemy-");
    await write(
      sqlalchemy,
      "app/models.py",
      "from sqlalchemy.orm import declarative_base\nBase = declarative_base()\n",
    );
    const pyIds = (await scanEvidence(sqlalchemy)).suggestions.map((suggestion) => suggestion.id);
    expect(pyIds).toContain("data-entities");
    await fs.rm(sqlalchemy, { recursive: true, force: true });

    const activeRecord = await tempRoot("archwright-evidence-activerecord-");
    await write(activeRecord, "db/schema.rb", "ActiveRecord::Schema.define {}\n");
    await write(activeRecord, "app/models/user.rb", "class User < ApplicationRecord; end\n");
    await write(activeRecord, "db/migrate/001_init.rb", "class Init < ActiveRecord::Migration; end\n");
    const rbIds = (await scanEvidence(activeRecord)).suggestions.map((suggestion) => suggestion.id);
    expect(rbIds).toContain("data-entities");
    expect(rbIds).toContain("data-integrity");
    await fs.rm(activeRecord, { recursive: true, force: true });
  });

  it("detects Firebase storage/indexes and Pulumi/CloudFormation", async () => {
    const firebase = await tempRoot("archwright-evidence-firebase-");
    await write(firebase, "firebase.json", "{}\n");
    await write(firebase, "storage.rules", "rules_version = '2';\n");
    await write(firebase, "firestore.indexes.json", '{ "indexes": [] }\n');
    const firebaseIds = (await scanEvidence(firebase)).suggestions.map((suggestion) => suggestion.id);
    expect(firebaseIds).toContain("sec-auth");
    expect(firebaseIds).toContain("data-entities");
    expect(firebaseIds).toContain("ops-env");
    await fs.rm(firebase, { recursive: true, force: true });

    const iac = await tempRoot("archwright-evidence-iac-");
    await write(iac, "Pulumi.yaml", "name: app\nruntime: nodejs\n");
    await write(iac, "infra/template.yaml", "AWSTemplateFormatVersion: '2010-09-09'\nResources: {}\n");
    const iacIds = (await scanEvidence(iac)).suggestions.map((suggestion) => suggestion.id);
    expect(iacIds).toContain("ops-env");
    await fs.rm(iac, { recursive: true, force: true });
  });
});

describe("next step guidance", () => {
  it("recommends confirming suggested answers", async () => {
    const dir = await tempRoot("archwright-next-confirm-");
    const spec = emptySpec();
    applySuggestions(spec, [
      { id: "product-scope", answer: "Suggested scope", source: "README.md", confidence: "high" },
    ]);
    await saveSpec(dir, spec);

    const step = await nextStep(dir);
    expect(step.stage).toBe("confirm");
    expect(step.tool).toBe("archwright_confirm");
    expect(step.suggested?.some((item) => item.id === "product-scope")).toBe(true);

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("recommends scanning when a repo has signals but no evidence", async () => {
    const dir = await tempRoot("archwright-next-scan-");
    await write(dir, "package.json", "{}");
    const spec = emptySpec();
    await saveSpec(dir, spec);

    const step = await nextStep(dir);
    expect(step.stage).toBe("scan");
    expect(step.tool).toBe("archwright_scan");

    await fs.rm(dir, { recursive: true, force: true });
  });
});
