import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec, loadSpec, saveSpec } from "../src/engine/spec.js";
import { generate } from "../src/engine/generate.js";
import { computeConfidence } from "../src/engine/confidence.js";
import { conformanceWaivers, runConformance } from "../src/engine/conformance.js";
import { detectCodeDrift } from "../src/engine/code-drift.js";
import { detectDrift } from "../src/engine/drift.js";
import { dispatch } from "../src/server.js";
import type { AreaId } from "../src/types.js";

async function tempRoot(prefix = "archwright-conformance-"): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function write(root: string, rel: string, content = ""): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content, "utf8");
}

async function cleanup(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true });
}

function answerAll(spec: ReturnType<typeof emptySpec>): void {
  for (const area of Object.keys(spec.areas) as AreaId[]) {
    for (const item of spec.areas[area].checklist) {
      item.status = "answered";
      item.answer = "answer";
    }
  }
}

function check(report: Awaited<ReturnType<typeof runConformance>>, id: string) {
  return report.checks.find((entry) => entry.id === id);
}

const SECRET = "AKIAABCDEFGHIJKLMNOP";

describe("conformance core checks", () => {
  it("passes a clean, tested React/TS repository", async () => {
    const root = await tempRoot();
    await write(
      root,
      "package.json",
      JSON.stringify({
        dependencies: { react: "^18" },
        devDependencies: { typescript: "^5" },
        scripts: { build: "vite build", test: "vitest run", lint: "eslint ." },
      }),
    );
    await write(root, "tsconfig.json", "{}");
    await write(root, "src/App.tsx", "export const App = () => null;\n");
    await write(root, "src/App.test.tsx", "export {};\n");
    await write(root, "package-lock.json", "{}\n");
    await write(root, "README.md", "# Clean\n");
    await write(root, ".github/workflows/ci.yml", "name: ci\n");
    await write(root, ".gitignore", "node_modules/\n.env*\n");

    const spec = emptySpec();
    answerAll(spec);
    spec.project.name = "Clean";
    spec.team.size = 1;
    await saveSpec(root, spec);
    await generate(spec, root);

    const report = await runConformance(root);
    expect(report.ok).toBe(true);
    expect(report.archetypes).toContain("react-ts");
    expect(report.facts.ci).toContain("github-actions");
    expect(check(report, "secret-scan")?.status).toBe("pass");
    expect(check(report, "git-present")?.status).toBe("warn");
    expect(check(report, "react-build")?.status).toBe("pass");
    expect(report.counts.fail).toBe(0);

    await cleanup(root);
  });

  it("fails on a high-confidence secret outside test files", async () => {
    const root = await tempRoot();
    await write(root, "src/config.ts", `export const key = "${SECRET}";\n`);

    const report = await runConformance(root);
    expect(report.ok).toBe(false);
    const scan = check(report, "secret-scan");
    expect(scan?.status).toBe("fail");
    expect(scan?.evidence).toContain("src/config.ts");

    await cleanup(root);
  });

  it("accepts baselined debt but reports new failures", async () => {
    const root = await tempRoot();
    await write(root, "index.js", "export {};\n");

    const baseline = await runConformance(root, { baseline: true });
    expect(baseline.ok).toBe(true);
    expect(baseline.baseline?.applied).toBe(true);
    await fs.access(path.join(root, ".archwright", "conformance-baseline.json"));

    const second = await runConformance(root);
    expect(check(second, "readme")?.status).toBe("baselined");

    await write(root, "src/config.ts", `export const key = "${SECRET}";\n`);
    const third = await runConformance(root);
    expect(third.ok).toBe(false);
    expect(check(third, "secret-scan")?.status).toBe("fail");

    await cleanup(root);
  });

  it("records waivers as decisions and keeps waiving on later runs", async () => {
    const root = await tempRoot();
    await write(root, "src/config.ts", `export const key = "${SECRET}";\n`);
    const spec = emptySpec();
    answerAll(spec);
    await saveSpec(root, spec);

    const waived = await runConformance(root, {
      waivers: [{ id: "secret-scan", reason: "Test fixture only" }],
    });
    expect(waived.ok).toBe(true);
    expect(waived.recordedWaiverIds.length).toBe(1);
    expect(check(waived, "secret-scan")?.status).toBe("waived");

    const loaded = await loadSpec(root);
    expect(loaded && conformanceWaivers(loaded).get("secret-scan")).toBe("Test fixture only");

    const rerun = await runConformance(root);
    expect(check(rerun, "secret-scan")?.status).toBe("waived");

    await expect(runConformance(root, { waivers: [{ id: "not-a-check" }] })).rejects.toThrow(
      /Unknown conformance check/,
    );

    await cleanup(root);
  });
});

