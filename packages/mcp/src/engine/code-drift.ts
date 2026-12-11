import { promises as fs } from "node:fs";
import { Spec } from "../types.js";
import { detectRepoFacts, CI_PROVIDERS } from "./checks/facts.js";
import { walkRepository } from "./scan.js";
import { evidencePath, loadConfig } from "./spec.js";

export interface CodeDriftReport {
  /** Evidence sources (files) that no longer exist in the repository. */
  evidenceStale: string[];
  /** Recorded charter facts that disagree with the current repository. */
  factChanges: string[];
  truncated: boolean;
  summary: string;
  ok: boolean;
}

interface EvidenceFile {
  suggestions?: { source?: string }[];
  decisionCandidates?: { from?: string }[];
}

async function readEvidence(root: string): Promise<EvidenceFile | null> {
  try {
    return JSON.parse(await fs.readFile(evidencePath(root), "utf8")) as EvidenceFile;
  } catch {
    return null;
  }
}

/** Labels such as "git shortlog" or "dependency manifests" are not paths. */
function looksLikePath(value: string | undefined): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  return !/\s/.test(value) && /[./]/.test(value);
}

function findAnswer(spec: Spec, id: string): string {
  for (const area of Object.keys(spec.areas) as (keyof Spec["areas"])[]) {
    const item = spec.areas[area].checklist.find((entry) => entry.id === id);
    if (item && (item.answer ?? "").trim().length > 0) return (item.answer ?? "").trim();
  }
  return "";
}

/** Ignore boilerplate answers such as "answer" used by tests and early charters. */
function isMeaningful(answer: string): boolean {
  return answer.trim().length >= 8 && !/^(answer|test|tbd|n\/a)$/i.test(answer.trim());
}

/**
 * Compare the repository with the evidence and facts recorded in the charter.
 * This is deterministic and read-only: it reports code↔evidence drift so
 * `archwright_sync` and `archwright_next` can recommend a rescan.
 */
export async function detectCodeDrift(spec: Spec, root: string): Promise<CodeDriftReport> {
  const config = await loadConfig(root);
  const { files, truncated } = await walkRepository(root, { maxFiles: config.maxScanFiles });
  const facts = await detectRepoFacts(root, files, truncated);

  const evidence = await readEvidence(root);
  const sources = new Set<string>();
  for (const suggestion of evidence?.suggestions ?? []) {
    if (looksLikePath(suggestion.source)) sources.add(suggestion.source);
  }
  for (const candidate of evidence?.decisionCandidates ?? []) {
    if (looksLikePath(candidate.from)) sources.add(candidate.from);
  }
  const evidenceStale = [...sources].filter((source) => !files.includes(source)).sort();

  const factChanges: string[] = [];
  const ciAnswer = findAnswer(spec, "ops-cicd");
  if (isMeaningful(ciAnswer) && facts.ci.length > 0) {
    const labels = facts.ci.map((id) => CI_PROVIDERS.find((provider) => provider.id === id)?.label ?? id);
    if (!labels.some((label) => ciAnswer.toLowerCase().includes(label.toLowerCase()))) {
      factChanges.push(`ops-cicd records "${ciAnswer}" but the repo uses ${labels.join(", ")}.`);
    }
  }

  const iacAnswer = findAnswer(spec, "ops-env");
  if (isMeaningful(iacAnswer)) {
    const hasDocker = files.some((file) => /(^|\/)(Dockerfile|docker-compose\.ya?ml)$/i.test(file));
    const hasK8s = files.some((file) => /(^|\/)(k8s|kubernetes|helm|charts|deploy)\/.*\.ya?ml$/i.test(file));
    const hasTerraform = files.some((file) => /\.tf$/i.test(file));
    const detected = [hasDocker ? "Docker" : "", hasK8s ? "Kubernetes" : "", hasTerraform ? "Terraform" : ""].filter(
      Boolean,
    );
    const mentioned = ["Docker", "Kubernetes", "Terraform"].filter((tool) =>
      iacAnswer.toLowerCase().includes(tool.toLowerCase()),
    );
    const missing = mentioned.filter((tool) => !detected.includes(tool));
    if (missing.length > 0) {
      factChanges.push(`ops-env mentions ${missing.join(", ")} but no matching IaC files were found.`);
    }
  }

  const ok = evidenceStale.length === 0 && factChanges.length === 0;
  const summary = ok
    ? "Code, evidence, and recorded facts are consistent."
    : `${evidenceStale.length} evidence source(s) no longer exist; ${factChanges.length} recorded fact(s) differ from the repo.`;

  return { evidenceStale, factChanges, truncated, summary, ok };
}
