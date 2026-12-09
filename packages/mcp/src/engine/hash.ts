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

/**
 * Stable hash of the semantic spec content. Volatile fields (generation
 * timestamps, the stored hash itself, and derived confidence) are excluded so
 * drift can tell whether the spec changed since the last generation.
 */
export function specHash(spec: Spec): string {
  const clone = JSON.parse(JSON.stringify(spec)) as Record<string, unknown>;
  delete clone.generatedAt;
  delete clone.generatedHash;
  const areas = clone.areas as Record<string, { confidence?: number }>;
  for (const area of Object.keys(areas)) delete areas[area].confidence;
  return createHash("sha256")
    .update(JSON.stringify(sortValue(clone)))
    .digest("hex");
}
