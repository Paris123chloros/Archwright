const DEFAULT_DOCS_DIR = "docs";
const DEFAULT_AGENTS_FILE = "AGENTS.md";
const DEFAULT_BACKUP_RETENTION = 10;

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
