import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { dispatch, PROMPTS, promptText, TOOLS } from "../src/server.js";
import { loadConfig } from "../src/engine/spec.js";

async function tempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "archwright-server-"));
}

describe("server tool surface", () => {
  it("exposes the full tool list with object schemas", () => {
    const names = TOOLS.map((tool) => tool.name);
    expect(names).toContain("archwright_init");
    expect(names).toContain("archwright_next");
    expect(names).toContain("archwright_sync");
    expect(names).toContain("archwright_config");
    expect(names).toContain("archwright_scan");
    expect(names).toContain("archwright_confirm");
    expect(names).toContain("archwright_remember");
    expect(names).toContain("archwright_recall");
    expect(names).toContain("archwright_conformance");
    expect(names).toContain("archwright_enforce");
    expect(names).toContain("archwright_overview");
    expect(names).toHaveLength(23);
    for (const tool of TOOLS) {
      expect(tool.inputSchema.type).toBe("object");
      expect(typeof tool.description).toBe("string");
    }
  });

  it("rejects unknown tools", async () => {
    const root = await tempRoot();
    await expect(dispatch("archwright_nope", { root })).rejects.toThrow(/Unknown tool/);
    await fs.rm(root, { recursive: true, force: true });
  });

  it("exposes the playbook prompts", () => {
    expect(PROMPTS.map((prompt) => prompt.name)).toEqual(["init", "adopt", "feature"]);
    expect(promptText("init")).toContain("greenfield intake playbook");
    expect(promptText("adopt")).toContain("adoption playbook");
    expect(promptText("feature")).toContain("feature intake playbook");
    expect(promptText("missing")).toBeNull();
  });
});

describe("server end-to-end flow", () => {
  it("runs init -> answer -> generate -> sync -> feature -> decision -> status", async () => {
    const root = await tempRoot();

    const init = (await dispatch("archwright_init", { mode: "new", root })) as { created: boolean };
    expect(init.created).toBe(true);

    await dispatch("archwright_update_project", {
      root,
      project: {
        name: "Integration App",
        type: "web-app",
        description: "A web app where users store profiles in PostgreSQL and pay for plans.",
        users: ["Customer"],
        scale: "First 1,000 users",
        nonGoals: ["No mobile app"],
      },
      stack: {
        frontend: ["React"],
        backend: ["Node.js"],
        database: ["PostgreSQL"],
        infra: ["Fly.io"],
      },
      compliance: ["OWASP-Top10", "GDPR"],
      team: { size: 3, reviewModel: "one reviewer" },
    });

    const batch = (await dispatch("archwright_questions", { root, limit: 100 })) as {
      questions: { items: { id: string }[] }[];
    };
    const ids = batch.questions.flatMap((group) => group.items.map((item) => item.id));
    expect(ids.length).toBeGreaterThan(0);

    await dispatch("archwright_record_answers", {
      root,
      answers: ids.map((id) => ({ id, answer: "Confirmed by the project owner." })),
    });

    const confidence = (await dispatch("archwright_confidence", { root })) as { meetsThreshold: boolean };
    expect(confidence.meetsThreshold).toBe(true);

    const preview = (await dispatch("archwright_generate", { root, dryRun: true })) as {
      dryRun: boolean;
      plan: { path: string; status: string }[];
    };
    expect(preview.dryRun).toBe(true);
    expect(preview.plan.some((p) => p.path === "AGENTS.md" && p.status === "create")).toBe(true);

    const generated = (await dispatch("archwright_generate", { root })) as {
      validation: { ok: boolean };
    };
    expect(generated.validation.ok).toBe(true);

    const drift = (await dispatch("archwright_sync", { root })) as { stale: string[]; missing: string[] };
    expect(drift.stale).toHaveLength(0);
    expect(drift.missing).toHaveLength(0);

    const feature = (await dispatch("archwright_feature", {
      root,
      description: "Add staff login for the payments dashboard.",
      name: "Login",
      areas: ["security"],
      status: "designed",
      answers: [{ question: "Does it add auth?", answer: "Yes, staff only." }],
    })) as { feature: { areas: string[]; status: string }; recorded: { feature: { answers: unknown[] } } };
    expect(feature.feature.areas).toContain("security");
    expect(feature.recorded.feature.answers).toHaveLength(1);

    const decision = (await dispatch("archwright_apply_decisions", {
      root,
      feature: "Login",
      decisions: [{ area: "security", what: "Use MFA", why: "Reduce account takeover risk" }],
    })) as { linkedFeature: { id: string } | null };
    expect(decision.linkedFeature?.id).toBe("F1");

    const status = (await dispatch("archwright_status", { root })) as {
      features: number;
      decisions: number;
    };
    expect(status.features).toBe(1);
    expect(status.decisions).toBe(1);

    const context = (await dispatch("archwright_context", { root, task: "login is broken" })) as {
      nodes: string[];
    };
    expect(context.nodes).toContain("security");

    await fs.rm(root, { recursive: true, force: true });
  });
});

