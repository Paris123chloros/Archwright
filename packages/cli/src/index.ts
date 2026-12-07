#!/usr/bin/env node
import { promises as fs } from "node:fs";
import path from "node:path";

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
  archwright config [--host <name>]                Print MCP config for a host
  archwright help                                  Show this help

Hosts: ${Object.keys(CONFIGS).join(", ")}
`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const cmd = argv[0] ?? "help";

  if (cmd === "init") {
    const root = path.resolve(getFlag(argv, "--root") ?? process.cwd());
    const agentsPath = path.join(root, "AGENTS.md");
    try {
      await fs.access(agentsPath);
      console.log(`AGENTS.md already exists at ${agentsPath}`);
    } catch {
      await fs.writeFile(agentsPath, STARTER_AGENTS, "utf8");
      console.log(`Wrote starter ${agentsPath}`);
    }
    console.log('\nAdd the Archwright MCP server to your agent, then say: "run archwright init"\n');
    printConfigs(getFlag(argv, "--host"));
    return;
  }

  if (cmd === "config") {
    printConfigs(getFlag(argv, "--host"));
    return;
  }

  printHelp();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
