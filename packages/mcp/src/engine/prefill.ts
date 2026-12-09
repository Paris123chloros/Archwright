import { promises as fs } from "node:fs";
import path from "node:path";
import { ProjectInfo, ProjectType, Spec, Stack } from "../types.js";
import { seedChecklist } from "./questions.js";

export type PrefillConfidence = "high" | "medium" | "low";

export interface PrefillAnswer {
  id: string;
  answer: string;
  source: string;
  confidence: PrefillConfidence;
}

const PREFILL_RANK: Record<PrefillConfidence, number> = { low: 1, medium: 2, high: 3 };

export interface Prefill {
  project: Partial<ProjectInfo>;
  stack: Partial<Stack>;
  compliance: string[];
  answers: PrefillAnswer[];
  detectedType?: ProjectType;
  notes: string[];
}

const FRONTEND: Record<string, string> = {
  react: "React",
  "react-dom": "React",
  next: "Next.js",
  vue: "Vue",
  nuxt: "Nuxt",
  svelte: "Svelte",
  "@angular/core": "Angular",
  "solid-js": "Solid",
  preact: "Preact",
};

const BACKEND: Record<string, string> = {
  express: "Express",
  fastify: "Fastify",
  "@nestjs/core": "NestJS",
  koa: "Koa",
  "@hapi/hapi": "Hapi",
  hono: "Hono",
};

const DATABASE: Record<string, string> = {
  pg: "PostgreSQL",
  postgres: "PostgreSQL",
  postgresql: "PostgreSQL",
  mysql: "MySQL",
  mysql2: "MySQL",
  mongoose: "MongoDB",
  mongodb: "MongoDB",
  prisma: "Prisma",
  "@prisma/client": "Prisma",
  "better-sqlite3": "SQLite",
  sqlite3: "SQLite",
  "drizzle-orm": "Drizzle",
  redis: "Redis",
  ioredis: "Redis",
};

const INFRA_PREFIXES = ["@aws-sdk/", "@vercel/", "@google-cloud/", "@cloudflare/"];
const INFRA: Record<string, string> = {
  "aws-sdk": "AWS",
  firebase: "Firebase",
  "firebase-admin": "Firebase",
  serverless: "Serverless",
};

const INTEGRATIONS: { match: RegExp; label: string }[] = [
  { match: /^(stripe|@stripe\/|paypal|braintree|square)$/, label: "payments" },
  { match: /^(passport|passport-.*|auth0|next-auth|@auth\/|clerk|@clerk\/|lucia)$/, label: "authentication" },
  { match: /^(nodemailer|sendgrid|@sendgrid\/|resend|postmark|mailgun)$/, label: "email" },
  { match: /^(openai|@anthropic-ai\/|@google\/generative-ai|langchain|@langchain\/)/, label: "AI" },
  { match: /^(aws-sdk|@aws-sdk\/|@google-cloud\/storage)/, label: "object storage" },
];