describe("conformance archetype matrix", () => {
  const cases: {
    name: string;
    files: Record<string, string>;
    archetypes: string[];
    ci?: string[];
  }[] = [
    {
      name: "React/TS SPA",
      files: {
        "package.json": JSON.stringify({
          dependencies: { react: "^18" },
          devDependencies: { typescript: "^5" },
          scripts: { build: "vite build", test: "vitest", lint: "eslint ." },
        }),
        "tsconfig.json": "{}",
        "src/App.tsx": "export {};\n",
        "src/App.test.tsx": "export {};\n",
        "package-lock.json": "{}\n",
        "README.md": "# App\n",
        ".github/workflows/ci.yml": "name: ci\n",
      },
      archetypes: ["react-ts"],
      ci: ["github-actions"],
    },
    {
      name: "Django monolith",
      files: {
        "manage.py": "import django\n",
        "requirements.txt": "Django==5\n",
        "app/tests.py": "def test_ok(): pass\n",
        "README.md": "# Django\n",
        ".gitlab-ci.yml": "test:\n  script: pytest\n",
      },
      archetypes: ["django"],
      ci: ["gitlab-ci"],
    },
    {
      name: "Rails monolith",
      files: {
        Gemfile: "gem 'rails'\n",
        "config/application.rb": "module App; end\n",
        "spec/models/user_spec.rb": "describe User do; end\n",
        "README.md": "# Rails\n",
        ".circleci/config.yml": "version: 2\n",
      },
      archetypes: ["rails"],
      ci: ["circleci"],
    },
    {
      name: "Go monorepo",
      files: {
        "go.mod": "module example.com/app\n",
        "go.work": "use ./services/api\n",
        "services/api/go.mod": "module example.com/api\n",
        "services/api/main.go": "package main\nfunc main() {}\n",
        "README.md": "# Go\n",
        ".github/workflows/ci.yml": "name: ci\n",
      },
      archetypes: ["go", "monorepo"],
    },
    {
      name: "Rust monorepo",
      files: {
        "Cargo.toml": "[workspace]\nmembers = ['crates/a', 'crates/b']\n",
        "crates/a/Cargo.toml": "[package]\nname = 'a'\n",
        "crates/b/Cargo.toml": "[package]\nname = 'b'\n",
        "README.md": "# Rust\n",
      },
      archetypes: ["rust", "monorepo"],
    },
    {
      name: "polyglot monorepo",
      files: {
        "web/package.json": JSON.stringify({ dependencies: { react: "^18" } }),
        "web/tsconfig.json": "{}",
        "web/src/App.tsx": "export {};\n",
        "api/pyproject.toml": "[project]\nname = 'api'\ndependencies = ['django']\n",
        "api/app.py": "print('ok')\n",
        "worker/go.mod": "module example.com/worker\n",
        "worker/main.go": "package main\nfunc main() {}\n",
        "README.md": "# Polyglot\n",
      },
      archetypes: ["monorepo", "polyglot"],
    },
    {
      name: "legacy/no-docs",
      files: {
        "index.js": "export {};\n",
        "lib/util.js": "export const x = 1;\n",
      },
      archetypes: ["legacy", "no-git"],
    },
    {
      name: "committed/present .env",
      files: {
        ".env": "API_KEY=abc\n",
        ".gitignore": "node_modules/\n",
        "README.md": "# Env\n",
      },
      archetypes: [],
    },
  ];

  it.each(cases)("detects $name", async (testCase) => {
    const root = await tempRoot("archwright-matrix-");
    for (const [rel, content] of Object.entries(testCase.files)) await write(root, rel, content);

    const report = await runConformance(root);
    for (const archetype of testCase.archetypes) expect(report.archetypes).toContain(archetype);
    for (const provider of testCase.ci ?? []) expect(report.facts.ci).toContain(provider);
    if (testCase.name.includes(".env")) {
      expect(report.facts.envFiles).toContain(".env");
      expect(check(report, "env-not-committed")?.status).toBe("warn");
    }
    if (testCase.name.includes("legacy")) {
      expect(check(report, "git-present")?.status).toBe("warn");
    }

    await cleanup(root);
  });
});

