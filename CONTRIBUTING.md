# Contributing to Archwright

Thanks for helping! Archwright is an open MIT project.

## Development
```bash
npm install
npm run build
npm test
```

## Ground rules
- Keep the MCP engine deterministic: confidence, generation, validation, and consolidation must not depend on an LLM.
- Add or update tests for engine changes (`packages/mcp/test`).
- Keep generated docs and the context graph in sync (regenerate, then `archwright_validate`).
- Small, focused pull requests with a clear rationale.

## Reporting bugs
Include: expected behavior, actual behavior, the input/spec used, your host (Claude Code/Codex/Cursor/Gemini/Zed), and Node version.

## License
By contributing you agree your contributions are licensed under MIT.
