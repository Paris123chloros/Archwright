#!/usr/bin/env node
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  buildStatus,
  exportCharter,
  formatConformance,
  formatDoctor,
  formatEnforce,
  formatImport,
  formatOverview,
  listCharters,
  resolveCliRoot,
  runDoctor,
} from "./commands.js";
import { createReadlineIO, runWizard } from "./wizard.js";
import { aggregateCharters, enforce, importCharter, resolveRoot, runConformance } from "archwright-mcp";

const STARTER_AGENTS = `# Project Archwright

This project uses Archwright to keep its architecture, security, and governance consistent.

Before starting any task:
1. Call the \`archwright_context\` tool with a one-line description of the task.
2. Read the files it returns, then proceed.

If no archwright exists yet, call \`archwright_init\` (mode "new" for a new project, "adopt" for an existing one) and follow the returned playbook.
`;

const CONFIGS: Record<string, string> = {
  claude: `# Claude Code - .mcp.json (project) or ~/.claude.json
{
  "mcpServers": {
    "archwright": { "command": "npx", "args": ["-y", "archwright-mcp"] }
  }
}`,
  codex: `# OpenAI Codex CLI - ~/.codex/config.toml
[mcp_servers.archwright]
command = "npx"
args = ["-y", "archwright-mcp"]`,
  cursor: `# Cursor - .cursor/mcp.json
{
  "mcpServers": {
    "archwright": { "command": "npx", "args": ["-y", "archwright-mcp"] }
  }
}`,
  gemini: `# Gemini CLI - settings.json
{
  "mcpServers": {
    "archwright": { "command": "npx", "args": ["-y", "archwright-mcp"] }
  }
}`,
  zed: `# Zed - settings.json
{
  "context_servers": {
    "archwright": {
      "command": { "path": "npx", "args": ["-y", "archwright-mcp"] }
    }
  }
}`,
};

function getFlag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function hasFlag(argv: string[], ...names: string[]): boolean {
  return names.some((name) => argv.includes(name));
}

function printConfigs(host?: string): void {
  if (host && CONFIGS[host]) {
    console.log(`\n${CONFIGS[host]}\n`);
    return;
  }
  if (host) {
    console.error(`Unknown host "${host}". Known: ${Object.keys(CONFIGS).join(", ")}`);
    process.exitCode = 1;
    return;
  }
  console.log("\nMCP config by host (add this, then restart your agent):\n");
  for (const [h, cfg] of Object.entries(CONFIGS)) console.log(`--- ${h} ---\n${cfg}\n`);
}

function printHelp(): void {
  console.log(`Archwright CLI

Usage:
  archwright init [--root <dir>] [--host <name>]   Write a starter AGENTS.md and print MCP config
  archwright init --interactive [--root <dir>]     Run the guided setup wizard
  archwright wizard [--root <dir>] [--yes]         Answer questions and generate the charter
  archwright status [--root <dir>]                 Show confidence, open questions, and next step
  archwright doctor [--root <dir>]                 Check the spec, graph, config, and generated docs
  archwright check [--root <dir>] [--baseline]     Run deterministic conformance checks
     [--json]                                      Print the conformance report as JSON
  archwright enforce [--root <dir>] [--apply]      Emit CI adapters and guardrails (preview by default)
     [--targets <list>]                            Comma-separated targets, or all
  archwright overview [--root <dir>]               Aggregate every charter under a root
     [--depth <n>] [--json]                        Search depth (default 4) and JSON output
  archwright import --from <dir> [--root <dir>]    Import a charter (preview by default)
     [--apply]                                     Write control files; docs only when missing
  archwright list [--root <dir>]                   Find charters in a monorepo
  archwright export [--root <dir>] [--out <dir>]   Copy the generated charter to an output directory
  archwright config [--host <name>]                Print MCP config for a host
  archwright help                                  Show this help

Hosts: ${Object.keys(CONFIGS).join(", ")}
`);
}

