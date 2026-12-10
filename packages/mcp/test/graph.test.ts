import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec, saveConfig } from "../src/engine/spec.js";
import { generate } from "../src/engine/generate.js";
import { validate } from "../src/engine/validate.js";
import { readSetForTask } from "../src/engine/context.js";
import { buildGraph } from "../src/templates/docs.js";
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

describe("graph paths", () => {
  it("uses configured doc paths and defaults the rest", () => {
    const graph = buildGraph({ docPaths: { architecture: ["ARCHITECTURE.md", "docs/adr/*"] } });
    expect(graph.nodes.architecture.path).toBe("ARCHITECTURE.md");
    expect(graph.nodes.architecture.paths).toEqual(["ARCHITECTURE.md", "docs/adr/*"]);
    expect(graph.nodes.security.path).toBe("docs/security.md");
    expect(graph.nodes.security.paths).toEqual(["docs/security.md"]);
  });
});

describe("context paths", () => {
  it("returns the files backing each matched node", () => {
    const graph = buildGraph({ docPaths: { security: ["SECURITY.md"] } });
    const res = readSetForTask(graph, "fix the auth login endpoint");
    expect(res.nodes).toContain("security");
    expect(res.paths.security).toEqual(["SECURITY.md"]);
    expect(res.paths.architecture).toEqual(["docs/architecture.md"]);
  });
});

describe("validate with external docs", () => {
  it("accepts an external doc without archwright front-matter", async () => {
    const dir = await tempRoot("archwright-graph-ext-");
    await fs.writeFile(path.join(dir, "ARCHITECTURE.md"), "# Architecture\n\nNo front matter.\n", "utf8");
    await saveConfig(dir, {
      docPaths: { architecture: ["ARCHITECTURE.md"] },
      managed: { architecture: "external" },
    });

    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "External";
    await generate(spec, dir, { mode: "write" });

    const result = await validate(dir);
    expect(result.ok).toBe(true);

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("still requires front-matter for managed docs", async () => {
    const dir = await tempRoot("archwright-graph-managed-");
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Managed";
    await generate(spec, dir, { mode: "write" });
    await fs.writeFile(path.join(dir, "docs", "architecture.md"), "# Architecture\n", "utf8");

    const result = await validate(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/front-matter/);

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("errors when a configured external doc is missing", async () => {
    const dir = await tempRoot("archwright-graph-missing-");
    await saveConfig(dir, {
      docPaths: { architecture: ["MISSING.md"] },
      managed: { architecture: "external" },
    });

    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Missing";
    await generate(spec, dir, { mode: "write" });

    const result = await validate(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("MISSING.md");

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("external docs are never written", () => {
  it("leaves an external doc at the default path untouched", async () => {
    const dir = await tempRoot("archwright-graph-nooverwrite-");
    await fs.mkdir(path.join(dir, "docs"), { recursive: true });
    const original = "# Architecture\n\nUser-owned.\n";
    await fs.writeFile(path.join(dir, "docs", "architecture.md"), original, "utf8");
    await saveConfig(dir, { managed: { architecture: "external" } });

    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "NoOverwrite";
    await generate(spec, dir, { mode: "write" });

    const after = await fs.readFile(path.join(dir, "docs", "architecture.md"), "utf8");
    expect(after).toBe(original);

    await fs.rm(dir, { recursive: true, force: true });
  });
});
