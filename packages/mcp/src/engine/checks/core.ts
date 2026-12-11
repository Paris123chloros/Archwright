import { promises as fs } from "node:fs";
import path from "node:path";
import { AREA_IDS } from "../../types.js";
import { computeConfidence } from "../confidence.js";
import { docAuthorityFor, docPathsFor, normalizeAgentsFile } from "../paths.js";
import { CI_PROVIDERS, isTestFile, readRepoFile } from "./facts.js";
import { CheckContext, ConformanceCheck } from "./types.js";

const SECRET_PATTERNS: RegExp[] = [
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bsk-[A-Za-z0-9]{20,}\b/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:@/]+:[^\s@/]+@/,
];

const SCAN_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".md",
  ".markdown",
  ".yml",
  ".yaml",
  ".toml",
  ".py",
  ".rb",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".cs",
  ".php",
  ".env",
  ".sh",
  ".bash",
  ".zsh",
  ".xml",
  ".properties",
  ".conf",
  ".ini",
  ".gradle",
  ".tf",
  ".sql",
  ".txt",
  ".cfg",
]);

const LOCKFILE_NAMES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "Cargo.lock",
  "go.sum",
  "Gemfile.lock",
  "poetry.lock",
  "uv.lock",
]);

const SCAN_FILE_LIMIT = 500;
const SCAN_BYTES_LIMIT = 200_000;

