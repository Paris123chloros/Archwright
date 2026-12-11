import { createHash } from "node:crypto";
import { Spec } from "../types.js";

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) out[key] = sortValue(source[key]);
    return out;
  }
  return value;
}

/** Stable sha256 of any JSON value, with object keys sorted recursively. */
export function stableHash(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(sortValue(value)))
    .digest("hex");
}

/**
 * Stable hash of the semantic spec content. Volatile fields (generation
 * timestamps, the stored hash itself, derived confidence, and memory) are
 * excluded so drift can tell whether the charter docs need regeneration.
 * Memory is durable context, not generated documentation, so recording it
 * must not make the docs look stale.
 */
export function specHash(spec: Spec): string {
  const clone = JSON.parse(JSON.stringify(spec)) as Record<string, unknown>;
  delete clone.generatedAt;
  delete clone.generatedHash;
  delete clone.memory;
  const areas = clone.areas as Record<string, { confidence?: number }>;
  for (const area of Object.keys(areas)) delete areas[area].confidence;
  return stableHash(clone);
}
