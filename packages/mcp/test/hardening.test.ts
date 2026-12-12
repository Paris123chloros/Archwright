import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { aggregateCharters } from "../src/engine/aggregate.js";
import { importCharter } from "../src/engine/import.js";
import { runConformance } from "../src/engine/conformance.js";
import { appendDecisions, preserveDecisions } from "../src/engine/decisions.js";
import { emptySpec, loadSpec, saveConfig, saveSpec } from "../src/engine/spec.js";
import { CONFIG_VERSION, normalizeConfig } from "../src/engine/paths.js";
import type { Decision, Spec } from "../src/types.js";

async function tempRoot(prefix = "archwright-harden-"): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content, "utf8");
}

async function read(root: string, rel: string): Promise<string> {
  return fs.readFile(path.join(root, rel), "utf8");
}

async function exists(root: string, rel: string): Promise<boolean> {
  try {
    await fs.access(path.join(root, rel));
    return true;
  } catch {
    return false;
  }
}

function qualification(id: string): Spec["memory"][number] {
  return {
    id,
    kind: "qualification",
    text: "API rate limit verified",
    tags: [],
    source: "test",
    date: "2026-12-11",
    status: "qualified",
  };
}

describe("multi-charter aggregation", () => {
  it("summarizes every charter under a root deterministically", async () => {
    const root = await tempRoot();

    const alpha = emptySpec();
    alpha.project.name = "Alpha";
    alpha.decisions.push({
      id: "D1",
      date: "2026-12-11",
      area: "architecture",
      what: "Use a queue",
      why: "Decouple work",
    });
    alpha.memory.push(qualification("q1"));
    await saveSpec(path.join(root, "packages", "alpha"), alpha);

    const beta = emptySpec();
    beta.project.name = "Beta";
    await saveSpec(path.join(root, "packages", "beta"), beta);

    const report = await aggregateCharters(root);
    expect(report.totals.charters).toBe(2);
    expect(report.charters.map((charter) => charter.name).sort()).toEqual(["Alpha", "Beta"]);
    expect(report.totals.decisions).toBe(1);
    expect(report.totals.memory).toBe(1);
    expect(report.totals.qualifications).toBe(1);
    expect(report.notes.join(" ")).toContain("monorepo");

    await fs.rm(root, { recursive: true, force: true });
  });

  it("reports no charters without throwing", async () => {
    const root = await tempRoot();
    const report = await aggregateCharters(root);
    expect(report.totals.charters).toBe(0);
    expect(report.totals.confidence).toBe(0);
    expect(report.notes[0]).toContain("No Archwright charters");
    await fs.rm(root, { recursive: true, force: true });
  });
});

describe("charter import", () => {
  async function sourceCharter(): Promise<{ dir: string; spec: Spec }> {
    const dir = await tempRoot("archwright-import-src-");
    const spec = emptySpec();
    spec.project.name = "Imported";
    await saveSpec(dir, spec);
    await write(
      dir,
      ".archwright/graph.json",
      JSON.stringify(
        {
          version: 1,
          root: "AGENTS.md",
          decisions: "docs/decisions.md",
          nodes: { product: { path: "docs/product.md", paths: ["docs/product.md"] } },
        },
        null,
        2,
      ),
    );
    await write(dir, "AGENTS.md", "# Imported charter\n");
    await write(dir, "docs/product.md", "# Imported product\n");
    await write(dir, "docs/decisions.md", "# Imported decisions\n");
    return { dir, spec };
  }

  it("previews without writing and never overwrites project docs", async () => {
    const { dir: from } = await sourceCharter();
    const root = await tempRoot("archwright-import-dst-");
    await saveSpec(root, emptySpec());
    await write(root, "docs/product.md", "# Local product\n");

    const result = await importCharter(root, { from });
    expect(result.applied).toBe(false);
    const byPath = new Map(result.files.map((file) => [file.path, file.status]));
    expect(byPath.get(".archwright/spec.json")).toBe("update");
    expect(byPath.get("AGENTS.md")).toBe("create");
    expect(byPath.get("docs/product.md")).toBe("skipped");
    expect(await read(root, "docs/product.md")).toBe("# Local product\n");
    expect(await exists(root, "AGENTS.md")).toBe(false);

    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(from, { recursive: true, force: true });
  });

  it("applies control files with a backup and leaves existing docs alone", async () => {
    const { dir: from, spec: sourceSpec } = await sourceCharter();
    const root = await tempRoot("archwright-import-dst-");
    const local = emptySpec();
    local.project.name = "Local";
    await saveSpec(root, local);
    await write(root, "docs/product.md", "# Local product\n");

    const result = await importCharter(root, { from, apply: true });
    expect(result.applied).toBe(true);
    expect(result.backups.length).toBeGreaterThan(0);

    const imported = await loadSpec(root);
    expect(imported?.project.name).toBe("Imported");
    expect(imported?.generatedHash).toBe(sourceSpec.generatedHash);
    expect(await read(root, "AGENTS.md")).toBe("# Imported charter\n");
    expect(await read(root, "docs/product.md")).toBe("# Local product\n");
    expect(await read(root, result.backups[0])).toContain('"name": "Local"');

    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(from, { recursive: true, force: true });
  });

  it("rejects a source without a charter and a same-root import", async () => {
    const empty = await tempRoot("archwright-import-empty-");
    const root = await tempRoot("archwright-import-dst-");
    await expect(importCharter(root, { from: empty })).rejects.toThrow(/No Archwright spec/);
    await saveSpec(root, emptySpec());
    await expect(importCharter(root, { from: root })).rejects.toThrow(/same/);
    await fs.rm(empty, { recursive: true, force: true });
    await fs.rm(root, { recursive: true, force: true });
  });
});

describe("scan bounds", () => {
  it("honors the configured maxScanFiles cap", async () => {
    const root = await tempRoot();
    for (let i = 0; i < 150; i++) await write(root, `src/f${i}.ts`, "export {};\n");
    await saveConfig(root, { maxScanFiles: 100 });

    const report = await runConformance(root);
    expect(report.facts.fileCount).toBe(100);
    expect(report.facts.truncated).toBe(true);

    await fs.rm(root, { recursive: true, force: true });
  });
});

describe("decision preservation", () => {
  it("keeps runtime decisions and skips canonical duplicates", () => {
    const spec = emptySpec();
    appendDecisions(spec, [{ area: "architecture", what: "Canonical", why: "x" }]);

    const previous: Decision[] = [
      { id: "D2", date: "2026-12-11", area: "security", what: "Runtime", why: "y" },
      { id: "D1", date: "2026-12-10", area: "architecture", what: "Canonical", why: "dupe" },
      { id: "D1", date: "2026-12-11", area: "product", what: "Another runtime", why: "z" },
    ];

    const kept = preserveDecisions(spec, previous, new Set(["Canonical"]));
    expect(kept.map((decision) => decision.id)).toEqual(["D2", "D3"]);
    expect(spec.decisions.map((decision) => decision.what)).toEqual(["Canonical", "Runtime", "Another runtime"]);
  });
});

describe("config schema", () => {
  it("keeps a valid schema version and drops invalid ones", () => {
    expect(CONFIG_VERSION).toBe(1);
    expect(normalizeConfig({ configVersion: 1 }).configVersion).toBe(1);
    expect(normalizeConfig({ configVersion: 0 }).configVersion).toBeUndefined();
    expect(normalizeConfig({ configVersion: 1.5 as never }).configVersion).toBeUndefined();
    expect(normalizeConfig({}).configVersion).toBeUndefined();
  });
});