describe("generate mode dispatch", () => {
  it("advertises mode and does not write in suggest mode", async () => {
    const generateTool = TOOLS.find((tool) => tool.name === "archwright_generate");
    expect(generateTool).toBeTruthy();
    expect(JSON.stringify(generateTool?.inputSchema)).toContain('"mode"');

    const root = await tempRoot();
    await dispatch("archwright_init", { mode: "new", root });
    const batch = (await dispatch("archwright_questions", { root, limit: 100 })) as {
      questions: { items: { id: string }[] }[];
    };
    const ids = batch.questions.flatMap((group) => group.items.map((item) => item.id));
    await dispatch("archwright_record_answers", {
      root,
      answers: ids.map((id) => ({ id, answer: "Confirmed by the project owner." })),
    });

    const suggest = (await dispatch("archwright_generate", { root, mode: "suggest" })) as {
      mode: string;
      files: string[];
    };
    expect(suggest.mode).toBe("suggest");
    expect(suggest.files).toContain("AGENTS.md");
    await expect(fs.access(path.join(root, "AGENTS.md"))).rejects.toBeTruthy();

    await fs.rm(root, { recursive: true, force: true });
  });
});

describe("init prefill", () => {
  it("prefills new charters on an existing repo and defaults adopt to suggest", async () => {
    const root = await tempRoot();
    await fs.writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ name: "acme", dependencies: { react: "^18" } }),
      "utf8",
    );
    await fs.writeFile(path.join(root, "README.md"), "# Acme\n\nA web app for teams.\n", "utf8");

    const init = (await dispatch("archwright_init", { mode: "new", root })) as {
      spec: { project: { type: string }; stack: { frontend: string[] } };
      prefillApplied: { fields: string[] };
    };
    expect(init.spec.project.type).toBe("web-app");
    expect(init.spec.stack.frontend).toContain("React");
    expect(init.prefillApplied.fields).toContain("project.type");

    const adoptRoot = await tempRoot();
    await fs.writeFile(path.join(adoptRoot, "package.json"), JSON.stringify({ name: "adopt-me" }), "utf8");
    await dispatch("archwright_init", { mode: "adopt", root: adoptRoot });
    const config = await loadConfig(adoptRoot);
    expect(config.generateMode).toBe("suggest");

    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(adoptRoot, { recursive: true, force: true });
  });
});

describe("audit consolidation", () => {
  it("is report-only unless apply is set and protects community docs", async () => {
    const root = await tempRoot();
    await fs.writeFile(path.join(root, "README.md"), "# Readme\n", "utf8");
    await fs.writeFile(path.join(root, "notes.md"), "# Notes\n", "utf8");

    const reportOnly = (await dispatch("archwright_audit", { root, consolidate: true })) as {
      consolidated: { applied: boolean; proposed: string[]; skipped: string[] };
    };
    expect(reportOnly.consolidated.applied).toBe(false);
    expect(reportOnly.consolidated.proposed).toContain("notes.md");
    expect(reportOnly.consolidated.skipped).toContain("README.md");
    await fs.access(path.join(root, "notes.md"));

    const applied = (await dispatch("archwright_audit", { root, consolidate: true, apply: true })) as {
      consolidated: { applied: boolean; moved: string[] };
    };
    expect(applied.consolidated.applied).toBe(true);
    await expect(fs.access(path.join(root, "notes.md"))).rejects.toBeTruthy();
    await fs.access(path.join(root, "README.md"));

    await fs.rm(root, { recursive: true, force: true });
  });
});
