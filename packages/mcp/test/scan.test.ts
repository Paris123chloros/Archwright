import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { audit, consolidate } from "../src/engine/audit.js";
import { walkRepository } from "../src/engine/scan.js";

async function tempRoot(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function write(dir: string, rel: string, content: string): Promise<void> {
  const full = path.join(dir, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, "utf8");
}

describe("ignore-aware walk", () => {
  it("skips generated dirs and ignore-file matches", async () => {
    const dir = await tempRoot("archwright-scan-");
    await write(dir, "keep.ts", "x");
    await write(dir, "debug.log", "x");
    await write(dir, "build/out.js", "x");
    await write(dir, "node_modules/pkg/index.js", "x");
    await write(dir, ".git/config", "x");
    await write(dir, "tmp/cache.bin", "x");
    await write(dir, ".gitignore", "*.log\ntmp/\n");

    const { files, truncated } = await walkRepository(dir);
    expect(files).toContain("keep.ts");
    expect(files).not.toContain("debug.log");
    expect(files).not.toContain("build/out.js");
    expect(files).not.toContain("node_modules/pkg/index.js");
    expect(files).not.toContain(".git/config");
    expect(files).not.toContain("tmp/cache.bin");
    expect(truncated).toBe(false);

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("honors dockerignore and gitignore negation", async () => {
    const dir = await tempRoot("archwright-scan-");
    await write(dir, "keep.log", "x");
    await write(dir, "skip.log", "x");
    await write(dir, "secret.env", "x");
    await write(dir, ".dockerignore", "*.env\n");
    await write(dir, ".gitignore", "*.log\n!keep.log\n");

    const { files } = await walkRepository(dir);
    expect(files).toContain("keep.log");
    expect(files).not.toContain("skip.log");
    expect(files).not.toContain("secret.env");

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("truncates at the file cap", async () => {
    const dir = await tempRoot("archwright-scan-");
    for (let i = 0; i < 5; i++) await write(dir, `f${i}.txt`, "x");

    const { files, truncated } = await walkRepository(dir, { maxFiles: 2 });
    expect(files).toHaveLength(2);
    expect(truncated).toBe(true);

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("consolidate safety", () => {
  it("is report-only by default and protects community docs", async () => {
    const dir = await tempRoot("archwright-consolidate-");
    await write(dir, "README.md", "# Readme\n");
    await write(dir, "notes.md", "# Notes\n");
    await write(dir, "docs/extra.md", "# Extra\n");

    const report = await audit(dir);
    const result = await consolidate(dir, report);
    expect(result.applied).toBe(false);
    expect(result.proposed).toContain("notes.md");
    expect(result.proposed).toContain("docs/extra.md");
    expect(result.skipped).toContain("README.md");
    await fs.access(path.join(dir, "notes.md"));
    await fs.access(path.join(dir, "README.md"));

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("moves non-protected docs only when apply is true", async () => {
    const dir = await tempRoot("archwright-consolidate-");
    await write(dir, "README.md", "# Readme\n");
    await write(dir, "notes.md", "# Notes\n");

    const report = await audit(dir);
    const result = await consolidate(dir, report, { apply: true });
    expect(result.applied).toBe(true);
    expect(result.moved.length).toBeGreaterThan(0);
    await fs.access(path.join(dir, "README.md"));
    await expect(fs.access(path.join(dir, "notes.md"))).rejects.toBeTruthy();
    await fs.access(path.join(dir, "docs", "archive", "notes.md"));

    await fs.rm(dir, { recursive: true, force: true });
  });
});
