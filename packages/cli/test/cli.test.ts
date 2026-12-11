import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  emptySpec,
  enforce,
  evidencePath,
  conformanceBaselinePath,
  generate,
  importCharter,
  loadSpec,
  runConformance,
  saveSpec,
} from "archwright-mcp";
import type { AreaId } from "archwright-mcp";
import {
  buildStatus,
  exportCharter,
  formatConformance,
  formatDoctor,
  formatEnforce,
  listCharters,
  runDoctor,
} from "../src/commands.js";
import { runWizard } from "../src/wizard.js";

function answerAll(spec: ReturnType<typeof emptySpec>): void {
  for (const area of Object.keys(spec.areas) as AreaId[]) {
    for (const item of spec.areas[area].checklist) {
      item.status = "answered";
      item.answer = "answer";
    }
  }
}

function scriptedIO(answers: string[]): {
  io: { ask: (p: string) => Promise<string>; say: (m: string) => void };
  said: string[];
} {
  let i = 0;
  const said: string[] = [];
  return {
    said,
    io: {
      ask: async () => answers[i++] ?? "done",
      say: (message: string) => said.push(message),
    },
  };
}

describe("cli status and doctor", () => {
  it("reports confidence and a healthy charter", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-cli-"));
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "CLI Test";
    await saveSpec(dir, spec);
    await generate(spec, dir);

    const status = await buildStatus(dir);
    expect(status).toContain("Confidence: 100%");
    expect(status).toContain("Next: validate");

    const doctor = await runDoctor(dir);
    expect(doctor.ok).toBe(true);
    expect(formatDoctor(doctor)).toContain("[ok] Charter validates");

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("reports optional hardening artifacts", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-cli-doctor-"));
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Doctor";
    await saveSpec(dir, spec);
    await generate(spec, dir);
    await fs.writeFile(evidencePath(dir), JSON.stringify({ suggestions: [] }), "utf8");
    await fs.writeFile(conformanceBaselinePath(dir), JSON.stringify({ version: 1, checks: [] }), "utf8");

    const text = formatDoctor(await runDoctor(dir));
    expect(text).toContain("Memory");
    expect(text).toContain("Evidence scan");
    expect(text).toContain("Conformance baseline");
    expect(text).toContain("Config schema");

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("flags a missing charter", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-cli-"));
    const doctor = await runDoctor(dir);
    expect(doctor.ok).toBe(false);
    expect(formatDoctor(doctor)).toContain("[!!] Spec present");
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("exports a bundle that can be imported into another root", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-cli-export-"));
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Round Trip";
    await saveSpec(dir, spec);
    await generate(spec, dir);

    const bundle = path.join(dir, "bundle");
    const exported = await exportCharter(dir, bundle);
    expect(exported.files).toContain(".archwright/spec.json");

    const target = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-cli-import-"));
    const result = await importCharter(target, { from: bundle, apply: true });
    expect(result.applied).toBe(true);
    const restored = await loadSpec(target);
    expect(restored?.project.name).toBe("Round Trip");
    await fs.access(path.join(target, "AGENTS.md"));

    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(target, { recursive: true, force: true });
  });

  it("exports and lists charters", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-cli-"));
    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "CLI Export";
    await saveSpec(dir, spec);
    await generate(spec, dir);

    const out = path.join(dir, "exported");
    const exported = await exportCharter(dir, out);
    expect(exported.files).toContain("AGENTS.md");
    expect(exported.files).toContain("index.md");
    await fs.access(path.join(out, "AGENTS.md"));
    await fs.access(path.join(out, "index.md"));

    const list = await listCharters(dir);
    expect(list).toContain("CLI Export");

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("cli conformance", () => {
  it("formats failing conformance checks", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-cli-check-"));
    await fs.mkdir(path.join(dir, "src"), { recursive: true });
    await fs.writeFile(path.join(dir, "src", "config.ts"), 'export const key = "AKIAABCDEFGHIJKLMNOP";\n', "utf8");

    const report = await runConformance(dir);
    expect(report.ok).toBe(false);

    const text = formatConformance(report);
    expect(text).toContain("[!!] secret-scan");
    expect(text).toContain("Conformance failed.");

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("cli enforce", () => {
  it("formats a preview without writing", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-cli-enforce-"));

    const result = await enforce(dir);
    const text = formatEnforce(result);
    expect(text).toContain("[create] scripts/archwright-check.mjs");
    expect(text).toContain("Preview only");
    await expect(fs.access(path.join(dir, "scripts", "archwright-check.mjs"))).rejects.toBeTruthy();

    await fs.rm(dir, { recursive: true, force: true });
  });
});

describe("cli wizard", () => {
  it("records project details and saves without generating", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-wizard-"));
    const { io, said } = scriptedIO([
      "My Tool",
      "library",
      "A CLI utility",
      "Developers, Maintainers",
      "100 users",
      "Mobile app",
      "done",
      "n",
    ]);

    const result = await runWizard(dir, io, { yes: false });
    expect(result.generated).toBe(false);

    const spec = await loadSpec(dir);
    expect(spec?.project.name).toBe("My Tool");
    expect(spec?.project.type).toBe("library");
    expect(spec?.project.users).toEqual(["Developers", "Maintainers"]);
    expect(said.join("\n")).toContain("Proposal:");

    await fs.rm(dir, { recursive: true, force: true });
  });

  it("generates when --yes is set", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-wizard-"));
    const { io } = scriptedIO(["Forced", "web-app", "A small app", "Users", "10", "", "done"]);

    const result = await runWizard(dir, io, { yes: true });
    expect(result.generated).toBe(true);
    await fs.access(path.join(dir, "AGENTS.md"));
    await fs.access(path.join(dir, ".archwright", "spec.json"));

    await fs.rm(dir, { recursive: true, force: true });
  });
});
