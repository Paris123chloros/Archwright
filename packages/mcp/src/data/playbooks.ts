export const INIT_PLAYBOOK = `Archwright — greenfield intake playbook

Follow these steps in order. Use the archwright tools; do not hand-write the archwright files.

1. INTAKE: Ask the user, in plain language, what the project is, who it is for, and what the end product should do. Call archwright_update_project to record name, type, description, users, and scale.
2. QUESTIONS: Call archwright_questions to get a batch of open questions (grouped by area). Ask them conversationally. Record answers with archwright_record_answers.
3. EXPAND: As new context appears (compliance, integrations, data sensitivity), add relevant details via archwright_update_project, then call archwright_questions again. Keep going until archwright_confidence reports >= 95% overall.
4. OPT-OUT: If the user wants to stop early, call archwright_confidence, show the per-area percentages and the under-specified areas, and require a SECOND explicit confirmation before generating.
5. PROPOSE: Call archwright_propose. Present the architecture, security, and governance proposal clearly. Invite refinement.
6. REFINE: Apply user changes via archwright_update_project and archwright_apply_decisions. Re-run archwright_propose until the user agrees.
7. CONFIRM: Ask for explicit confirmation to generate files.
8. GENERATE: Call archwright_generate (force=true and ack=true only if the user knowingly accepted < 95% confidence).
9. VALIDATE: Call archwright_validate and fix any reported errors.

Never claim a step succeeded without the matching tool result.`;

export const ADOPT_PLAYBOOK = `Archwright — existing project adoption playbook

1. AUDIT: Call archwright_audit to discover existing docs, stack hints, and markdown sprawl. Report findings to the user.
2. CONSOLIDATE: If the user agrees, call archwright_audit with consolidate=true to move non-canonical markdown into docs/archive/ (non-destructive).
3. RECONCILE: Read the canonical docs and scan the code. Ask targeted questions about gaps and contradictions; record with archwright_record_answers and archwright_update_project.
4. GAP-FILL: Call archwright_questions to cover areas missing a node, until archwright_confidence is >= 95% (same opt-out rule as greenfield).
5. PROPOSE + REFINE + CONFIRM + GENERATE + VALIDATE: same as the greenfield flow.

Never delete project files. Only move sprawl into docs/archive/ on explicit confirmation.`;
