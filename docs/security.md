---
id: security
reads: [product, architecture]
relevant_when: [auth, authentication, authorization, secret, pii, compliance, threat, vulnerability]
owns_invariants: []
updated: 2026-12-11
---

# Security

## Decisions

- **How will users authenticate and what roles/permissions exist?** No server authentication; the MCP host controls access and the CLI runs locally.
- **Which compliance regimes apply (PCI-DSS, HIPAA, GDPR, SOC 2, ISO 27001, none)?** Dependency hygiene and license compliance; no regulated personal data.
- **What are the biggest security risks or assets to protect?** Path traversal, unintended file writes, and clobbering unmanaged config files; protect project files, backups, and generated artifacts.
- **How should secrets and API keys be managed?** No secrets are stored; agents supply their own credentials, and memory redacts obvious secrets on write.
- **What logging, auditing, or monitoring is required?** Validation output and CI logs; no runtime telemetry.

## Controls

- [HIGH] **OWASP-A01 — Broken Access Control** (OWASP Top 10:2021 A01): Deny by default, enforce least privilege, and centralize authorization checks.
- [HIGH] **OWASP-A02 — Cryptographic Failures** (OWASP Top 10:2021 A02): Encrypt data in transit (TLS 1.2+) and at rest (AES-256) for sensitive data.
- [HIGH] **OWASP-A03 — Injection** (OWASP Top 10:2021 A03): Use parameterized queries and validate/encode all input.
- [HIGH] **OWASP-A05 — Security Misconfiguration** (OWASP Top 10:2021 A05): Harden defaults, disable unused features, and set security headers (CSP, HSTS).
- [HIGH] **OWASP-A07 — Identification and Authentication Failures** (OWASP Top 10:2021 A07): Use MFA, strong password hashing (argon2/bcrypt), and secure session handling.
