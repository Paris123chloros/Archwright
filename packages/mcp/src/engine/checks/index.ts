import { ArchwrightConfig } from "../../types.js";
import { CORE_CHECKS } from "./core.js";
import { PACK_CHECKS } from "./packs.js";
import { ConformanceCheck, RepoFacts } from "./types.js";

/** The full check registry: generic checks first, then opt-in packs. */
export const CHECKS: ConformanceCheck[] = [...CORE_CHECKS, ...PACK_CHECKS];

/** Core checks always run; packs run when detected or explicitly enabled. */
export function selectChecks(config: ArchwrightConfig, facts: RepoFacts): ConformanceCheck[] {
  const forced = new Set(config.conformancePacks ?? []);
  return CHECKS.filter(
    (check) => check.pack === "core" || forced.has(check.pack) || (check.applies ? check.applies(facts) : false),
  );
}

export * from "./types.js";
export * from "./facts.js";
