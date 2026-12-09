# archwright-mcp

The Archwright MCP server. It turns a project idea into an architecture, security, and governance charter your AI agent can follow.

Archwright does not ship its own LLM or API key — your agent does the reasoning. This server provides the deterministic backbone: question banks, confidence scoring, document generation, graph validation, and consolidation.

## Add it to your agent

Claude Code (`.mcp.json`):
```json
{ "mcpServers": { "archwright": { "command": "npx", "args": ["-y", "archwright-mcp"] } } }
```

OpenAI Codex CLI (`~/.codex/config.toml`):
```toml
[mcp_servers.archwright]
command = "npx"
args = ["-y", "archwright-mcp"]
```

Then ask your agent: **"run archwright init"**.

Once a charter exists, say **"run archwright feature"** to add a feature. The server routes it across the existing charter, returns the affected nodes plus relevant invariants, security controls, governance rules, and questions, and records it in the spec.

See the main repository for full documentation and configs for Cursor, Gemini CLI, and Zed.

## Project root

Writes go to the project root, resolved in order: a `root` tool argument, `ARCHWRIGHT_ROOT`, or the nearest folder (up from the working directory) containing `.archwright/`, `AGENTS.md`, `.git/`, or `package.json`.