function extension(file: string): string {
  const name = file.slice(file.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

function baseName(file: string): string {
  return file.slice(file.lastIndexOf("/") + 1);
}

function ciLabels(ids: string[]): string[] {
  return ids.map((id) => CI_PROVIDERS.find((provider) => provider.id === id)?.label ?? id);
}

async function scanForSecrets(ctx: CheckContext): Promise<string[]> {
  const candidates = ctx.files
    .filter((file) => SCAN_EXTENSIONS.has(extension(file)))
    .filter((file) => !LOCKFILE_NAMES.has(baseName(file)))
    .filter((file) => !isTestFile(file))
    .sort();

  const hits: string[] = [];
  let scanned = 0;
  for (const file of candidates) {
    if (scanned >= SCAN_FILE_LIMIT || hits.length >= 20) break;
    scanned++;
    try {
      const stat = await fs.stat(path.join(ctx.root, file));
      if (!stat.isFile() || stat.size > SCAN_BYTES_LIMIT) continue;
    } catch {
      continue;
    }
    const text = await readRepoFile(ctx.root, file);
    if (!text || text.includes("conformance:allow-secret")) continue;
    if (SECRET_PATTERNS.some((pattern) => pattern.test(text))) hits.push(file);
  }
  return hits;
}

/**
 * Generic checks that apply to every repository. They are deterministic and
 * advisory: only checks with `severity: "error"` can fail the gate.
 */
export const CORE_CHECKS: ConformanceCheck[] = [
  {
    id: "env-not-committed",
    title: "No committed environment files",
    area: "security",
    severity: "error",
    pack: "core",
    run: (ctx) => {
      if (ctx.facts.committedEnv.length > 0) {
        return {
          status: "fail",
          message: `Tracked environment file(s): ${ctx.facts.committedEnv.join(", ")}. Remove them from git and rotate any exposed secrets.`,
          evidence: ctx.facts.committedEnv,
        };
      }
      const unignored = ctx.facts.envFiles.filter((file) => !ctx.facts.ignoredEnv.includes(file));
      if (unignored.length > 0) {
        return {
          status: "warn",
          message: `Environment file(s) present but not ignored: ${unignored.join(", ")}. Add them to .gitignore.`,
          evidence: unignored,
        };
      }
      return { status: "pass", message: "No environment files are committed." };
    },
  },
  {
    id: "secret-scan",
    title: "No high-confidence secrets in tracked text",
    area: "security",
    severity: "error",
    pack: "core",
    run: async (ctx) => {
      const hits = await scanForSecrets(ctx);
      if (hits.length > 0) {
        return {
          status: "fail",
          message: `High-confidence secret pattern(s) found in ${hits.length} file(s). Remove and rotate them.`,
          evidence: hits,
        };
      }
      return { status: "pass", message: "No high-confidence secret patterns found." };
    },
  },
  {
    id: "charter-present",
    title: "Charter spec exists",
    area: "governance",
    severity: "warn",
    pack: "core",
    run: (ctx) =>
      ctx.spec
        ? { status: "pass", message: "Found .archwright/spec.json." }
        : { status: "warn", message: "No .archwright/spec.json; run archwright_init to create a charter." },
  },
  {
    id: "charter-generated",
    title: "Charter has been generated",
    area: "governance",
    severity: "warn",
    pack: "core",
    run: (ctx) => {
      if (!ctx.spec) return { status: "skip", message: "No charter spec." };
      if (!ctx.spec.generatedAt) {
        return { status: "warn", message: "The charter has not been generated yet; run archwright_generate." };
      }
      return { status: "pass", message: `Charter generated at ${ctx.spec.generatedAt}.` };
    },
  },
  {
    id: "docs-present",
    title: "Managed charter docs are present",
    area: "governance",
    severity: "warn",
    pack: "core",
    run: (ctx) => {
      if (!ctx.spec) return { status: "skip", message: "No charter spec." };
      if (!ctx.spec.generatedAt) return { status: "skip", message: "Charter not generated yet." };
      const missing: string[] = [];
      const agents = normalizeAgentsFile(ctx.config.agentsFile);
      if (!ctx.files.includes(agents)) missing.push(agents);
      for (const area of AREA_IDS) {
        if (docAuthorityFor(ctx.config, area) !== "managed") continue;
        const [primary] = docPathsFor(ctx.config, area);
        if (primary && !ctx.files.includes(primary)) missing.push(primary);
      }
      if (missing.length > 0) {
        return {
          status: "warn",
          message: `Missing managed doc(s): ${missing.join(", ")}. Run archwright_generate or archwright_sync.`,
          evidence: missing,
        };
      }
      return { status: "pass", message: "Managed charter docs are present." };
    },
  },
  {
    id: "confidence",
    title: "Charter meets the confidence threshold",
    area: "governance",
    severity: "warn",
    pack: "core",
    run: (ctx) => {
      if (!ctx.spec) return { status: "skip", message: "No charter spec." };
      const report = computeConfidence(ctx.spec, ctx.config.confidenceThreshold, ctx.config.minAnswerLength);
      if (report.meetsThreshold) {
        return { status: "pass", message: `Confidence ${report.overall}% meets ${report.threshold}%.` };
      }
      return {
        status: "warn",
        message: `Confidence ${report.overall}% is below ${report.threshold}%; ${report.openItems.length} open item(s).`,
      };
    },
  },
  {
    id: "ci-present",
    title: "A CI configuration is present",
    area: "ops",
    severity: "warn",
    pack: "core",
    run: (ctx) => {
      if (ctx.facts.ci.length === 0) {
        return { status: "warn", message: "No CI configuration found (GitHub Actions, GitLab CI, CircleCI, Jenkins)." };
      }
      return { status: "pass", message: `CI detected: ${ciLabels(ctx.facts.ci).join(", ")}.` };
    },
  },
  {
    id: "tests-present",
    title: "The repository has tests",
    area: "governance",
    severity: "warn",
    pack: "core",
    run: (ctx) =>
      ctx.facts.hasTests
        ? { status: "pass", message: "Test files or a test script were found." }
        : { status: "warn", message: "No test files or test script found." },
  },
  {
    id: "lockfile",
    title: "Dependencies are locked",
    area: "ops",
    severity: "warn",
    pack: "core",
    run: (ctx) => {
      if (!ctx.files.some((file) => file === "package.json" || file.endsWith("/package.json"))) {
        return { status: "skip", message: "No package manifest." };
      }
      if (ctx.facts.hasLockfile) {
        return { status: "pass", message: `Lockfile detected (${ctx.facts.packageManagers.join(", ")}).` };
      }
      return { status: "warn", message: "package.json has no lockfile; commit a lockfile for reproducible installs." };
    },
  },
  {
    id: "readme",
    title: "A README is present",
    area: "product",
    severity: "warn",
    pack: "core",
    run: (ctx) =>
      ctx.facts.hasReadme
        ? { status: "pass", message: "README found." }
        : { status: "warn", message: "No README found; add one describing the project." },
  },
  {
    id: "codeowners",
    title: "Reviews have named owners",
    area: "governance",
    severity: "warn",
    pack: "core",
    run: (ctx) => {
      if (!ctx.spec) return { status: "skip", message: "No charter spec." };
      if (ctx.facts.hasCodeowners) return { status: "pass", message: "CODEOWNERS found." };
      const size = ctx.spec.team.size ?? 0;
      if (size > 1) {
        return { status: "warn", message: `${size} contributors but no CODEOWNERS file; add one to name reviewers.` };
      }
      return { status: "pass", message: "Single-maintainer project; CODEOWNERS is optional." };
    },
  },
  {
    id: "git-present",
    title: "The repository is under version control",
    area: "ops",
    severity: "warn",
    pack: "core",
    run: (ctx) =>
      ctx.facts.hasGit
        ? { status: "pass", message: "Git repository found." }
        : {
            status: "warn",
            message: "No git repository found; conformance cannot verify tracked files or history.",
          },
  },
];
