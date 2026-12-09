import { ProjectType, Stack } from "../types.js";

export interface Preset {
  type: ProjectType;
  stack: Partial<Stack>;
  compliance?: string[];
  reviewModel?: string;
  description: string;
}

/** Opinionated starting points so `update_project` can bootstrap in one call. */
export const PRESETS: Record<string, Preset> = {
  saas: {
    type: "web-app",
    description: "Multi-tenant web application with a relational database.",
    stack: {
      frontend: ["React + Next.js (TypeScript)"],
      backend: ["Node.js + TypeScript"],
      database: ["PostgreSQL"],
      infra: ["Managed platform (Fly.io / Render / Vercel)"],
    },
    compliance: ["OWASP-Top10"],
    reviewModel: "one reviewer",
  },
  api: {
    type: "api",
    description: "HTTP API/backend service.",
    stack: { backend: ["Node.js + TypeScript (Fastify)"], database: ["PostgreSQL"], infra: ["Managed platform"] },
    compliance: ["OWASP-Top10"],
    reviewModel: "one reviewer",
  },
  cli: {
    type: "library",
    description: "Command-line tool distributed as a package.",
    stack: { backend: ["Node.js + TypeScript"] },
    compliance: ["OWASP-Top10"],
    reviewModel: "one reviewer",
  },
  mobile: {
    type: "mobile",
    description: "Cross-platform mobile application.",
    stack: {
      frontend: ["React Native (Expo)"],
      backend: ["Node.js + TypeScript"],
      database: ["PostgreSQL"],
      infra: ["Managed platform"],
    },
    compliance: ["OWASP-Top10"],
    reviewModel: "one reviewer",
  },
  library: {
    type: "library",
    description: "Reusable library with no data storage.",
    stack: { backend: ["TypeScript"] },
    compliance: ["OWASP-Top10"],
  },
  "data-ml": {
    type: "data-ml",
    description: "Data/ML product with a Python backend.",
    stack: { backend: ["Python + FastAPI"], database: ["PostgreSQL"], infra: ["Managed platform"] },
    compliance: ["OWASP-Top10"],
    reviewModel: "one reviewer",
  },
};

export function presetNames(): string[] {
  return Object.keys(PRESETS);
}
