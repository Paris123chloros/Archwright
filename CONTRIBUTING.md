# Contributing to Archwright

Thanks for helping! Archwright is an open MIT project.

## Development
```bash
npm install
npm run build
npm test                 # run the test suite (source-level, no build needed)
npm run format           # Prettier (TS and scripts)
npm run format:check     # CI uses this
npm run demo             # end-to-end showcase against the local build
npm run dogfood          # regenerate this repo's own charter (AGENTS.md + docs/)
```

Before opening a PR, run `npm run build && npm test && npm run format:check && node scripts/smoke.mjs`.

## Ground rules
- Keep the MCP engine deterministic: confidence, generation, validation, and consolidation must not depend on an LLM.
- Add or update tests for engine changes (`packages/mcp/test`) and CLI changes (`packages/cli/test`).
- Keep generated docs and the context graph in sync (regenerate, then `archwright_validate`).
- Update `CHANGELOG.md` for user-visible changes and add durable decisions to `docs/decisions.md`.
- Small, focused pull requests with a clear rationale.

## Reporting bugs
Include: expected behavior, actual behavior, the input/spec used, your host (Claude Code/Codex/Cursor/Gemini/Zed), and Node version.

## License
By contributing you agree your contributions are licensed under MIT.
