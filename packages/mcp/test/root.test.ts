import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectProjectRoot } from "../src/engine/root.js";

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
