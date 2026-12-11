import { AreaId, Graph } from "../types.js";

export interface ContextResult {
  nodes: AreaId[];
  /** The docs backing each matched node, so callers can read the right files. */
  paths: Partial<Record<AreaId, string[]>>;
  reason: Record<string, string>;
  invariantsHint: string;
  /** Ready-to-follow instructions for the agent, derived from the read set. */
  instructions: { always: string; read: string };
}

export interface ContextOptions {
  /** Areas to force into the read set, regardless of keyword matching. */
  areas?: AreaId[];
}

/**
 * Small synonym groups so natural phrasing ("login is broken") routes to the
 * right area without the user having to speak in the graph's own vocabulary.
 */
const SYNONYM_GROUPS: string[][] = [
  [
    "auth",
    "authentication",
    "authorize",
    "authorization",
    "login",
    "signin",
    "sign-in",
    "signin",
    "oauth",
    "jwt",
    "session",
    "sso",
    "password",
    "mfa",
  ],
  ["permission", "permissions", "role", "roles", "access", "acl"],
  ["secret", "secrets", "key", "keys", "credential", "credentials", "token", "tokens"],
  ["pii", "personal", "privacy", "gdpr", "sensitive", "confidential"],
  ["compliance", "hipaa", "pci", "soc2", "iso27001", "regulatory"],
  ["threat", "threats", "vulnerability", "vulnerabilities", "exploit", "attack", "security"],
  ["deploy", "deployment", "release", "ci", "cd", "pipeline", "rollout"],
  ["infra", "infrastructure", "hosting", "server", "servers", "environment", "environments"],
  ["monitor", "monitoring", "observability", "log", "logs", "logging", "metric", "metrics", "alert", "alerts"],
  ["backup", "backups", "restore", "dr", "recovery"],
  ["schema", "entity", "entities", "table", "tables", "model", "models", "migration", "migrations", "retention"],
  [
    "api",
    "endpoint",
    "endpoints",
    "route",
    "routes",
    "service",
    "services",
    "component",
    "components",
    "integration",
    "integrations",
    "stack",
  ],
  ["scope", "user", "users", "feature", "features", "nongoal", "nongoals", "goal", "goals", "success"],
  ["test", "tests", "testing", "review", "reviews", "branch", "branches", "merge", "process", "ci"],
];

const TOKEN_TO_GROUP = new Map<string, Set<string>>();
for (const group of SYNONYM_GROUPS) {
  for (const word of group) {
    const existing = TOKEN_TO_GROUP.get(word) ?? new Set<string>();
    for (const other of group) existing.add(other);
    TOKEN_TO_GROUP.set(word, existing);
  }
}

/** Very light stemming; enough to match plurals and simple verb forms. */
export function stem(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (
    word.endsWith("ses") ||
    word.endsWith("xes") ||
    word.endsWith("zes") ||
    word.endsWith("ches") ||
    word.endsWith("shes")
  ) {
    return word.slice(0, -2);
  }
  if (word.endsWith("ing") && word.length > 5) return word.slice(0, -3);
  if (word.endsWith("ed") && word.length > 4) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) return word.slice(0, -1);
  return word;
}

/** Task tokens expanded with their synonym groups and stems. */
export function expandTokens(text: string): Set<string> {
  const raw = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);
  const expanded = new Set<string>();
  for (const token of raw) {
    const stemmed = stem(token);
    expanded.add(token);
    expanded.add(stemmed);
    const group = TOKEN_TO_GROUP.get(token) ?? TOKEN_TO_GROUP.get(stemmed);
    if (group) {
      for (const word of group) {
        expanded.add(word);
        expanded.add(stem(word));
      }
    }
  }
  return expanded;
}

export function matchAreas(graph: Graph, text: string): Map<AreaId, string> {
  const lower = text.toLowerCase();
  const tokens = expandTokens(text);
  const matched = new Map<AreaId, string>();

  for (const area of Object.keys(graph.nodes) as AreaId[]) {
    const node = graph.nodes[area];
    for (const keyword of node.relevant_when) {
      const kw = keyword.toLowerCase();
      // Longer keywords may appear as substrings; short ones must match a token
      // exactly so e.g. "ci" does not match "decision".
      const hit = tokens.has(kw) || tokens.has(stem(kw)) || (kw.length >= 4 && lower.includes(kw));
      if (hit) {
        matched.set(area, `matched "${keyword}"`);
        break;
      }
    }
  }

  return matched;
}

export function expandDependencies(graph: Graph, matched: Set<AreaId>, reason: Record<string, string> = {}): void {
  const queue = [...matched];
  while (queue.length > 0) {
    const id = queue.pop() as AreaId;
    for (const dep of graph.nodes[id].reads) {
      if (!matched.has(dep)) {
        matched.add(dep);
        reason[dep] = `required by ${id}`;
        queue.push(dep);
      }
    }
  }
}

export function readSetForTask(graph: Graph, task: string, opts: ContextOptions = {}): ContextResult {
  const reason: Record<string, string> = {};
  const matched = new Set<AreaId>();

  for (const [area, why] of matchAreas(graph, task)) {
    matched.add(area);
    reason[area] = why;
  }

  for (const area of opts.areas ?? []) {
    if (!matched.has(area)) {
      matched.add(area);
      reason[area] = "explicitly requested";
    }
  }

  expandDependencies(graph, matched, reason);

  if (matched.size === 0) {
    matched.add("product");
    reason.product = "default anchor (no trigger matched)";
  }

  const paths: Partial<Record<AreaId, string[]>> = {};
  for (const area of matched) {
    const node = graph.nodes[area];
    paths[area] = node.paths && node.paths.length > 0 ? node.paths : [node.path];
  }

  const always = "Always honor the invariants in AGENTS.md before acting.";
  const readPaths = [...new Set(Object.values(paths).flat())].sort();
  return {
    nodes: [...matched],
    paths,
    reason,
    invariantsHint: always,
    instructions: {
      always,
      read:
        readPaths.length > 0
          ? `Read ${readPaths.join(", ")} before changing code; do not load unrelated nodes.`
          : "Read the matched nodes before changing code; do not load unrelated nodes.",
    },
  };
}
