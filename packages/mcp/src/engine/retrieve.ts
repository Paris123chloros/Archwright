import { AREA_IDS, AreaId, Decision, Feature, MemoryEntry, MemoryKind, Spec } from "../types.js";
import { expandTokens } from "./context.js";
import { isResolved } from "./confidence.js";

export interface RecallOptions {
  kind?: MemoryKind;
  area?: AreaId;
  /** Boost entries anchored to this file or directory. */
  fileAnchor?: string;
  /** Maximum hits to return (default 5, clamped to 1-50). */
  limit?: number;
}

export interface RecallHit extends MemoryEntry {
  /** Deterministic relevance score (lexical overlap, tags, anchor, recency). */
  score: number;
  /** Query tokens that matched this entry, sorted. */
  matched: string[];
}

export interface Citation {
  id: string;
  source: string;
}

function decisionEntry(decision: Decision): MemoryEntry {
  return {
    id: decision.id,
    kind: "decision",
    text: [decision.what, decision.why].filter((part) => part.trim().length > 0).join(" — "),
    tags: [decision.area],
    area: decision.area,
    source: "docs/decisions.md",
    date: decision.date,
    ...(decision.featureId ? { featureId: decision.featureId } : {}),
  };
}

function featureEntry(feature: Feature): MemoryEntry {
  return {
    id: feature.id,
    kind: "feature",
    text: `${feature.name}: ${feature.description}`,
    tags: [...feature.areas],
    area: feature.areas[0],
    featureId: feature.id,
    source: "spec.features",
    date: feature.date,
  };
}

/**
 * Build the recall index from durable memory, recorded decisions, features,
 * and confirmed evidence answers. Everything is derived deterministically from
 * the spec; no network or model is involved.
 */
export function buildMemoryIndex(spec: Spec, memory: MemoryEntry[] = []): MemoryEntry[] {
  const entries: MemoryEntry[] = [];
  const seen = new Set<string>();
  const push = (entry: MemoryEntry) => {
    if (seen.has(entry.id)) return;
    seen.add(entry.id);
    entries.push(entry);
  };

  for (const entry of memory) push(entry);
  for (const decision of spec.decisions ?? []) push(decisionEntry(decision));
  for (const feature of spec.features ?? []) push(featureEntry(feature));

  const evidenceDate = spec.generatedAt ? spec.generatedAt.slice(0, 10) : "";
  for (const area of AREA_IDS) {
    for (const item of spec.areas[area].checklist) {
      if (!item.source || item.status !== "answered") continue;
      if (!isResolved(item)) continue;
      push({
        id: `E:${item.id}`,
        kind: "fact",
        text: (item.answer ?? "").trim(),
        tags: [area],
        area,
        source: item.source,
        date: evidenceDate,
      });
    }
  }

  return entries;
}

function normalizeAnchor(value: string | undefined): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

/** True when either anchor is the same as, or a parent directory of, the other. */
function anchorMatches(entryAnchor: string | undefined, queryAnchor: string | undefined): boolean {
  const a = normalizeAnchor(entryAnchor);
  const b = normalizeAnchor(queryAnchor);
  if (!a || !b) return false;
  return a === b || b.startsWith(`${a}/`) || a.startsWith(`${b}/`);
}

/** Deterministic day ordinal for recency; invalid or missing dates sort lowest. */
function dayNumber(date: string | undefined): number {
  if (typeof date !== "string" || date.length === 0) return 0;
  const parsed = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(parsed) ? Math.floor(parsed / 86_400_000) : 0;
}

function activeEntries(entries: MemoryEntry[]): MemoryEntry[] {
  const superseded = new Set(
    entries.map((entry) => entry.supersedes).filter((id): id is string => typeof id === "string"),
  );
  return entries.filter((entry) => !superseded.has(entry.id));
}

/**
 * Rank entries against a free-text query. Scoring is lexical only:
 * token overlap (with the context router's synonyms/stems), tag matches,
 * fileAnchor prefix matches, an exact-phrase boost, and a tiny recency nudge.
 * Ties break by date (newest first) then id, so repeated calls are stable.
 */
export function retrieve(entries: MemoryEntry[], query: string, opts: RecallOptions = {}): RecallHit[] {
  const trimmed = query.trim();
  const queryTokens = expandTokens(trimmed);
  const limit = Math.min(50, Math.max(1, Math.round(opts.limit ?? 5)));

  const hits: RecallHit[] = [];
  for (const entry of activeEntries(entries)) {
    if (opts.kind && entry.kind !== opts.kind) continue;
    if (opts.area && entry.area !== opts.area) continue;

    const haystack = [entry.text, entry.area ?? "", entry.fileAnchor ?? "", entry.featureId ?? "", ...entry.tags].join(
      " ",
    );
    const entryTokens = expandTokens(haystack);
    const tagTokens = expandTokens(entry.tags.join(" "));

    const matched = [...queryTokens].filter((token) => entryTokens.has(token)).sort();
    const tagHits = [...queryTokens].filter((token) => tagTokens.has(token));

    let relevance = matched.length * 3 + tagHits.length * 2;
    if (anchorMatches(entry.fileAnchor, opts.fileAnchor)) relevance += 10;
    if (trimmed && entry.text.toLowerCase().includes(trimmed.toLowerCase())) relevance += 5;

    // With a query, drop entries with no lexical or anchor relevance. An empty
    // query means "recent entries" and keeps everything (after filters).
    if (trimmed && relevance === 0) continue;

    hits.push({
      ...entry,
      score: relevance + dayNumber(entry.date) / 1_000_000,
      matched,
    });
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return a.id.localeCompare(b.id);
  });

  return hits.slice(0, limit);
}

/**
 * Active qualification entries grouped by status. Superseded entries are ignored,
 * and rows sort by date (newest first) then id so the ledger is deterministic.
 */
export interface QualificationLedger {
  qualified: MemoryEntry[];
  gated: MemoryEntry[];
  pending: MemoryEntry[];
  total: number;
}

export function qualificationLedger(entries: MemoryEntry[]): QualificationLedger {
  const active = activeEntries(entries)
    .filter((entry) => entry.kind === "qualification")
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return a.id.localeCompare(b.id);
    });
  const qualified = active.filter((entry) => entry.status === "qualified");
  const gated = active.filter((entry) => entry.status === "gated");
  const pending = active.filter((entry) => entry.status !== "qualified" && entry.status !== "gated");
  return { qualified, gated, pending, total: active.length };
}

/** Stable citation list for a set of recall hits, deduplicated by id and source. */
export function citationsFor(hits: RecallHit[]): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const hit of hits) {
    const key = `${hit.id}\u0000${hit.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: hit.id, source: hit.source });
  }
  return out;
}
