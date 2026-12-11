export type AreaId = "product" | "data" | "architecture" | "security" | "governance" | "ops";
export const AREA_IDS: AreaId[] = ["product", "data", "architecture", "security", "governance", "ops"];

export type ProjectType = "web-app" | "api" | "mobile" | "library" | "data-ml" | "other";
export type AnswerStatus = "open" | "answered" | "na" | "suggested";
export type Priority = "critical" | "high" | "medium" | "low";

export interface ChecklistItem {
  id: string;
  q: string;
  status: AnswerStatus;
  answer?: string;
  /** Where an evidence-backed answer came from (file path, git, etc.). */
  source?: string;
}

export interface AreaState {
  confidence: number;
  checklist: ChecklistItem[];
}

export interface Invariant {
  id: string;
  text: string;
  owner: AreaId;
}

export interface ProjectInfo {
  name: string;
  type: ProjectType;
  description: string;
  users: string[];
  scale: string;
  nonGoals: string[];
}

export interface Stack {
  frontend: string[];
  backend: string[];
  database: string[];
  infra: string[];
}

export interface Team {
  size: number | null;
  reviewModel: string;
}

export interface Decision {
  id: string;
  date: string;
  area: AreaId;
  what: string;
  why: string;
  /** Optional feature this decision belongs to. */
  featureId?: string;
}

export type FeatureStatus = "proposed" | "designed" | "building" | "shipped";

export type MemoryKind = "decision" | "feature" | "fact" | "rule" | "gotcha" | "qualification" | "incident" | "wip";

export type MemoryConfidence = "low" | "medium" | "high";

export type MemoryStatus = "implemented" | "locally_tested" | "deployed" | "qualified" | "gated";

export interface MemoryEntry {
  id: string;
  kind: MemoryKind;
  text: string;
  tags: string[];
  area?: AreaId;
  featureId?: string;
  /** Glob-ish file or directory the entry applies to (prefix matched). */
  fileAnchor?: string;
  /** Where the entry came from (file path, tool, conversation, etc.). */
  source: string;
  date: string;
  /** Id of the entry this one replaces; superseded entries are hidden from recall. */
  supersedes?: string;
  confidence?: MemoryConfidence;
  status?: MemoryStatus;
}

export interface FeatureAnswer {
  question: string;
  answer: string;
  date?: string;
}

export interface Feature {
  id: string;
  date: string;
  name: string;
  description: string;
  areas: AreaId[];
  status?: FeatureStatus;
  answers: FeatureAnswer[];
  decisionIds: string[];
}

export interface Spec {
  /** Bumped by `migrateSpec`; v1 charters upgrade to v2 on load. */
  version: number;
  project: ProjectInfo;
  stack: Stack;
  compliance: string[];
  team: Team;
  invariants: Invariant[];
  areas: Record<AreaId, AreaState>;
  decisions: Decision[];
  features: Feature[];
  /** Durable project memory (facts, gotchas, rules, qualifications). */
  memory: MemoryEntry[];
  generatedAt: string | null;
  /** Hash of the spec content at generation time, used to classify drift. */
  generatedHash?: string | null;
}

export interface GraphNode {
  /** Primary doc for this area (first entry of `paths`). */
  path: string;
  /** All docs backing this area when configured; defaults to the single generated path. */
  paths?: string[];
  reads: AreaId[];
  relevant_when: string[];
  owns_invariants: string[];
}

export interface Graph {
  version: 1;
  root: string;
  nodes: Record<AreaId, GraphNode>;
  /** Path to the decisions log (optional for backwards compatibility). */
  decisions?: string;
}

export interface QuestionDef {
  id: string;
  area: AreaId;
  question: string;
  projectTypes?: ProjectType[];
  relevantWhen?: string[];
}

export interface OpenItem {
  area: AreaId;
  id: string;
  q: string;
  /** Why the item still blocks: open, answered too briefly, or awaiting confirmation. */
  reason?: "open" | "short" | "suggested";
}

export interface ConfidenceReport {
  perArea: Record<AreaId, number>;
  overall: number;
  threshold: number;
  meetsThreshold: boolean;
  underSpecified: AreaId[];
  /** Every checklist item still blocking the threshold, so callers can list the exact gaps. */
  openItems: OpenItem[];
  /** How much of the charter is backed by evidence (suggested or confirmed). */
  evidenceCoverage: {
    suggested: number;
    confirmed: number;
    total: number;
    percent: number;
  };
}

/** How `archwright_generate` behaves: plan-only vs. writing to disk. */
export type GenerateMode = "suggest" | "diff" | "write";

/** Whether Archwright owns a doc (`managed`) or must not modify it (`external`). */
export type DocAuthority = "external" | "managed";

/** Where memory is stored: in the committed spec, or in a local-only file. */
export type MemoryLocation = "repo" | "local";

export interface ArchwrightConfig {
  /** Config schema version; see CONFIG_VERSION. */
  configVersion?: number;
  /** Confidence required before generation is allowed (50-100). Defaults to 95. */
  confidenceThreshold?: number;
  /** Minimum characters for an answer to count as resolved (1-50). Defaults to 3. */
  minAnswerLength?: number;
  /** How many backup snapshots to keep. Defaults to 10. */
  backupRetention?: number;
  /** Directory for generated charter docs. Defaults to "docs". */
  docsDir?: string;
  /** Root charter file. Defaults to "AGENTS.md". */
  agentsFile?: string;
  /** Preferred locale for questions ("en" by default; "es" is bundled). */
  locale?: string;
  /** Default behavior for `archwright_generate`; unset lets callers choose (adopt => suggest). */
  generateMode?: GenerateMode;
  /** Authoritative docs per area; generation routes here and never replaces external ones. */
  docPaths?: Partial<Record<AreaId, string[]>>;
  /** Whether Archwright owns (`managed`) or must not modify (`external`) each area's docs. */
  managed?: Partial<Record<AreaId, DocAuthority>>;
  /** Keep memory in the spec (`repo`) or in `.archwright/memory.local.json` (`local`). */
  memoryLocation?: MemoryLocation;
  /** Maximum files a repository scan may visit (100-1,000,000). Defaults to 200000. */
  maxScanFiles?: number;
  /** Additional conformance packs to run even when their archetype is not detected. */
  conformancePacks?: string[];
}

export interface ResetOptions {
  all?: boolean;
  area?: AreaId;
  ids?: string[];
}
