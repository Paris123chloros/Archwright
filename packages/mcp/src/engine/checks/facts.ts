import { promises as fs } from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { RepoFacts } from "./types.js";

const READ_LIMIT = 200_000;
const GIT_TIMEOUT_MS = 5000;
const GIT_MAX_BUFFER = 10 * 1024 * 1024;

const LANG_EXT: Record<string, string> = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".py": "Python",
  ".go": "Go",
  ".rs": "Rust",
  ".java": "Java",
  ".kt": "Kotlin",
  ".rb": "Ruby",
  ".php": "PHP",
  ".cs": "C#",
  ".swift": "Swift",
};

const LANGUAGE_FAMILY: Record<string, string> = {
  TypeScript: "js",
  JavaScript: "js",
  Python: "python",
  Ruby: "ruby",
  Go: "go",
  Rust: "rust",
  Java: "jvm",
  Kotlin: "jvm",
  "C#": "dotnet",
  PHP: "php",
  Swift: "swift",
};

const MANIFEST_BASENAMES = new Set([
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "manage.py",
  "go.mod",
  "go.work",
  "Cargo.toml",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "Gemfile",
  "composer.json",
]);

const LOCKFILES: { file: string; manager: string }[] = [
  { file: "package-lock.json", manager: "npm" },
  { file: "pnpm-lock.yaml", manager: "pnpm" },
  { file: "yarn.lock", manager: "yarn" },
  { file: "bun.lockb", manager: "bun" },
  { file: "poetry.lock", manager: "poetry" },
  { file: "uv.lock", manager: "uv" },
  { file: "Pipfile.lock", manager: "pipenv" },
  { file: "Gemfile.lock", manager: "bundler" },
  { file: "go.sum", manager: "go" },
  { file: "Cargo.lock", manager: "cargo" },
];

/** CI providers we recognize, with their display labels. */
export const CI_PROVIDERS: { id: string; label: string; match: (file: string) => boolean }[] = [
  {
    id: "github-actions",
    label: "GitHub Actions",
    match: (file) => /^\.github\/workflows\/.+\.ya?ml$/i.test(file),
  },
  { id: "gitlab-ci", label: "GitLab CI", match: (file) => file === ".gitlab-ci.yml" },
  { id: "circleci", label: "CircleCI", match: (file) => file === ".circleci/config.yml" },
  { id: "jenkins", label: "Jenkins", match: (file) => file === "Jenkinsfile" },
  { id: "azure-pipelines", label: "Azure Pipelines", match: (file) => /^azure-pipelines\.ya?ml$/i.test(file) },
];

/** Environment files that may hold real secrets (examples/templates are ignored). */
const ENV_FILE = /(^|\/)\.env(?:\.(?:local|production|development|staging|prod|dev))?$/i;

function baseName(file: string): string {
  return file.slice(file.lastIndexOf("/") + 1);
}

function extension(file: string): string {
  const name = baseName(file);
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

export async function readRepoFile(root: string, rel: string, limit: number = READ_LIMIT): Promise<string> {
  try {
    const handle = await fs.open(path.join(root, rel), "r");
    try {
      const buffer = Buffer.alloc(limit);
      const { bytesRead } = await handle.read(buffer, 0, limit, 0);
      return buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    return "";
  }
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

function gitTrackedFiles(root: string): Promise<Set<string>> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["ls-files"],
      { cwd: root, timeout: GIT_TIMEOUT_MS, maxBuffer: GIT_MAX_BUFFER, encoding: "utf8" },
      (error, stdout) => {
        if (error || typeof stdout !== "string") {
          resolve(new Set());
          return;
        }
        resolve(
          new Set(
            stdout
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter((line) => line.length > 0),
          ),
        );
      },
    );
  });
}