function uniq(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function pushUnique(target: string[], values: string[]): void {
  const merged = uniq([...target, ...values]);
  target.length = 0;
  target.push(...merged);
}

function joinStack(stack: Partial<Stack>): string {
  const parts: string[] = [];
  if (stack.frontend?.length) parts.push(`Frontend: ${stack.frontend.join(", ")}`);
  if (stack.backend?.length) parts.push(`Backend: ${stack.backend.join(", ")}`);
  if (stack.database?.length) parts.push(`Database: ${stack.database.join(", ")}`);
  if (stack.infra?.length) parts.push(`Infra: ${stack.infra.join(", ")}`);
  return parts.join("; ");
}

function detectCompliance(text: string): string[] {
  const found: string[] = [];
  if (/\bgdpr\b/i.test(text)) found.push("GDPR");
  if (/\bhipaa\b/i.test(text)) found.push("HIPAA");
  if (/\bpci(?:-?dss)?\b/i.test(text)) found.push("PCI-DSS");
  if (/\bsoc\s*2\b/i.test(text)) found.push("SOC 2");
  if (/\biso\s*27001\b/i.test(text)) found.push("ISO 27001");
  return found;
}

interface Markdown {
  title: string | null;
  description: string | null;
  sections: { heading: string; lines: string[] }[];
}

function parseMarkdown(text: string): Markdown {
  const lines = text.split(/\r?\n/);
  let title: string | null = null;
  const sections: { heading: string; lines: string[] }[] = [];
  let current: { heading: string; lines: string[] } | null = null;
  let inCode = false;

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inCode = !inCode;
      continue;
    }
    const heading = /^#{1,6}\s+(.+?)\s*$/.exec(line);
    if (!inCode && heading) {
      const text = heading[1].trim();
      if (!title && /^#\s/.test(line)) title = text;
      current = { heading: text, lines: [] };
      sections.push(current);
      continue;
    }
    if (current) current.lines.push(line);
  }

  // First paragraph under the title that is not a bullet.
  let description: string | null = null;
  const titleSection = sections[0];
  if (titleSection) {
    const para: string[] = [];
    for (const line of titleSection.lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (para.length > 0) break;
        continue;
      }
      if (/^[-*+]\s/.test(trimmed) || /^\d+\.\s/.test(trimmed)) continue;
      para.push(trimmed);
      if (para.join(" ").length > 320) break;
    }
    if (para.length > 0) description = para.join(" ").slice(0, 320);
  }

  return { title, description, sections };
}

function bullets(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const m = /^\s*(?:[-*+]|\d+\.)\s+(.+?)\s*$/.exec(line);
    if (m) out.push(m[1].trim());
  }
  return out;
}

function findSection(md: Markdown, pattern: RegExp): string[] {
  const section = md.sections.find((s) => pattern.test(s.heading));
  return section ? bullets(section.lines) : [];
}

function packageStack(deps: Record<string, string>): {
  stack: Partial<Stack>;
  detectedType?: ProjectType;
  integrations: string[];
  languages: string[];
} {
  const names = Object.keys(deps);
  const stack: Partial<Stack> = { frontend: [], backend: [], database: [], infra: [] };
  const integrations: string[] = [];

  for (const name of names) {
    if (FRONTEND[name]) pushUnique(stack.frontend!, [FRONTEND[name]]);
    if (BACKEND[name]) pushUnique(stack.backend!, [BACKEND[name]]);
    if (DATABASE[name]) pushUnique(stack.database!, [DATABASE[name]]);
    if (INFRA[name] || INFRA_PREFIXES.some((p) => name.startsWith(p))) {
      pushUnique(stack.infra!, [INFRA[name] ?? "Cloud services"]);
    }
    for (const rule of INTEGRATIONS) {
      if (rule.match.test(name)) integrations.push(rule.label);
    }
  }

  let detectedType: ProjectType | undefined;
  if (names.some((n) => n === "react-native" || n === "expo")) detectedType = "mobile";
  else if (stack.frontend && stack.frontend.length > 0) detectedType = "web-app";
  else if (stack.backend && stack.backend.length > 0) detectedType = "api";

  const languages = ["JavaScript/TypeScript"];
  if (deps.typescript || names.includes("typescript")) languages.push("TypeScript");

  return {
    stack: {
      frontend: stack.frontend ?? [],
      backend: stack.backend ?? [],
      database: stack.database ?? [],
      infra: stack.infra ?? [],
    },
    detectedType,
    integrations: uniq(integrations),
    languages,
  };
}

function pythonStack(text: string): { stack: Partial<Stack>; detectedType?: ProjectType; integrations: string[] } {
  const lower = text.toLowerCase();
  const backend: string[] = [];
  const database: string[] = [];
  const integrations: string[] = [];
  if (/fastapi/.test(lower)) backend.push("FastAPI");
  if (/django/.test(lower)) backend.push("Django");
  if (/flask/.test(lower)) backend.push("Flask");
  if (/sqlalchemy|psycopg2|psycopg/.test(lower)) database.push("PostgreSQL");
  if (/pymongo|motor/.test(lower)) database.push("MongoDB");
  if (/celery/.test(lower)) integrations.push("background jobs");
  if (/openai|anthropic|transformers|torch|tensorflow/.test(lower)) integrations.push("AI");
  return {
    stack: { frontend: [], backend: uniq(backend), database: uniq(database), infra: [] },
    detectedType: backend.length > 0 ? "api" : undefined,
    integrations: uniq(integrations),
  };
}

