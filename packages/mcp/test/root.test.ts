import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectProjectRoot, resolveRoot, setMcpRoot } from "../src/engine/root.js";

describe("root detection", () => {
  it("finds the nearest ancestor containing a marker", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-root-"));
    const nested = path.join(dir, "a", "b");
    await fs.mkdir(nested, { recursive: true });
    await fs.writeFile(path.join(dir, ".git"), "");
    expect(detectProjectRoot(nested)).toBe(dir);
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("root precedence", () => {
  it("prefers explicit root, then env, then MCP roots", () => {
    const previous = process.env.ARCHWRIGHT_ROOT;
    delete process.env.ARCHWRIGHT_ROOT;

    const mcp = path.join(os.tmpdir(), "archwright-mcp-root");
    const env = path.join(os.tmpdir(), "archwright-env-root");
    const override = path.join(os.tmpdir(), "archwright-override-root");
    try {
      setMcpRoot(mcp);
      expect(resolveRoot()).toBe(path.resolve(mcp));

      process.env.ARCHWRIGHT_ROOT = env;
      expect(resolveRoot()).toBe(path.resolve(env));
      expect(resolveRoot(override)).toBe(path.resolve(override));
    } finally {
      setMcpRoot(null);
      if (previous === undefined) delete process.env.ARCHWRIGHT_ROOT;
      else process.env.ARCHWRIGHT_ROOT = previous;
    }
  });
});
