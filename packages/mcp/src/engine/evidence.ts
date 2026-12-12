import { promises as fs } from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { AREA_IDS, ChecklistItem, Spec } from "../types.js";
import { QUESTION_BANK } from "../data/questions.js";
import { derivePrefill, PrefillConfidence } from "./prefill.js";
import { areasForType } from "./questions.js";
import { walkRepository } from "./scan.js";
import type { ProgressHandler } from "./scan.js";
import { evidencePath, loadConfig } from "./spec.js";

const READ_LIMIT = 200_000;
const GIT_TIMEOUT_MS = 5000;
const CONFIDENCE_RANK: Record<PrefillConfidence, number> = { low: 1, medium: 2, high: 3 };

const LANG_EXT: Record<string, string> = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".py": "Python",
  ".go": "Go",
  ".rs": "Rust",
  ".java": "Java",
  ".kt": "Kotlin",
  ".rb": "Ruby",
  ".php": "PHP",
  ".cs": "C#",
  ".swift": "Swift",
  ".sql": "SQL",
};

const MANIFEST_BASENAMES = new Set([
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "Gemfile",
  "composer.json",
]);

export interface EvidenceSuggestion {
  /** Checklist item id the suggestion answers. */
  id: string;
  answer: string;
  /** Where the evidence came from (file path, git, etc.). */
  source: string;
  confidence: PrefillConfidence;
}

export interface EvidenceFacts {
  languages: string[];
  manifests: string[];
  hasCi: boolean;
  hasCodeowners: boolean;
  hasMigrations: boolean;
  hasEnvExample: boolean;
  gitAuthors: number | null;
}

export interface DecisionCandidate {
  /** Path the candidate was mined from. */
  from: string;
  title: string;
  status?: string;
  what: string;
}

export interface EvidenceResult {
  root: string;
  truncated: boolean;
  suggestions: EvidenceSuggestion[];
  decisionCandidates: DecisionCandidate[];
  facts: EvidenceFacts;
  notes: string[];
  evidenceFile: string;
}

export interface Confirmation {
  id: string;
  decision: "accept" | "edit" | "reject";
  answer?: string;
}

async function readText(root: string, rel: string): Promise<string> {
  try {
    const handle = await fs.open(path.join(root, rel), "r");
    try {
      const buffer = Buffer.alloc(READ_LIMIT);
      const { bytesRead } = await handle.read(buffer, 0, READ_LIMIT, 0);
      return buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    return "";
  }
}

function gitAuthorCount(root: string): Promise<number | null> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["shortlog", "-sne", "--no-merges", "HEAD"],
      { cwd: root, timeout: GIT_TIMEOUT_MS, maxBuffer: 1024 * 1024, encoding: "utf8" },
      (error, stdout) => {
        if (error || typeof stdout !== "string") {
          resolve(null);
          return;
        }
        const authors = new Set(
          stdout
            .split(/\r?\n/)
            .map((line) => line.replace(/^\s*\d+\s+/, "").trim())
            .filter((line) => line.length > 0),
        );
        resolve(authors.size);
      },
    );
  });
}

function mergeSuggestions(suggestions: EvidenceSuggestion[]): EvidenceSuggestion[] {
  const best = new Map<string, EvidenceSuggestion>();
  for (const suggestion of suggestions) {
    const existing = best.get(suggestion.id);
    if (!existing || CONFIDENCE_RANK[suggestion.confidence] > CONFIDENCE_RANK[existing.confidence]) {
      best.set(suggestion.id, suggestion);
    }
  }
  return [...best.values()];
}

function buildFacts(files: string[], gitAuthors: number | null): EvidenceFacts {
  const languages = new Set<string>();
  for (const file of files) {
    const lang = LANG_EXT[path.extname(file).toLowerCase()];
    if (lang) languages.add(lang);
  }
  return {
    languages: [...languages].sort(),
    manifests: files.filter((file) => MANIFEST_BASENAMES.has(path.basename(file))),
    hasCi: files.some(
      (file) =>
        /^\.github\/workflows\/.+\.ya?ml$/i.test(file) ||
        file === ".gitlab-ci.yml" ||
        file === ".circleci/config.yml" ||
        file === "Jenkinsfile" ||
        /^azure-pipelines\.ya?ml$/i.test(file),
    ),
    hasCodeowners: files.some((file) => /(^|\/)CODEOWNERS$/i.test(file)),
    hasMigrations: files.some(
      (file) => /(^|\/)(migrations?|migrate)\//.test(file) || /\.sql$/i.test(file) || /schema\.prisma$/i.test(file),
    ),
    hasEnvExample: files.some((file) => /(^|\/)\.env\.example$/i.test(file)),
    gitAuthors,
  };
}

