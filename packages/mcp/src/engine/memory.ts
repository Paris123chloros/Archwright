import { promises as fs } from "node:fs";
import path from "node:path";
import {
  AREA_IDS,
  ArchwrightConfig,
  AreaId,
  MemoryConfidence,
  MemoryEntry,
  MemoryKind,
  MemoryStatus,
  Spec,
} from "../types.js";
import { stableHash } from "./hash.js";
import { localMemoryPath } from "./spec.js";
import { memoryLocationFor } from "./paths.js";

export const MEMORY_KINDS: MemoryKind[] = [
  "decision",
  "feature",
  "fact",
  "rule",
  "gotcha",
  "qualification",
  "incident",
  "wip",
];

export const MEMORY_CONFIDENCES: MemoryConfidence[] = ["low", "medium", "high"];

export const MEMORY_STATUSES: MemoryStatus[] = ["implemented", "locally_tested", "deployed", "qualified", "gated"];

export interface MemoryEntryInput {
  kind: MemoryKind;
  text: string;
  tags?: string[];
  area?: AreaId;
  featureId?: string;
  fileAnchor?: string;
  source?: string;
  date?: string;
  supersedes?: string;
  confidence?: MemoryConfidence;
  status?: MemoryStatus;
}

export interface RecordMemoryOptions {
  /** Date applied to entries that do not carry their own (ISO `YYYY-MM-DD`). */
  date?: string;
}

export interface RecordMemoryResult {
  /** The full store after recording (existing + added). */
  entries: MemoryEntry[];
  added: MemoryEntry[];
  /** Ids of existing entries skipped because their text already exists. */
  duplicates: string[];
  /** Ids named by `supersedes` on the entries just added. */
  superseded: string[];
}

/** Local-only memory file shape. */
interface LocalMemoryFile {
  version: 1;
  entries: MemoryEntry[];
}

type Redaction = {
  pattern: RegExp;
  replacement: (substring: string, ...args: string[]) => string;
};

const REDACTIONS: Redaction[] = [
  {
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    replacement: () => "[redacted-jwt]",
  },
  { pattern: /\b(?:sk|rk|pk)-[A-Za-z0-9]{16,}\b/g, replacement: () => "[redacted-key]" },
  { pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, replacement: () => "[redacted-token]" },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/g, replacement: () => "[redacted-key]" },
  { pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/g, replacement: () => "Bearer [redacted]" },
  {
    pattern: /\b(password|passwd|pwd|secret|token|api[_-]?key)\b(\s*[:=]\s*)(["']?)[^\s"',;]{8,}/gi,
    replacement: (_match, name: string, separator: string, quote: string) => `${name}${separator}${quote}[redacted]`,
  },
  {
    pattern: /([a-z][a-z0-9+.-]*:\/\/)[^:@/\s]+:[^@/\s]+@/gi,
    replacement: (_match, scheme: string) => `${scheme}[redacted]@`,
  },
];

/** Strip obvious credentials before anything is written to the spec or disk. */
export function redactSecrets(text: string): string {
  let result = text;
  for (const redaction of REDACTIONS) {
    result = result.replace(redaction.pattern, redaction.replacement);
  }
  return result;
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Hash of normalized text, used to deduplicate entries. */
export function memoryTextHash(text: string): string {
  return stableHash(normalizeText(text));
}

function normalizeAnchor(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  return cleaned.length > 0 ? cleaned : undefined;
}

function normalizeTags(tags: string[] | undefined): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    if (typeof tag !== "string") continue;
    const cleaned = tag.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function nextMemoryId(entries: MemoryEntry[]): string {
  let max = 0;
  for (const entry of entries) {
    const match = /^M(\d+)$/i.exec(entry.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `M${max + 1}`;
}

/**
 * Record entries into a memory store. Entries whose normalized text already
 * exists are skipped (in any kind), and `supersedes` marks the older entry as
 * replaced so recall hides it. Text is redacted before it is stored.
 */
export function recordMemory(
  existing: MemoryEntry[],
  inputs: MemoryEntryInput[],
  opts: RecordMemoryOptions = {},
): RecordMemoryResult {
  const entries = [...existing];
  const hashes = new Map<string, string>();
  for (const entry of entries) hashes.set(memoryTextHash(entry.text), entry.id);

  const added: MemoryEntry[] = [];
  const duplicates: string[] = [];
  const superseded: string[] = [];
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  let next = nextMemoryId(entries);

  for (const input of inputs) {
    if (!input || typeof input.text !== "string") continue;
    const kind = MEMORY_KINDS.includes(input.kind) ? input.kind : "fact";
    const text = redactSecrets(input.text.trim());
    if (!text) continue;

    const hash = memoryTextHash(text);
    const duplicateId = hashes.get(hash);
    if (duplicateId) {
      duplicates.push(duplicateId);
      continue;
    }

    const area = input.area && AREA_IDS.includes(input.area) ? input.area : undefined;
    const fileAnchor = normalizeAnchor(input.fileAnchor);
    const confidence = input.confidence && MEMORY_CONFIDENCES.includes(input.confidence) ? input.confidence : undefined;
    const status = input.status && MEMORY_STATUSES.includes(input.status) ? input.status : undefined;

    const entry: MemoryEntry = {
      id: next,
      kind,
      text,
      tags: normalizeTags(input.tags),
      source: (input.source ?? "").trim() || "archwright_remember",
      date: (input.date ?? date).slice(0, 10),
      ...(area ? { area } : {}),
      ...(input.featureId ? { featureId: input.featureId } : {}),
      ...(fileAnchor ? { fileAnchor } : {}),
      ...(input.supersedes ? { supersedes: input.supersedes } : {}),
      ...(confidence ? { confidence } : {}),
      ...(status ? { status } : {}),
    };

    entries.push(entry);
    added.push(entry);
    hashes.set(hash, entry.id);
    if (entry.supersedes) superseded.push(entry.supersedes);
    next = nextMemoryId(entries);
  }

  return { entries, added, duplicates, superseded };
}

export async function loadLocalMemory(root: string): Promise<MemoryEntry[]> {
  try {
    const raw = await fs.readFile(localMemoryPath(root), "utf8");
    const parsed = JSON.parse(raw) as LocalMemoryFile | MemoryEntry[];
    const entries = Array.isArray(parsed) ? parsed : Array.isArray(parsed.entries) ? parsed.entries : [];
    for (const entry of entries) if (!Array.isArray(entry.tags)) entry.tags = [];
    return entries;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

export async function saveLocalMemory(root: string, entries: MemoryEntry[]): Promise<void> {
  const file = localMemoryPath(root);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const payload: LocalMemoryFile = { version: 1, entries };
  await fs.writeFile(file, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

/**
 * Memory visible to recall: the spec store plus the local store when the
 * project is configured to keep memory out of version control.
 */
export async function loadAllMemory(root: string, spec: Spec, config: ArchwrightConfig): Promise<MemoryEntry[]> {
  const repo = Array.isArray(spec.memory) ? spec.memory : [];
  if (memoryLocationFor(config) !== "local") return repo;
  return [...repo, ...(await loadLocalMemory(root))];
}
