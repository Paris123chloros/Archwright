import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec, saveConfig } from "../src/engine/spec.js";
import { generate } from "../src/engine/generate.js";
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

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

describe("generate modes", () => {
  it("suggest plans files without writing or mutating the spec", async () => {
    const dir = await tempRoot("archwright-mode-suggest-");
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Suggest";

    const result = await generate(spec, dir, { mode: "suggest" });
    expect(result.mode).toBe("suggest");
    expect(result.dryRun).toBe(true);
    expect(result.files).toContain("AGENTS.md");
    expect(await exists(path.join(dir, "AGENTS.md"))).toBe(false);
    expect(spec.generatedAt).toBeNull();

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("diff includes previous content for updates and does not write", async () => {
    const dir = await tempRoot("archwright-mode-diff-");
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Diff";
    await generate(spec, dir, { mode: "write" });
    await fs.appendFile(path.join(dir, "AGENTS.md"), "\nHAND EDIT\n", "utf8");

    const result = await generate(spec, dir, { mode: "diff" });
    const entry = result.plan.find((planned) => planned.path === "AGENTS.md");
    expect(entry?.status).toBe("update");
    expect(entry?.previous).toContain("HAND EDIT");
    const onDisk = await fs.readFile(path.join(dir, "AGENTS.md"), "utf8");
    expect(onDisk).toContain("HAND EDIT");

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("write creates files and records generation metadata", async () => {
    const dir = await tempRoot("archwright-mode-write-");
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Write";

    const result = await generate(spec, dir, { mode: "write" });
    expect(result.mode).toBe("write");
    expect(result.dryRun).toBe(false);
    expect(await exists(path.join(dir, "AGENTS.md"))).toBe(true);
    expect(spec.generatedAt).not.toBeNull();

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("allows suggest and diff below the threshold but blocks write", async () => {
    const dir = await tempRoot("archwright-mode-threshold-");
    const spec = emptySpec();

    await expect(generate(spec, dir, { mode: "suggest" })).resolves.toBeTruthy();
    await expect(generate(spec, dir, { mode: "diff" })).resolves.toBeTruthy();
    await expect(generate(spec, dir, { mode: "write" })).rejects.toThrow(/below/);
    await expect(generate(spec, dir, { mode: "write", force: true, ack: true })).resolves.toBeTruthy();

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("keeps dryRun as an alias for suggest", async () => {
    const dir = await tempRoot("archwright-mode-dryrun-");
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Dry";

    const result = await generate(spec, dir, { dryRun: true });
    expect(result.mode).toBe("suggest");
    expect(result.dryRun).toBe(true);
    expect(await exists(path.join(dir, "AGENTS.md"))).toBe(false);

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("configured default mode", () => {
  it("uses config.generateMode when no explicit mode is given", async () => {
    const dir = await tempRoot("archwright-mode-config-");
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Configured";
    await saveConfig(dir, { generateMode: "suggest" });

    const result = await generate(spec, dir);
    expect(result.mode).toBe("suggest");
    expect(await exists(path.join(dir, "AGENTS.md"))).toBe(false);

    await fs.rm(dir, { recursive: true, force: true });
  });
});
