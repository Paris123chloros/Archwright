export type AreaId = "product" | "data" | "architecture" | "security" | "governance" | "ops";
export const AREA_IDS: AreaId[] = ["product", "data", "architecture", "security", "governance", "ops"];

export type ProjectType = "web-app" | "api" | "mobile" | "library" | "data-ml" | "other";
export type AnswerStatus = "open" | "answered" | "na";
export type Priority = "critical" | "high" | "medium" | "low";

export interface ChecklistItem {
  id: string;
  q: string;
  status: AnswerStatus;
  answer?: string;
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
}

export interface Feature {
  id: string;
  date: string;
  name: string;
  description: string;
  areas: AreaId[];
}

export interface Spec {
  version: 1;
  project: ProjectInfo;
  stack: Stack;
  compliance: string[];
  team: Team;
  invariants: Invariant[];
  areas: Record<AreaId, AreaState>;
  decisions: Decision[];
  features: Feature[];
  generatedAt: string | null;
}

export interface GraphNode {
  path: string;
  reads: AreaId[];
  relevant_when: string[];
  owns_invariants: string[];
}

export interface Graph {
  version: 1;
  root: string;
  nodes: Record<AreaId, GraphNode>;
}

export interface QuestionDef {
  id: string;
  area: AreaId;
  question: string;
  projectTypes?: ProjectType[];
  relevantWhen?: string[];
}

export interface ConfidenceReport {
  perArea: Record<AreaId, number>;
  overall: number;
  threshold: number;
  meetsThreshold: boolean;
  underSpecified: AreaId[];
}
