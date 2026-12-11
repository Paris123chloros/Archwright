---
id: data
reads: [product, architecture, security]
relevant_when: [schema, entities, pii, privacy, retention, migration]
owns_invariants: []
updated: 2026-12-11
---

# Data

## Decisions

- **What are the core entities or records your system stores?** A JSON spec (including durable memory), a context graph, generated markdown docs, config, and backup snapshots.
- **Will you store personal or sensitive data (PII, payment, health)? Which kinds?** No personal data is processed beyond the project metadata and memory the user chooses to record; memory is redacted for obvious secrets.
- **Are there retention, deletion, or export requirements for this data?** Spec, docs, and backups stay in the repository; local memory stays in .archwright/memory.local.json, and backups are pruned by backupRetention.
- **Where does data live and what consistency guarantees do you need?** Files are written per file with the spec as the source of truth; a content hash tracks generation. Import updates control files with backups and never overwrites existing project docs.

## Principles

- Define the core entities and their relationships up front.
- Use migrations for all schema changes; never edit production schemas by hand.
- Record qualification state (implemented, tested, deployed, gated) as durable memory so recall can surface it.
