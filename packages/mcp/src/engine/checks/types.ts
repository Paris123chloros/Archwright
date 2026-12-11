import { ArchwrightConfig, AreaId, Spec } from "../../types.js";

export type CheckStatus = "pass" | "fail" | "warn" | "skip";
export type CheckSeverity = "error" | "warn" | "info";

export interface RepoFacts {
  /** Detected project shapes, e.g. react-ts, django, monorepo, no-git. */
  archetypes: string[];
  languages: string[];
  manifests: string[];
  ci: string[];
  packageManagers: string[];
  packageScripts: Record<string, string>;
  dependencies: string[];
  hasGit: boolean;
  hasTests: boolean;
  hasLockfile: boolean;
  hasReadme: boolean;
  hasCodeowners: boolean;
  envFiles: string[];
  committedEnv: string[];
  ignoredEnv: string[];
  fileCount: number;
  truncated: boolean;
}

export interface CheckOutcome {
  status: CheckStatus;
  message: string;
  evidence?: string[];
}

export interface CheckContext {
  root: string;
  spec: Spec | null;
  config: ArchwrightConfig;
  facts: RepoFacts;
  /** Repo-relative files, using forward slashes. */
  files: string[];
  read(rel: string): Promise<string>;
}

export interface ConformanceCheck {
  id: string;
  title: string;
  area: AreaId;
  severity: CheckSeverity;
  /** `core` always runs; other packs run when detected or explicitly enabled. */
  pack: string;
  /** Whether the pack applies to this repository. Core checks omit this. */
  applies?: (facts: RepoFacts) => boolean;
  run: (ctx: CheckContext) => CheckOutcome | Promise<CheckOutcome>;
}