async function runInit(argv: string[]): Promise<void> {
  const root = path.resolve(getFlag(argv, "--root") ?? process.cwd());

  if (hasFlag(argv, "--interactive", "-i")) {
    const io = await createReadlineIO();
    try {
      await runWizard(resolveRoot(getFlag(argv, "--root")), io, { yes: hasFlag(argv, "--yes") });
    } finally {
      io.close();
    }
    return;
  }

  const agentsPath = path.join(root, "AGENTS.md");
  try {
    await fs.access(agentsPath);
    console.log(`AGENTS.md already exists at ${agentsPath}`);
  } catch {
    await fs.writeFile(agentsPath, STARTER_AGENTS, "utf8");
    console.log(`Wrote starter ${agentsPath}`);
  }
  console.log('\nAdd the Archwright MCP server to your agent, then say: "run archwright init"\n');
  console.log('Or run "archwright init --interactive" to set up without an agent.\n');
  printConfigs(getFlag(argv, "--host"));
}

async function runWizardCommand(argv: string[]): Promise<void> {
  const root = resolveCliRoot(getFlag(argv, "--root"), resolveRoot());
  const io = await createReadlineIO();
  try {
    const result = await runWizard(root, io, { yes: hasFlag(argv, "--yes") });
    console.log(`\nWizard complete: ${result.overall}% confidence.`);
  } finally {
    io.close();
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const cmd = argv[0] ?? "help";

  if (cmd === "init") {
    await runInit(argv);
    return;
  }

  if (cmd === "wizard") {
    await runWizardCommand(argv);
    return;
  }

  if (cmd === "status") {
    const root = resolveCliRoot(getFlag(argv, "--root"), resolveRoot());
    console.log(await buildStatus(root));
    return;
  }

  if (cmd === "doctor") {
    const root = resolveCliRoot(getFlag(argv, "--root"), resolveRoot());
    const result = await runDoctor(root);
    console.log(formatDoctor(result));
    if (!result.ok) process.exitCode = 1;
    return;
  }

  if (cmd === "check") {
    const root = resolveCliRoot(getFlag(argv, "--root"), resolveRoot());
    const report = await runConformance(root, { baseline: hasFlag(argv, "--baseline") });
    if (hasFlag(argv, "--json")) console.log(JSON.stringify(report, null, 2));
    else console.log(formatConformance(report));
    if (!report.ok) process.exitCode = 1;
    return;
  }

  if (cmd === "enforce") {
    const root = resolveCliRoot(getFlag(argv, "--root"), resolveRoot());
    const rawTargets = getFlag(argv, "--targets");
    const targets = rawTargets
      ? rawTargets
          .split(",")
          .map((entry) => entry.trim())
          .filter((entry) => entry.length > 0)
      : undefined;
    const result = await enforce(root, { targets, apply: hasFlag(argv, "--apply") });
    console.log(formatEnforce(result));
    return;
  }

  if (cmd === "overview") {
    const root = resolveCliRoot(getFlag(argv, "--root"), resolveRoot());
    const depthFlag = getFlag(argv, "--depth");
    const depth = depthFlag !== undefined ? Number.parseInt(depthFlag, 10) : undefined;
    const report = await aggregateCharters(
      root,
      depth !== undefined && Number.isFinite(depth) ? Math.max(0, Math.min(10, depth)) : undefined,
    );
    if (hasFlag(argv, "--json")) console.log(JSON.stringify(report, null, 2));
    else console.log(formatOverview(report));
    return;
  }

  if (cmd === "import") {
    const from = getFlag(argv, "--from");
    if (!from) {
      console.error("archwright import requires --from <dir> (a directory containing .archwright/spec.json).");
      process.exitCode = 1;
      return;
    }
    const root = resolveCliRoot(getFlag(argv, "--root"), resolveRoot());
    const result = await importCharter(root, { from, apply: hasFlag(argv, "--apply") });
    console.log(formatImport(result));
    return;
  }

  if (cmd === "list") {
    const root = resolveCliRoot(getFlag(argv, "--root"), resolveRoot());
    console.log(await listCharters(root));
    return;
  }

  if (cmd === "export") {
    const root = resolveCliRoot(getFlag(argv, "--root"), resolveRoot());
    const outDir = getFlag(argv, "--out") ?? path.join(root, "archwright-export");
    const result = await exportCharter(root, outDir);
    console.log(`Exported ${result.files.length} file(s) to ${result.out}:`);
    for (const file of result.files) console.log(`  - ${file}`);
    return;
  }

  if (cmd === "config") {
    printConfigs(getFlag(argv, "--host"));
    return;
  }

  if (cmd === "version" || cmd === "--version" || cmd === "-v") {
    console.log("archwright 0.3.0");
    return;
  }

  printHelp();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
