import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec, generate, loadSpec, saveSpec } from "archwright-mcp";
import type { AreaId } from "archwright-mcp";
import { buildStatus, exportCharter, formatDoctor, listCharters, runDoctor } from "../src/commands.js";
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

  it("flags a missing charter", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "archwright-cli-"));
    const doctor = await runDoctor(dir);
    expect(doctor.ok).toBe(false);
    expect(formatDoctor(doctor)).toContain("[!!] Spec present");
    await fs.rm(dir, { recursive: true, force: true });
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