async function rootDeps(root: string, files: string[]): Promise<{ deps: string[]; source: string } | null> {
  if (!files.includes("package.json")) return null;
  const text = await readText(root, "package.json");
  try {
    const pkg = JSON.parse(text) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return {
      deps: Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) }),
      source: "package.json",
    };
  } catch {
    return null;
  }
}

function sectionText(text: string, heading: RegExp): string {
  const lines = text.split(/\r?\n/);
  let capturing = false;
  const out: string[] = [];
  for (const line of lines) {
    if (!capturing) {
      if (heading.test(line)) capturing = true;
      continue;
    }
    if (/^#{1,6}\s+/.test(line)) break;
    out.push(line);
  }
  return out.join("\n").trim();
}

function adrCandidate(file: string, text: string): DecisionCandidate {
  const title = (text.match(/^#\s+(.+)$/m)?.[1] ?? path.basename(file, path.extname(file))).trim();
  const status = text.match(/^\s*(?:status|state)\s*[:\-]\s*(.+)$/im)?.[1]?.trim();
  const decision = sectionText(text, /^#{2,6}\s+(decision|summary|context)/i);
  return { from: file, title, ...(status ? { status } : {}), what: decision || title };
}

/**
 * Deterministic evidence scan: mine manifests, docs, CI, governance, schema,
 * security signals, and git history into checklist suggestions with sources.
 */
export async function scanEvidence(root: string, opts: { onProgress?: ProgressHandler } = {}): Promise<EvidenceResult> {
  const config = await loadConfig(root);
  const { files, truncated } = await walkRepository(root, {
    maxFiles: config.maxScanFiles,
    onProgress: opts.onProgress,
  });
  const notes: string[] = [];
  const suggestions: EvidenceSuggestion[] = [];

  const prefill = await derivePrefill(root, files);
  notes.push(...prefill.notes);
  for (const answer of prefill.answers) {
    suggestions.push({ id: answer.id, answer: answer.answer, source: answer.source, confidence: answer.confidence });
  }
  if (prefill.detectedType) {
    suggestions.push({
      id: "arch-type",
      answer: prefill.detectedType,
      source: "dependency manifests",
      confidence: "medium",
    });
  }

  // CI and test signals.
  const ciFiles = files.filter(
    (file) =>
      /^\.github\/workflows\/.+\.ya?ml$/i.test(file) ||
      file === ".gitlab-ci.yml" ||
      file === ".circleci/config.yml" ||
      file === "Jenkinsfile" ||
      /^azure-pipelines\.ya?ml$/i.test(file),
  );
  if (ciFiles.length > 0) {
    const names = new Set<string>();
    if (ciFiles.some((file) => file.startsWith(".github/"))) names.add("GitHub Actions");
    if (ciFiles.includes(".gitlab-ci.yml")) names.add("GitLab CI");
    if (ciFiles.includes(".circleci/config.yml")) names.add("CircleCI");
    if (ciFiles.includes("Jenkinsfile")) names.add("Jenkins");
    if (ciFiles.some((file) => /^azure-pipelines/i.test(file))) names.add("Azure Pipelines");
    suggestions.push({
      id: "ops-cicd",
      answer: `CI via ${[...names].join(", ")}.`,
      source: ciFiles[0],
      confidence: "high",
    });

    let runsTests = false;
    let runsLint = false;
    for (const file of ciFiles.slice(0, 5)) {
      const text = await readText(root, file);
      if (
        /\b(npm|yarn|pnpm)\s+(run\s+)?test\b|\bpytest\b|\bgo test\b|cargo test|mvn test|gradle test|\bvitest\b|\bjest\b/i.test(
          text,
        )
      ) {
        runsTests = true;
      }
      if (/\b(eslint|prettier|flake8|ruff|golangci|clippy|checkstyle|lint)\b/i.test(text)) runsLint = true;
    }
    if (runsTests) {
      suggestions.push({
        id: "gov-testing",
        answer: `CI runs tests${runsLint ? " and lint" : ""}.`,
        source: ciFiles[0],
        confidence: "high",
      });
    }
  }

  // Review governance.
  const codeowners = files.find((file) => /(^|\/)CODEOWNERS$/i.test(file));
  const prTemplate = files.find((file) => /^\.github\/PULL_REQUEST_TEMPLATE(\.md)?$/i.test(file));
  if (codeowners) {
    suggestions.push({
      id: "gov-review",
      answer: "CODEOWNERS defines required reviewers.",
      source: codeowners,
      confidence: "medium",
    });
  } else if (prTemplate) {
    suggestions.push({
      id: "gov-review",
      answer: "A pull-request template defines the review checklist.",
      source: prTemplate,
      confidence: "low",
    });
  }

  // Data model signals.
  const prisma = files.find((file) => /(^|\/)schema\.prisma$/i.test(file));
  const sqlFiles = files.filter((file) => /\.sql$/i.test(file));
  if (prisma) {
    suggestions.push({
      id: "data-entities",
      answer: "The Prisma schema defines the stored entities.",
      source: prisma,
      confidence: "medium",
    });
    suggestions.push({
      id: "data-integrity",
      answer: "Prisma manages the database schema and migrations.",
      source: prisma,
      confidence: "low",
    });
  } else if (sqlFiles.length > 0) {
    suggestions.push({
      id: "data-entities",
      answer: `SQL schema or migrations define entities (${sqlFiles.length} file(s)).`,
      source: sqlFiles[0],
      confidence: "low",
    });
    suggestions.push({
      id: "data-integrity",
      answer: "SQL migrations present; confirm consistency requirements.",
      source: sqlFiles[0],
      confidence: "low",
    });
  }

  // Security signals.
  const envExample = files.find((file) => /(^|\/)\.env\.example$/i.test(file));
  if (envExample) {
    suggestions.push({
      id: "sec-secrets",
      answer: "Secrets are supplied via environment variables (.env.example present).",
      source: envExample,
      confidence: "medium",
    });
  }
  const pkg = await rootDeps(root, files);
  if (pkg) {
    const authDeps = pkg.deps.filter((dep) =>
      /^(passport|passport-.*|next-auth|@auth\/.*|clerk|@clerk\/.*|auth0|lucia|firebase)$/.test(dep),
    );
    if (authDeps.length > 0) {
      suggestions.push({
        id: "sec-auth",
        answer: `Uses ${authDeps.join(", ")} for authentication.`,
        source: pkg.source,
        confidence: "medium",
      });
    }
    const observabilityDeps = pkg.deps.filter((dep) =>
      /^(@sentry\/|dd-trace$|prom-client$|@opentelemetry\/|newrelic$|datadog)/.test(dep),
    );
    if (observabilityDeps.length > 0) {
      suggestions.push({
        id: "ops-observability",
        answer: `Observability via ${observabilityDeps.join(", ")}.`,
        source: pkg.source,
        confidence: "medium",
      });
    }
  }

  // Firebase / Firestore access rules.
  const firestoreRules = files.find((file) => /(^|\/)firestore\.rules$/i.test(file));
  if (firestoreRules) {
    suggestions.push({
      id: "sec-auth",
      answer: "Firestore security rules gate data access.",
      source: firestoreRules,
      confidence: "medium",
    });
  }

  // Infrastructure-as-code.
  const docker = files.find((file) => /(^|\/)(Dockerfile|docker-compose\.ya?ml)$/i.test(file));
  const k8s = files.find((file) => /(^|\/)(k8s|kubernetes|helm|charts|deploy)\/.*\.ya?ml$/i.test(file));
  const terraform = files.filter((file) => /\.tf$/i.test(file));
  const iacSource = docker ?? k8s ?? terraform[0];
  if (iacSource) {
    const parts: string[] = [];
    if (docker) parts.push("Docker");
    if (k8s) parts.push("Kubernetes");
    if (terraform.length > 0) parts.push("Terraform");
    suggestions.push({
      id: "ops-env",
      answer: `Containerized or provisioned deployment via ${parts.join(", ")}.`,
      source: iacSource,
      confidence: "medium",
    });
  }

  // Migration files without a recognized ORM.
  const migrationFile = files.find((file) => /(^|\/)(migrations?|db\/migrate|alembic)\//.test(file));
  if (!prisma && sqlFiles.length === 0 && migrationFile) {
    suggestions.push({
      id: "data-entities",
      answer: "Migration files define the schema.",
      source: migrationFile,
      confidence: "low",
    });
  }

  // ORM schemas, content-checked and bounded so a stray filename cannot mislead.
  const schemaCandidates = files
    .filter((file) => /(^|\/)(schema|models?|entities)\.(ts|tsx|js|jsx|mjs|cjs|py|rb)$/i.test(file))
    .slice(0, 50);
  let drizzleSource: string | undefined;
  let sqlalchemySource: string | undefined;
  for (const file of schemaCandidates) {
    const text = await readText(root, file);
    if (!text) continue;
    if (!drizzleSource && /(drizzle-orm|pgTable\(|mysqlTable\(|sqliteTable\()/.test(text)) drizzleSource = file;
    if (!sqlalchemySource && /(from sqlalchemy|declarative_base|DeclarativeBase|mapped_column\(|Column\()/.test(text)) {
      sqlalchemySource = file;
    }
  }

  const drizzleConfig = files.find((file) => /(^|\/)drizzle\.config\.(ts|js|mjs|cjs)$/i.test(file));
  if (drizzleConfig || drizzleSource) {
    suggestions.push({
      id: "data-entities",
      answer: "The Drizzle schema defines the stored entities.",
      source: drizzleSource ?? drizzleConfig!,
      confidence: "medium",
    });
    suggestions.push({
      id: "data-integrity",
      answer: "Drizzle migrations manage schema changes.",
      source: drizzleConfig ?? drizzleSource!,
      confidence: "low",
    });
  }

  if (sqlalchemySource) {
    suggestions.push({
      id: "data-entities",
      answer: "SQLAlchemy models define the stored entities.",
      source: sqlalchemySource,
      confidence: "medium",
    });
    if (files.some((file) => /(^|\/)alembic\.ini$/i.test(file) || /(^|\/)(migrations?|alembic)\//.test(file))) {
      suggestions.push({
        id: "data-integrity",
        answer: "Alembic migrations manage schema changes.",
        source: "alembic",
        confidence: "low",
      });
    }
  }

  const activeRecordSchema = files.find((file) => /(^|\/)db\/schema\.rb$/i.test(file));
  const activeRecordModel = files.find((file) => /(^|\/)app\/models\/.+\.rb$/i.test(file));
  if (activeRecordSchema || activeRecordModel) {
    suggestions.push({
      id: "data-entities",
      answer: "ActiveRecord models define the stored entities.",
      source: activeRecordSchema ?? activeRecordModel!,
      confidence: "medium",
    });
    if (files.some((file) => /(^|\/)db\/migrate\//.test(file))) {
      suggestions.push({
        id: "data-integrity",
        answer: "ActiveRecord migrations manage schema changes.",
        source: "db/migrate",
        confidence: "low",
      });
    }
  }

  // Firebase hosting, storage, and indexes beyond security rules.
  const firestoreIndexes = files.find((file) => /(^|\/)firestore\.indexes\.json$/i.test(file));
  if (firestoreIndexes) {
    suggestions.push({
      id: "data-entities",
      answer: "Firestore indexes describe the queried fields.",
      source: firestoreIndexes,
      confidence: "low",
    });
  }
  const storageRules = files.find((file) => /(^|\/)storage\.rules$/i.test(file));
  if (storageRules) {
    suggestions.push({
      id: "sec-auth",
      answer: "Firebase Storage rules gate file access.",
      source: storageRules,
      confidence: "medium",
    });
  }
  const firebaseConfig = files.find((file) => /(^|\/)firebase\.json$/i.test(file));
  if (firebaseConfig) {
    suggestions.push({
      id: "ops-env",
      answer: "Firebase hosts or runs the deployment.",
      source: firebaseConfig,
      confidence: "low",
    });
  }

  // Pulumi and CloudFormation infrastructure.
  const pulumi = files.find((file) => /(^|\/)Pulumi(\.[A-Za-z0-9_-]+)?\.ya?ml$/i.test(file));
  if (pulumi) {
    suggestions.push({
      id: "ops-env",
      answer: "Infrastructure is managed with Pulumi.",
      source: pulumi,
      confidence: "medium",
    });
  }

  const cfnCandidates = files
    .filter((file) => /(^|\/)(template|stack)\.(ya?ml|json)$/i.test(file) || /(^|\/)(cloudformation|cfn)\//i.test(file))
    .slice(0, 10);
  let cfnSource: string | undefined;
  for (const file of cfnCandidates) {
    const text = await readText(root, file);
    if (/AWSTemplateFormatVersion\s*:/.test(text)) {
      cfnSource = file;
      break;
    }
  }
  if (cfnSource) {
    suggestions.push({
      id: "ops-env",
      answer: "CloudFormation templates provision the infrastructure.",
      source: cfnSource,
      confidence: "medium",
    });
  }

  // Team size from git history.
  const gitAuthors = await gitAuthorCount(root);
  if (gitAuthors !== null) {
    suggestions.push({
      id: "arch-team",
      answer: `${gitAuthors} contributor(s) in git history.`,
      source: "git shortlog",
      confidence: gitAuthors > 1 ? "medium" : "low",
    });
  }

  // Architecture decision records.
  const adrFiles = files.filter((file) =>
    /(^|\/)(adr|adrs|decisions|architecture-decision-records)\/.+\.md$/i.test(file),
  );
  const decisionCandidates: DecisionCandidate[] = [];
  for (const file of adrFiles.slice(0, 50)) {
    const text = await readText(root, file);
    if (text) decisionCandidates.push(adrCandidate(file, text));
  }

  const merged = mergeSuggestions(suggestions);
  const facts = buildFacts(files, gitAuthors);
  const evidenceFile = evidencePath(root);
  await fs.mkdir(path.dirname(evidenceFile), { recursive: true });
  await fs.writeFile(
    evidenceFile,
    JSON.stringify(
      { generatedAt: new Date().toISOString(), root, truncated, suggestions: merged, decisionCandidates, facts, notes },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  return { root, truncated, suggestions: merged, decisionCandidates, facts, notes, evidenceFile };
}

export interface ApplySuggestionsResult {
  applied: number;
  /** Suggestions whose question is not relevant to this project. */
  skipped: string[];
}

/**
 * Mark open checklist items as `suggested` from evidence. Never overwrites an
 * answered item. Creates a missing item from the question bank when the evidence
 * proves the question is relevant.
 */
export function applySuggestions(spec: Spec, suggestions: EvidenceSuggestion[]): ApplySuggestionsResult {
  const defs = new Map(QUESTION_BANK.map((def) => [def.id, def]));
  const seededAreas = new Set(areasForType(spec.project.type));
  const index = new Map<string, ChecklistItem>();
  for (const area of AREA_IDS) {
    for (const item of spec.areas[area].checklist) index.set(item.id, item);
  }

  let applied = 0;
  const skipped: string[] = [];
  for (const suggestion of suggestions) {
    const existing = index.get(suggestion.id);
    if (existing) {
      // Only fill unanswered items; confirmed and N/A answers win.
      if (existing.status !== "open") continue;
      existing.status = "suggested";
      existing.answer = suggestion.answer;
      existing.source = suggestion.source;
      applied++;
      continue;
    }

    const def = defs.get(suggestion.id);
    if (!def || !seededAreas.has(def.area) || (def.projectTypes && !def.projectTypes.includes(spec.project.type))) {
      skipped.push(suggestion.id);
      continue;
    }
    const created: ChecklistItem = {
      id: def.id,
      q: def.question,
      status: "suggested",
      answer: suggestion.answer,
      source: suggestion.source,
    };
    spec.areas[def.area].checklist.push(created);
    index.set(created.id, created);
    applied++;
  }
  return { applied, skipped };
}

export function confirmSuggestions(spec: Spec, updates: Confirmation[]): { updated: number; unknown: string[] } {
  const index = new Map<string, ChecklistItem>();
  for (const area of AREA_IDS) {
    for (const item of spec.areas[area].checklist) index.set(item.id, item);
  }
  let updated = 0;
  const unknown: string[] = [];
  for (const update of updates) {
    const item = index.get(update.id);
    if (!item) {
      unknown.push(update.id);
      continue;
    }
    if (update.decision === "reject") {
      item.status = "open";
      item.answer = "";
      delete item.source;
    } else {
      if (update.decision === "edit" && typeof update.answer === "string") item.answer = update.answer;
      item.status = "answered";
    }
    updated++;
  }
  return { updated, unknown };
}
