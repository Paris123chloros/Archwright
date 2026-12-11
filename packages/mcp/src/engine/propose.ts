import { Priority, Spec } from "../types.js";
import { applicableControls } from "../data/frameworks.js";

export interface ArchLayer {
  layer: string;
  recommended: string[];
  rationale: string;
}

export interface GovernanceItem {
  id: string;
  category: string;
  description: string;
  rationale: string;
}

export interface SecurityControlItem {
  id: string;
  title: string;
  priority: Priority;
  source: string;
  description: string;
}

export interface Proposal {
  summary: string;
  architecture: { style: string; layers: ArchLayer[]; structure: string[] };
  security: SecurityControlItem[];
  governance: GovernanceItem[];
  data: string[];
  ops: string[];
}

export function securityControlsFor(spec: Spec): SecurityControlItem[] {
  return applicableControls(spec).map((c) => ({
    id: c.id,
    title: c.title,
    priority: c.priority,
    source: c.source,
    description: c.description,
  }));
}

export function governanceFor(spec: Spec): GovernanceItem[] {
  const size = spec.team.size;
  const governance: GovernanceItem[] = [
    {
      id: "GOV-PR",
      category: "review",
      description:
        size !== null && size <= 3
          ? "Require at least one approving review before merge; a solo maintainer may self-merge with a recorded rationale."
          : "Require at least one approving review before merge for all changes.",
      rationale: "Peer review catches defects and shares knowledge.",
    },
    {
      id: "GOV-CI",
      category: "process",
      description: "Block merges on failing build, type-check, and tests.",
      rationale: "Prevents broken code from reaching main.",
    },
    {
      id: "GOV-TEST",
      category: "process",
      description: "Every change includes or updates tests for new behavior.",
      rationale: "Keeps the suite meaningful as the project grows.",
    },
    {
      id: "GOV-DOCS",
      category: "process",
      description: "Update the relevant archwright node and append a decision when a durable choice changes.",
      rationale: "Prevents context rot and keeps the agent aligned.",
    },
    {
      id: "GOV-DECISIONS",
      category: "process",
      description: "Record non-trivial decisions in docs/decisions.md with the reason (why), not just the what.",
      rationale: "Preserves rationale so future work stays consistent.",
    },
  ];
  if (size !== null && size >= 8) {
    governance.push({
      id: "GOV-RELEASE",
      category: "deployment",
      description: "Use staged environments and versioned releases with rollback plans.",
      rationale: "Larger teams need coordination and safe rollback.",
    });
  }
  return governance;
}

function has(arr: string[]): boolean {
  return arr.filter((x) => x.trim().length > 0).length > 0;
}

function stackOrDefault(spec: Spec): ArchLayer[] {
  const s = spec.stack;
  const layers: ArchLayer[] = [];

  if (spec.project.type !== "library" && spec.project.type !== "api") {
    if (has(s.frontend)) {
      layers.push({ layer: "Frontend", recommended: s.frontend, rationale: "User-provided frontend stack." });
    } else {
      const rec = spec.project.type === "mobile" ? ["React Native (Expo)"] : ["React + Next.js (TypeScript)"];
      layers.push({
        layer: "Frontend",
        recommended: rec,
        rationale: "Mainstream, well-supported choice with strong ecosystem and TypeScript support.",
      });
    }
  }

  if (has(s.backend)) {
    layers.push({ layer: "Backend", recommended: s.backend, rationale: "User-provided backend stack." });
  } else {
    const rec = spec.project.type === "data-ml" ? ["Python + FastAPI"] : ["Node.js + TypeScript (Fastify or NestJS)"];
    layers.push({
      layer: "Backend",
      recommended: rec,
      rationale: "Strong typing and mature tooling; a good fit for API-driven applications.",
    });
  }

  if (has(s.database)) {
    layers.push({ layer: "Database", recommended: s.database, rationale: "User-provided data store." });
  } else if (spec.project.type !== "library") {
    layers.push({
      layer: "Database",
      recommended: ["PostgreSQL"],
      rationale: "Reliable relational store with strong transactional guarantees and JSON support.",
    });
  }

  if (has(s.infra)) {
    layers.push({ layer: "Infrastructure", recommended: s.infra, rationale: "User-provided hosting/infrastructure." });
  } else if (spec.project.type !== "library") {
    layers.push({
      layer: "Infrastructure",
      recommended: ["Managed platform (Fly.io / Render / Vercel) with managed Postgres"],
      rationale: "Low operational overhead to start; scale later as needed.",
    });
  }

  return layers;
}

function architectureStyle(spec: Spec): string {
  const size = spec.team.size ?? 3;
  if (size <= 3) return "Modular monolith (single deployable, clear internal modules)";
  if (size <= 8) return "Modular monolith with service-ready boundaries";
  return "Service-oriented architecture with independent deployables";
}

function structureFor(spec: Spec): string[] {
  if (spec.project.type === "library") return ["/src", "/src/index.ts", "/test", "/package.json", "/README.md"];
  if (spec.project.type === "api")
    return ["/src", "/src/routes", "/src/services", "/src/db", "/src/middleware", "/test", "/.env.example"];
  return ["/src", "/src/app", "/src/components", "/src/lib", "/src/api", "/src/db", "/test", "/.env.example"];
}

export function propose(spec: Spec): Proposal {
  const controls = securityControlsFor(spec);
  const governance = governanceFor(spec);

  const data: string[] = [
    "Define the core entities and their relationships up front.",
    "Use migrations for all schema changes; never edit production schemas by hand.",
    "Record qualification state (implemented, tested, deployed, gated) as durable memory so recall can surface it.",
  ];
  if (mentionsSensitive(spec)) {
    data.push("Classify personal/sensitive fields, minimize collection, and encrypt them at rest.");
    data.push("Define retention and deletion rules for personal data.");
  }

  const ops: string[] = [
    "Provide local development via a single documented command.",
    "Automate build, test, and deploy in CI.",
    "Gate merges on the deterministic conformance check; emit CI adapters with archwright_enforce.",
    "Add structured logging and basic health/error monitoring before launch.",
    "Set up automated backups and test a restore.",
  ];

  const summary =
    `Archwright proposal for ${spec.project.name || "this project"} (${spec.project.type}). ` +
    `Architecture: ${architectureStyle(spec)}. ` +
    `${controls.length} security controls, ${governance.length} governance rules.`;

  return {
    summary,
    architecture: { style: architectureStyle(spec), layers: stackOrDefault(spec), structure: structureFor(spec) },
    security: controls,
    governance,
    data,
    ops,
  };
}

function mentionsSensitive(spec: Spec): boolean {
  const haystack = [spec.project.description, ...spec.compliance].join(" ").toLowerCase();
  return /pii|personal|patient|payment|gdpr|hipaa|privacy/.test(haystack);
}
