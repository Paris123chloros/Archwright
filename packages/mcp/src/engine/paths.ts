import { AREA_IDS, AreaId, ArchwrightConfig, DocAuthority, GenerateMode, MemoryLocation } from "../types.js";
import { normalizeMinAnswerLength, normalizeThreshold } from "./confidence.js";

const DEFAULT_DOCS_DIR = "docs";
const DEFAULT_AGENTS_FILE = "AGENTS.md";
const DEFAULT_BACKUP_RETENTION = 10;
const DEFAULT_GENERATE_MODE: GenerateMode = "write";

/** Stable config schema version, independent of the package version. */
export const CONFIG_VERSION = 1;

/** Default cap on files visited by a repository scan. */
export const DEFAULT_MAX_SCAN_FILES = 200_000;

/** Clamp a configured scan cap to a safe range; invalid input falls back to the default. */
export function normalizeMaxScanFiles(value?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_MAX_SCAN_FILES;
  return Math.min(1_000_000, Math.max(100, Math.round(value)));
}

function isSafeRelative(value: string): boolean {
  if (!value) return false;
  if (value.startsWith("/") || /^[a-zA-Z]:/.test(value)) return false;
  return !value.split("/").some((segment) => segment === ".." || segment === "");
}

/** Normalize a configured docs directory, falling back to "docs" when unsafe. */
export function normalizeDocsDir(value?: string): string {
  if (value === undefined) return DEFAULT_DOCS_DIR;
  const cleaned = value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  return isSafeRelative(cleaned) ? cleaned : DEFAULT_DOCS_DIR;
}

/** Normalize the root charter filename, falling back to "AGENTS.md" when unsafe. */
export function normalizeAgentsFile(value?: string): string {
  if (value === undefined) return DEFAULT_AGENTS_FILE;
  const cleaned = value.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  return isSafeRelative(cleaned) ? cleaned : DEFAULT_AGENTS_FILE;
}

export function normalizeBackupRetention(value?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_BACKUP_RETENTION;
  return Math.min(100, Math.max(1, Math.round(value)));
}

export function isGenerateMode(value: unknown): value is GenerateMode {
  return value === "suggest" || value === "diff" || value === "write";
}

export function isMemoryLocation(value: unknown): value is MemoryLocation {
  return value === "repo" || value === "local";
}

/** Effective memory location; `repo` (committed spec) unless explicitly local. */
export function memoryLocationFor(config: ArchwrightConfig): MemoryLocation {
  return config.memoryLocation === "local" ? "local" : "repo";
}

/** Accept a known generate mode, otherwise fall back (default is the legacy `write`). */
export function normalizeGenerateMode(value: unknown, fallback: GenerateMode = DEFAULT_GENERATE_MODE): GenerateMode {
  return isGenerateMode(value) ? value : fallback;
}

function uniq(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = value.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(value);
    }
  }
  return out;
}

/**
 * Normalize per-area doc paths: trim, unify separators, drop unsafe or absolute paths,
 * and dedupe. Returns `undefined` when no usable entry remains.
 */
export function normalizeDocPaths(
  value?: Partial<Record<AreaId, string[]>>,
): Partial<Record<AreaId, string[]>> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const out: Partial<Record<AreaId, string[]>> = {};
  let any = false;
  for (const area of AREA_IDS) {
    const paths = value[area];
    if (!Array.isArray(paths)) continue;
    const cleaned = uniq(
      paths
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim().replace(/\\/g, "/").replace(/^\.\//, ""))
        .filter((entry) => isSafeRelative(entry)),
    );
    if (cleaned.length > 0) {
      out[area] = cleaned;
      any = true;
    }
  }
  return any ? out : undefined;
}

/** Normalize pack ids: trim, lowercase, dedupe, and drop empty entries. */
export function normalizeConformancePacks(value?: string[]): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const cleaned = uniq(
    value
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0),
  );
  return cleaned.length > 0 ? cleaned : undefined;
}

/** Normalize per-area doc authority, keeping only `external`/`managed` values. */
export function normalizeManaged(
  value?: Partial<Record<AreaId, DocAuthority>>,
): Partial<Record<AreaId, DocAuthority>> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const out: Partial<Record<AreaId, DocAuthority>> = {};
  let any = false;
  for (const area of AREA_IDS) {
    const authority = value[area];
    if (authority === "external" || authority === "managed") {
      out[area] = authority;
      any = true;
    }
  }
  return any ? out : undefined;
}

/** The authority for an area's docs; unset means Archwright manages them. */
export function docAuthorityFor(config: ArchwrightConfig, area: AreaId): DocAuthority {
  return config.managed?.[area] ?? "managed";
}

/** The docs backing an area; configured paths win, otherwise the generated default. */
export function docPathsFor(config: ArchwrightConfig, area: AreaId): string[] {
  const configured = config.docPaths?.[area];
  if (configured && configured.length > 0) return configured;
  return [`${normalizeDocsDir(config.docsDir)}/${area}.md`];
}

/**
 * Normalize a config object in place-free fashion: clamp numeric fields, sanitize paths,
 * and drop invalid values without injecting defaults. Unknown keys are preserved.
 */
export function normalizeConfig(config: ArchwrightConfig): ArchwrightConfig {
  const out: ArchwrightConfig = { ...config };
  if (out.configVersion !== undefined && (!Number.isInteger(out.configVersion) || out.configVersion < 1)) {
    delete out.configVersion;
  }
  if (out.confidenceThreshold !== undefined) out.confidenceThreshold = normalizeThreshold(out.confidenceThreshold);
  if (out.minAnswerLength !== undefined) out.minAnswerLength = normalizeMinAnswerLength(out.minAnswerLength);
  if (out.backupRetention !== undefined) out.backupRetention = normalizeBackupRetention(out.backupRetention);
  if (out.docsDir !== undefined) out.docsDir = normalizeDocsDir(out.docsDir);
  if (out.agentsFile !== undefined) out.agentsFile = normalizeAgentsFile(out.agentsFile);
  // Drop an unknown mode rather than silently choosing a possibly-destructive default.
  if (out.generateMode !== undefined && !isGenerateMode(out.generateMode)) delete out.generateMode;
  if (out.memoryLocation !== undefined && !isMemoryLocation(out.memoryLocation)) delete out.memoryLocation;
  if (out.maxScanFiles !== undefined) {
    if (typeof out.maxScanFiles !== "number" || !Number.isFinite(out.maxScanFiles)) delete out.maxScanFiles;
    else out.maxScanFiles = normalizeMaxScanFiles(out.maxScanFiles);
  }

  const docPaths = normalizeDocPaths(out.docPaths);
  if (docPaths) out.docPaths = docPaths;
  else delete out.docPaths;

  const managed = normalizeManaged(out.managed);
  if (managed) out.managed = managed;
  else delete out.managed;

  const packs = normalizeConformancePacks(out.conformancePacks);
  if (packs) out.conformancePacks = packs;
  else delete out.conformancePacks;

  return out;
}