/**
 * Read the repository for low-risk facts we can prefill: project metadata from
 * package.json/README, stack from dependencies, and obvious checklist answers
 * from README sections. Everything is a suggestion and only fills empty fields.
 */
export async function derivePrefill(root: string, files: string[]): Promise<Prefill> {
  const prefill: Prefill = { project: {}, stack: {}, compliance: [], answers: [], notes: [] };
  const lowerFiles = files.map((f) => f.toLowerCase());

  const readmeName = files[lowerFiles.indexOf("readme.md")];
  const readme = readmeName ? await fs.readFile(path.join(root, readmeName), "utf8") : "";
  const md = readme ? parseMarkdown(readme) : null;

  if (md?.title) prefill.project.name = md.title;
  if (md?.description) prefill.project.description = md.description;

  const pkgName = files[lowerFiles.indexOf("package.json")];
  if (pkgName) {
    try {
      const pkg = JSON.parse(await fs.readFile(path.join(root, pkgName), "utf8")) as {
        name?: string;
        description?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      if (!prefill.project.name && typeof pkg.name === "string") prefill.project.name = pkg.name;
      if (typeof pkg.description === "string" && pkg.description.trim()) {
        prefill.project.description = prefill.project.description ?? pkg.description.trim();
      }
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      const detected = packageStack(deps);
      prefill.stack = detected.stack;
      if (detected.detectedType) prefill.detectedType = detected.detectedType;
      if (detected.integrations.length > 0) {
        prefill.answers.push({
          id: "arch-integrations",
          answer: detected.integrations.join(", "),
          source: "package.json dependencies",
          confidence: "high",
        });
      }
      prefill.notes.push(`Detected stack from package.json (${Object.keys(deps).length} dependencies).`);
    } catch {
      prefill.notes.push("Could not parse package.json; skipped package-based prefill.");
    }
  }

  const pyFile = files[lowerFiles.findIndex((f) => f === "requirements.txt" || f === "pyproject.toml")];
  if (pyFile) {
    try {
      const text = await fs.readFile(path.join(root, pyFile), "utf8");
      const detected = pythonStack(text);
      for (const key of ["frontend", "backend", "database", "infra"] as const) {
        const values = detected.stack[key];
        if (values && values.length > 0) {
          prefill.stack[key] = uniq([...(prefill.stack[key] ?? []), ...values]);
        }
      }
      if (!prefill.detectedType && detected.detectedType) prefill.detectedType = detected.detectedType;
      if (detected.integrations.length > 0) {
        prefill.answers.push({
          id: "arch-integrations",
          answer: detected.integrations.join(", "),
          source: pyFile,
          confidence: "medium",
        });
      }
      prefill.notes.push(`Detected Python stack from ${pyFile}.`);
    } catch {
      prefill.notes.push(`Could not parse ${pyFile}; skipped Python prefill.`);
    }
  }

  const otherManifests = ["go.mod", "cargo.toml", "gemfile", "composer.json", "pom.xml"];
  const other = otherManifests.find((m) => lowerFiles.includes(m));
  if (other) prefill.notes.push(`Found ${other}; add the runtime to the stack if it is still in use.`);

  if (md) {
    const features = findSection(md, /feature|capabilit/i);
    const users = findSection(md, /user|persona|audience|who it.?s for/i);
    const nonGoals = findSection(md, /non.?goal|out of scope|not in scope/i);
    if (features.length > 0) {
      prefill.answers.push({
        id: "product-features",
        answer: features.join("; "),
        source: "README",
        confidence: "medium",
      });
    }
    if (users.length > 0) {
      prefill.project.users = users;
      prefill.answers.push({ id: "product-users", answer: users.join("; "), source: "README", confidence: "medium" });
    }
    if (nonGoals.length > 0) {
      prefill.project.nonGoals = nonGoals;
      prefill.answers.push({
        id: "product-nongoals",
        answer: nonGoals.join("; "),
        source: "README",
        confidence: "medium",
      });
    }
    if (/pii|personal data|personally identifiable|health data|payment data/i.test(readme)) {
      prefill.answers.push({
        id: "data-pii",
        answer: "README mentions personal/sensitive data; confirm which fields and retention.",
        source: "README",
        confidence: "low",
      });
    }
    if (/database|postgres|mysql|sqlite|mongodb|sql\b/i.test(readme)) {
      prefill.answers.push({
        id: "data-integrity",
        answer: "README mentions a database; confirm consistency and storage requirements.",
        source: "README",
        confidence: "low",
      });
    }
  }

  prefill.compliance = detectCompliance(`${readme} ${prefill.project.description ?? ""}`);
  if (prefill.compliance.length > 0) {
    prefill.answers.push({
      id: "sec-compliance",
      answer: prefill.compliance.join(", "),
      source: "README/description",
      confidence: "medium",
    });
  }

  const stackAnswer = joinStack(prefill.stack);
  if (stackAnswer) {
    prefill.answers.push({ id: "arch-stack", answer: stackAnswer, source: "dependency manifests", confidence: "high" });
  }

  return prefill;
}

/**
 * Apply suggestions without clobbering anything the user already provided.
 * Only empty project fields and open checklist items are filled.
 */
export interface PrefillOptions {
  /** Only apply answers at or above this confidence (default "low"). */
  minConfidence?: PrefillConfidence;
}

/**
 * Apply suggestions without clobbering anything the user already provided.
 * Only empty project fields and open checklist items are filled.
 */
export function applyPrefill(
  spec: Spec,
  prefill: Prefill,
  opts: PrefillOptions = {},
): { fields: string[]; answers: string[] } {
  const minRank = PREFILL_RANK[opts.minConfidence ?? "low"];
  const fields: string[] = [];
  const answers: string[] = [];

  if (!spec.project.name.trim() && prefill.project.name) {
    spec.project.name = prefill.project.name;
    fields.push("project.name");
  }
  if (!spec.project.description.trim() && prefill.project.description) {
    spec.project.description = prefill.project.description;
    fields.push("project.description");
  }
  if (spec.project.type === "other" && prefill.detectedType) {
    spec.project.type = prefill.detectedType;
    fields.push("project.type");
  }
  if (spec.project.users.length === 0 && prefill.project.users?.length) {
    spec.project.users = prefill.project.users;
    fields.push("project.users");
  }
  if (spec.project.nonGoals.length === 0 && prefill.project.nonGoals?.length) {
    spec.project.nonGoals = prefill.project.nonGoals;
    fields.push("project.nonGoals");
  }

  for (const key of ["frontend", "backend", "database", "infra"] as const) {
    const values = prefill.stack[key];
    if (spec.stack[key].length === 0 && values && values.length > 0) {
      spec.stack[key] = values;
      fields.push(`stack.${key}`);
    }
  }

  if (prefill.compliance.length > 0) {
    const before = spec.compliance.length;
    spec.compliance = uniq([...spec.compliance, ...prefill.compliance]);
    if (spec.compliance.length !== before) fields.push("compliance");
  }

  // Seed first so answers can target questions that only just became relevant.
  seedChecklist(spec);

  const index = new Map<string, { status: string; answer?: string }>();
  for (const area of Object.keys(spec.areas) as (keyof typeof spec.areas)[]) {
    for (const item of spec.areas[area].checklist) index.set(item.id, item);
  }
  for (const suggestion of prefill.answers) {
    if (PREFILL_RANK[suggestion.confidence] < minRank) continue;
    const item = index.get(suggestion.id);
    if (!item || item.status !== "open") continue;
    item.status = "answered";
    item.answer = suggestion.answer;
    answers.push(suggestion.id);
  }

  return { fields, answers };
}
