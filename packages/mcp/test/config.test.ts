import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  docAuthorityFor,
  docPathsFor,
  normalizeConformancePacks,
  normalizeConfig,
  normalizeDocPaths,
  normalizeGenerateMode,
  normalizeManaged,
} from "../src/engine/paths.js";
import { loadConfig, migrateSpec, saveConfig } from "../src/engine/spec.js";
import type { ArchwrightConfig, AreaId } from "../src/types.js";

async function tempRoot(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe("generate mode", () => {
  it("accepts known modes and falls back to write for unknown values", () => {
    expect(normalizeGenerateMode("suggest")).toBe("suggest");
    expect(normalizeGenerateMode("diff")).toBe("diff");
    expect(normalizeGenerateMode("write")).toBe("write");
    expect(normalizeGenerateMode("nope")).toBe("write");
    expect(normalizeGenerateMode(undefined)).toBe("write");
  });
});

describe("doc paths and authority", () => {
  it("keeps valid areas, unifies separators, and drops unsafe paths", () => {
    const input = {
      architecture: ["ARCHITECTURE.md", "docs\\adr\\*", "../escape.md", "/abs.md", "docs/adr/*"],
      security: ["SECURITY.md", "SECURITY.md"],
    } as Partial<Record<AreaId, string[]>>;
    const result = normalizeDocPaths(input);
    expect(result?.architecture).toEqual(["ARCHITECTURE.md", "docs/adr/*"]);
    expect(result?.security).toEqual(["SECURITY.md"]);
  });

  it("ignores unknown area keys", () => {
    const input = { architecture: ["ARCHITECTURE.md"], unknown: ["x.md"] } as unknown as Partial<
      Record<AreaId, string[]>
    >;
    const result = normalizeDocPaths(input);
    expect(result).toEqual({ architecture: ["ARCHITECTURE.md"] });
    expect((result as Record<string, unknown>).unknown).toBeUndefined();
  });

  it("returns undefined when nothing usable remains", () => {
    expect(normalizeDocPaths({})).toBeUndefined();
    expect(normalizeDocPaths({ architecture: ["../x", ""] })).toBeUndefined();
  });

  it("keeps only valid authorities", () => {
    expect(normalizeManaged({ architecture: "external", security: "bogus" as never })).toEqual({
      architecture: "external",
    });
    expect(normalizeManaged({})).toBeUndefined();
  });

  it("falls back to managed docs and the default path", () => {
    const config: ArchwrightConfig = {};
    expect(docAuthorityFor(config, "architecture")).toBe("managed");
    expect(docPathsFor(config, "architecture")).toEqual(["docs/architecture.md"]);

    const custom: ArchwrightConfig = {
      docsDir: "spec",
      docPaths: { architecture: ["ARCHITECTURE.md"] },
      managed: { architecture: "external" },
    };
    expect(docAuthorityFor(custom, "architecture")).toBe("external");
    expect(docPathsFor(custom, "architecture")).toEqual(["ARCHITECTURE.md"]);
    expect(docPathsFor(custom, "security")).toEqual(["spec/security.md"]);
  });
});

describe("config normalization", () => {
  it("clamps numeric fields and preserves valid paths", () => {
    const config = normalizeConfig({
      confidenceThreshold: 150,
      minAnswerLength: 0,
      backupRetention: 0,
      docsDir: "   ",
      agentsFile: "/abs/CHARTER.md",
      generateMode: "suggest",
      docPaths: { architecture: ["ARCHITECTURE.md"] },
      managed: { architecture: "external" },
    });
    expect(config.confidenceThreshold).toBe(100);
    expect(config.minAnswerLength).toBe(1);
    expect(config.backupRetention).toBe(1);
    expect(config.docsDir).toBe("docs");
    expect(config.agentsFile).toBe("AGENTS.md");
    expect(config.generateMode).toBe("suggest");
    expect(config.docPaths).toEqual({ architecture: ["ARCHITECTURE.md"] });
    expect(config.managed).toEqual({ architecture: "external" });
  });

  it("drops an invalid generate mode instead of forcing write", () => {
    const config = normalizeConfig({ generateMode: "sugest" as never });
    expect(config.generateMode).toBeUndefined();
  });

  it("leaves an empty config empty (no injected defaults)", () => {
    expect(normalizeConfig({})).toEqual({});
  });

  it("normalizes conformance packs", () => {
    expect(normalizeConformancePacks([" React-TS ", "react-ts", "", "android-firebase"])).toEqual([
      "react-ts",
      "android-firebase",
    ]);
    expect(normalizeConformancePacks([])).toBeUndefined();
    expect(normalizeConfig({ conformancePacks: [" React-TS "] }).conformancePacks).toEqual(["react-ts"]);
  });

  it("clamps the scan cap and drops invalid values", () => {
    expect(normalizeConfig({ maxScanFiles: 50 }).maxScanFiles).toBe(100);
    expect(normalizeConfig({ maxScanFiles: 2_000_000 }).maxScanFiles).toBe(1_000_000);
    expect(normalizeConfig({ maxScanFiles: "big" as never }).maxScanFiles).toBeUndefined();
    expect(normalizeConfig({}).maxScanFiles).toBeUndefined();
  });
});

describe("config load and save", () => {
  it("returns an empty config when no file exists", async () => {
    const dir = await tempRoot("archwright-config-");
    expect(await loadConfig(dir)).toEqual({});
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("normalizes on save and load", async () => {
    const dir = await tempRoot("archwright-config-");
    await saveConfig(dir, {
      confidenceThreshold: 150,
      generateMode: "diff",
      docPaths: { architecture: ["ARCHITECTURE.md"] },
    });
    const loaded = await loadConfig(dir);
    expect(loaded.confidenceThreshold).toBe(100);
    expect(loaded.generateMode).toBe("diff");
    expect(loaded.docPaths).toEqual({ architecture: ["ARCHITECTURE.md"] });
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("normalizes a legacy config file on read", async () => {
    const dir = await tempRoot("archwright-config-");
    await fs.mkdir(path.join(dir, ".archwright"), { recursive: true });
    await fs.writeFile(
      path.join(dir, ".archwright", "config.json"),
      JSON.stringify({ confidenceThreshold: 10 }),
      "utf8",
    );
    const loaded = await loadConfig(dir);
    expect(loaded.confidenceThreshold).toBe(50);
    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("spec migration scaffolding", () => {
  it("fills legacy fields on load and upgrades v1 to v2", () => {
    const spec = migrateSpec({ version: 1 } as never);
    expect(spec.version).toBe(2);
    expect(spec.features).toEqual([]);
    expect(spec.decisions).toEqual([]);
    expect(spec.memory).toEqual([]);
    expect(spec.generatedHash).toBeNull();
  });
});
