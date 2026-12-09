# Security Policy

## Supported versions

| Version | Supported |
|---------|-----------|
| 0.3.x   | ✅ |
| 0.2.x   | ❌ |
| < 0.2   | ❌ |

## Reporting a vulnerability

Please **do not** open a public issue for security vulnerabilities.

Report privately through GitHub's [Security Advisories](https://github.com/Paris123chloros/Archwright/security/advisories/new)
for this repository. Include:

- the affected version and component (`archwright-mcp` or `archwright`),
- a description of the issue and its impact,
- a minimal reproduction if possible,
- any suggested remediation.

We aim to acknowledge reports within 72 hours and to publish a fix and advisory
once a patch is available.

## Scope

Archwright is a deterministic, offline engine. It does not ship an LLM, does not
call external APIs, and does not transmit project data. Relevant areas include:

- path handling and file writes within a project root,
- backup and archive operations,
- parsing of project files during adoption/prefill,
- archive consolidation during audit.

## Handling project data

- Archwright writes only inside the resolved project root:
  `.archwright/`, `AGENTS.md`, and the configured docs directory.
- `archwright_audit` consolidation moves files into `docs/archive/`; it does not delete them.
- `archwright_generate` backs up overwritten charter files before writing.
- No telemetry is collected.

## Dependency policy

The runtime depends on `@modelcontextprotocol/sdk`. Keep it current and review
advisories for that package. Development dependencies are not shipped.