export function isTestFile(file: string): boolean {
  return (
    /(^|\/)(__tests__|tests?|spec)\//i.test(file) ||
    /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(file) ||
    /(^|\/)test_[^/]+\.py$/i.test(file) ||
    /_test\.go$/i.test(file) ||
    /(^|\/)[^/]+_test\.(rs|rb)$/i.test(file)
  );
}

/** Whether a `.gitignore` pattern would ignore an env file (conservative). */
export function isEnvIgnored(file: string, gitignore: string): boolean {
  const name = baseName(file);
  const lines = gitignore
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#") && !line.startsWith("!"));
  return lines.some((line) => {
    const cleaned = line.replace(/^\/+/, "").replace(/\/+$/, "");
    const variants = new Set([cleaned, cleaned.replace(/^\*\*\//, "")]);
    for (const pattern of variants) {
      if (pattern === "**/.env" || pattern === "**/.env*") return name.startsWith(".env");
      if (pattern === ".env*") return name.startsWith(".env");
      if (pattern === `*.env`) return name.endsWith(".env");
      if (pattern === name) return true;
      if (pattern.endsWith(`/${name}`)) return true;
    }
    return false;
  });
}

/**
 * Deterministic repository facts used by conformance checks and code drift.
 * Everything is derived from the walked file list and small manifest reads.
 */
export async function detectRepoFacts(root: string, files: string[], truncated: boolean): Promise<RepoFacts> {
  const sorted = [...files].sort();
  const languages = new Set<string>();
  for (const file of sorted) {
    const lang = LANG_EXT[extension(file)];
    if (lang) languages.add(lang);
  }

  const manifests = sorted.filter((file) => MANIFEST_BASENAMES.has(baseName(file)));
  const packageManagers = [
    ...new Set(
      LOCKFILES.filter((entry) => sorted.some((file) => baseName(file) === entry.file)).map((entry) => entry.manager),
    ),
  ];

  // Merge manifests across a monorepo (bounded) so packs still detect React,
  // scripts, and workspaces when package.json lives in a package directory.
  const packageFiles = sorted.filter((file) => baseName(file) === "package.json").slice(0, 20);
  const dependencySet = new Set<string>();
  const packageScripts: Record<string, string> = {};
  let hasWorkspaces = false;
  for (const file of packageFiles) {
    const text = await readRepoFile(root, file);
    let pkg: {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
      workspaces?: unknown;
    } = {};
    try {
      pkg = JSON.parse(text) as typeof pkg;
    } catch {
      continue;
    }
    for (const dep of Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) })) {
      dependencySet.add(dep);
    }
    for (const [name, script] of Object.entries(pkg.scripts ?? {})) {
      if (typeof script === "string" && packageScripts[name] === undefined) packageScripts[name] = script;
    }
    if (pkg.workspaces) hasWorkspaces = true;
  }
  const dependencies = [...dependencySet].sort();
  const hasDependency = (name: string) => dependencySet.has(name);

  const ci = CI_PROVIDERS.filter((provider) => sorted.some((file) => provider.match(file))).map(
    (provider) => provider.id,
  );

  const envFiles = sorted.filter((file) => ENV_FILE.test(file));
  const hasGit = await exists(path.join(root, ".git"));
  const tracked = hasGit ? await gitTrackedFiles(root) : new Set<string>();
  const committedEnv = envFiles.filter((file) => tracked.has(file));
  const gitignore = await readRepoFile(root, ".gitignore");
  const ignoredEnv = envFiles.filter((file) => isEnvIgnored(file, gitignore));

  const hasReadme = sorted.some((file) => /^README(\.[A-Za-z0-9]+)?$/i.test(file));
  const hasCodeowners = sorted.some((file) => /(^|\/)CODEOWNERS$/i.test(file));
  const testScript = (packageScripts.test ?? "").trim();
  const hasTestScript = testScript.length > 0 && !/no test specified/i.test(testScript);
  const hasTests = hasTestScript || sorted.some((file) => isTestFile(file));

  const pyFiles = sorted
    .filter((file) => baseName(file) === "requirements.txt" || baseName(file) === "pyproject.toml")
    .slice(0, 10);
  const pyText = (await Promise.all(pyFiles.map((file) => readRepoFile(root, file)))).join("\n");
  const gemFiles = sorted.filter((file) => baseName(file) === "Gemfile").slice(0, 10);
  const gemText = (await Promise.all(gemFiles.map((file) => readRepoFile(root, file)))).join("\n");
  const cargoFiles = sorted.filter((file) => baseName(file) === "Cargo.toml").slice(0, 10);
  const cargoText = (await Promise.all(cargoFiles.map((file) => readRepoFile(root, file)))).join("\n");

  const isDjango = sorted.some((file) => baseName(file) === "manage.py") || /\bdjango\b/i.test(pyText);
  const isRails =
    /\brails\b/i.test(gemText) ||
    (gemFiles.length > 0 &&
      sorted.some((file) => file.endsWith("config/application.rb") || file.endsWith("bin/rails")));
  const isReact = hasDependency("react") || hasDependency("react-dom") || hasDependency("next");
  const isTypescript = hasDependency("typescript") || sorted.some((file) => baseName(file) === "tsconfig.json");
  const isNext = hasDependency("next");

  const manifestDirs = new Set(
    manifests.filter((file) => file.includes("/")).map((file) => file.slice(0, file.indexOf("/"))),
  );
  const workspaceFiles = ["pnpm-workspace.yaml", "lerna.json", "turbo.json", "nx.json", "go.work"];
  const isMonorepo =
    hasWorkspaces ||
    workspaceFiles.some((file) => sorted.includes(file)) ||
    cargoText.includes("[workspace]") ||
    manifestDirs.size >= 2;

  const families = new Set([...languages].map((lang) => LANGUAGE_FAMILY[lang]).filter(Boolean));
  const isLegacy = !hasReadme && !sorted.some((file) => file.startsWith("docs/"));

  const isAndroid = sorted.some(
    (file) =>
      /(^|\/)AndroidManifest\.xml$/i.test(file) ||
      file.startsWith("android/") ||
      /(^|\/)app\/build\.gradle(\.kts)?$/i.test(file),
  );
  const isFirebase =
    sorted.some((file) =>
      /(^|\/)(firebase\.json|firestore\.rules|firestore\.indexes\.json|storage\.rules|google-services\.json)$/i.test(
        file,
      ),
    ) ||
    hasDependency("firebase") ||
    hasDependency("firebase-admin");

  const archetypes: string[] = [];
  const addArchetype = (condition: boolean, id: string) => {
    if (condition && !archetypes.includes(id)) archetypes.push(id);
  };
  addArchetype(isReact && isTypescript, "react-ts");
  addArchetype(isNext, "nextjs");
  addArchetype(isDjango, "django");
  addArchetype(isRails, "rails");
  addArchetype(
    sorted.some((file) => baseName(file) === "go.mod"),
    "go",
  );
  addArchetype(
    sorted.some((file) => baseName(file) === "Cargo.toml"),
    "rust",
  );
  addArchetype(isMonorepo, "monorepo");
  addArchetype(families.size >= 2, "polyglot");
  addArchetype(isLegacy, "legacy");
  addArchetype(isAndroid, "android");
  addArchetype(isFirebase, "firebase");
  addArchetype(!hasGit, "no-git");
  addArchetype(committedEnv.length > 0, "committed-env");

  return {
    archetypes,
    languages: [...languages].sort(),
    manifests,
    ci,
    packageManagers,
    packageScripts,
    dependencies,
    hasGit,
    hasTests,
    hasLockfile: packageManagers.length > 0,
    hasReadme,
    hasCodeowners,
    envFiles,
    committedEnv,
    ignoredEnv,
    fileCount: files.length,
    truncated,
  };
}
