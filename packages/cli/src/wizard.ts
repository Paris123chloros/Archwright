import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import {
  applyAnswers,
  computeConfidence,
  emptySpec,
  generate,
  loadConfig,
  loadSpec,
  propose,
  saveSpec,
  seedChecklist,
  selectQuestions,
  updateProject,
} from "archwright-mcp";
import type { ProjectInfo, ProjectType } from "archwright-mcp";

export interface WizardIO {
  ask(prompt: string): Promise<string>;
  say(message: string): void;
}

export interface WizardOptions {
  /** Skip the final confirmation and generate if the user reached the threshold. */
  yes?: boolean;
}

export interface WizardResult {
  root: string;
  overall: number;
  generated: boolean;
}

const TYPES: ProjectType[] = ["web-app", "api", "mobile", "library", "data-ml", "other"];

function normalizeType(value: string): ProjectType | undefined {
  const v = value.trim().toLowerCase();
  return TYPES.find((t) => t === v);
}

function splitList(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * A guided, dependency-free setup that runs the engine without an MCP agent.
 * Accepts an injected IO object so the flow can be tested with scripted input.
 */
export async function runWizard(root: string, io: WizardIO, opts: WizardOptions = {}): Promise<WizardResult> {
  io.say("Archwright setup wizard");
  let spec = await loadSpec(root);
  if (!spec) {
    spec = emptySpec();
    await saveSpec(root, spec);
    io.say("Created .archwright/spec.json");
  }

  const name = (await io.ask(`Project name${spec.project.name ? ` [${spec.project.name}]` : ""}: `)).trim();
  const typeRaw = (await io.ask(`Project type (${TYPES.join(", ")}) [${spec.project.type}]: `)).trim();
  const description = (
    await io.ask(`One-line description${spec.project.description ? ` [${spec.project.description}]` : ""}: `)
  ).trim();
  const users = (
    await io.ask(
      `Primary users (comma-separated)${spec.project.users.length ? ` [${spec.project.users.join(", ")}]` : ""}: `,
    )
  ).trim();
  const scale = (
    await io.ask(`Expected scale (e.g. first 1,000 users)${spec.project.scale ? ` [${spec.project.scale}]` : ""}: `)
  ).trim();
  const nonGoals = (
    await io.ask(
      `Non-goals (comma-separated)${spec.project.nonGoals.length ? ` [${spec.project.nonGoals.join(", ")}]` : ""}: `,
    )
  ).trim();

  const project: Partial<ProjectInfo> = {};
  if (name) project.name = name;
  if (description) project.description = description;
  if (users) project.users = splitList(users);
  if (scale) project.scale = scale;
  if (nonGoals) project.nonGoals = splitList(nonGoals);

  const type = normalizeType(typeRaw);
  if (typeRaw && !type) io.say(`Unknown project type "${typeRaw}"; keeping ${spec.project.type}.`);
  if (type) project.type = type;

  if (Object.keys(project).length > 0) {
    try {
      updateProject(spec, { project });
    } catch (err) {
      io.say(`Could not save project details: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const config = await loadConfig(root);
  seedChecklist(spec, config.locale);
  await saveSpec(root, spec);

  io.say('\nAnswer the questions below. Press Enter to mark one N/A, or type "done" to stop.\n');

  let stopped = false;
  for (let round = 0; round < 50 && !stopped; round++) {
    const current = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
    if (current.meetsThreshold) break;

    const batches = selectQuestions(spec, { limit: 6 });
    if (batches.length === 0) break;

    for (const batch of batches) {
      io.say(`— ${batch.area} (${batch.confidence}%) —`);
      for (const item of batch.items) {
        const raw = (await io.ask(`${item.q}\n> `)).trim();
        if (raw.toLowerCase() === "done") {
          stopped = true;
          break;
        }
        applyAnswers(spec, [raw ? { id: item.id, answer: raw, status: "answered" } : { id: item.id, status: "na" }]);
      }
      if (stopped) break;
    }

    await saveSpec(root, spec);
    const updated = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
    io.say(`Confidence: ${updated.overall}% (target ${updated.threshold}%)\n`);
  }

  await saveSpec(root, spec);
  const confidence = computeConfidence(spec, config.confidenceThreshold, config.minAnswerLength);
  const proposal = propose(spec);
  io.say(`Proposal: ${proposal.summary}`);
  for (const layer of proposal.architecture.layers) {
    io.say(`  - ${layer.layer}: ${layer.recommended.join(", ")}`);
  }

  let shouldGenerate = Boolean(opts.yes);
  if (!shouldGenerate) {
    const below = confidence.meetsThreshold ? "" : " (below target; will force)";
    const answer = (await io.ask(`\nGenerate the charter now?${below} [y/N]: `)).trim().toLowerCase();
    shouldGenerate = answer === "y" || answer === "yes";
  }

  let generated = false;
  if (shouldGenerate) {
    try {
      const result = await generate(spec, root, {
        force: !confidence.meetsThreshold,
        ack: !confidence.meetsThreshold,
      });
      generated = true;
      io.say(`\nGenerated ${result.files.length} file(s):`);
      for (const file of result.files) io.say(`  - ${file}`);
      if (result.backups.length > 0) io.say(`Backed up ${result.backups.length} existing file(s).`);
    } catch (err) {
      io.say(`Generation failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    io.say('\nSaved .archwright/spec.json. Re-run "archwright wizard" to continue.');
  }

  return { root, overall: confidence.overall, generated };
}

export async function createReadlineIO(): Promise<WizardIO & { close(): void }> {
  const rl = createInterface({ input, output });
  return {
    ask: (prompt: string) => rl.question(prompt),
    say: (message: string) => console.log(message),
    close: () => rl.close(),
  };
}