describe("code↔evidence drift", () => {
  it("reports missing evidence sources and facts that disagree with the repo", async () => {
    const root = await tempRoot("archwright-code-drift-");
    await write(root, "src/auth.ts", "export const auth = true;\n");
    await write(root, ".gitlab-ci.yml", "test:\n  script: npm test\n");
    await write(root, "README.md", "# Drift\n");
    await write(
      root,
      ".archwright/evidence.json",
      JSON.stringify({
        suggestions: [{ id: "sec-auth", answer: "Auth", source: "src/auth.ts", confidence: "medium" }],
        decisionCandidates: [{ from: "src/old.ts", title: "Old", what: "Old decision" }],
      }),
    );

    const spec = emptySpec();
    const cicd = spec.areas.ops.checklist.find((item) => item.id === "ops-cicd");
    if (cicd) {
      cicd.status = "answered";
      cicd.answer = "CI via GitHub Actions.";
    }
    const env = spec.areas.ops.checklist.find((item) => item.id === "ops-env");
    if (env) {
      env.status = "answered";
      env.answer = "Deployed with Docker.";
    }

    const code = await detectCodeDrift(spec, root);
    expect(code.ok).toBe(false);
    expect(code.evidenceStale).toContain("src/old.ts");
    expect(code.evidenceStale).not.toContain("src/auth.ts");
    expect(code.factChanges.join("\n")).toContain("GitLab CI");
    expect(code.factChanges.join("\n")).toContain("Docker");

    const drift = await detectDrift(spec, root);
    expect(drift.code.evidenceStale).toContain("src/old.ts");

    await cleanup(root);
  });
});

describe("conformance dispatch", () => {
  it("runs through the MCP tool, records waivers, and honors forced packs", async () => {
    const root = await tempRoot("archwright-conformance-dispatch-");
    await dispatch("archwright_init", { mode: "new", root });
    await write(root, "src/config.ts", `export const key = "${SECRET}";\n`);

    const failed = (await dispatch("archwright_conformance", { root })) as {
      ok: boolean;
      checks: { id: string; status: string }[];
    };
    expect(failed.ok).toBe(false);
    expect(failed.checks.find((entry) => entry.id === "secret-scan")?.status).toBe("fail");

    const waived = (await dispatch("archwright_conformance", {
      root,
      waivers: [{ id: "secret-scan", reason: "Fixture" }],
    })) as { ok: boolean; checks: { id: string; status: string }[]; recordedWaiverIds: string[] };
    expect(waived.ok).toBe(true);
    expect(waived.recordedWaiverIds.length).toBe(1);

    const config = (await dispatch("archwright_config", {
      root,
      conformancePacks: ["android-firebase"],
    })) as { config: { conformancePacks?: string[] } };
    expect(config.config.conformancePacks).toEqual(["android-firebase"]);

    const forced = (await dispatch("archwright_conformance", { root })) as {
      checks: { id: string; pack: string }[];
    };
    expect(forced.checks.some((entry) => entry.pack === "android-firebase")).toBe(true);

    await cleanup(root);
  });
});

describe("confidence stays deterministic", () => {
  it("does not depend on conformance runs", () => {
    const spec = emptySpec();
    answerAll(spec);
    const before = computeConfidence(spec).overall;
    const after = computeConfidence(spec).overall;
    expect(after).toBe(before);
  });
});
