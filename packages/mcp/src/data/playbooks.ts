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

After the charter exists, use the feature playbook (archwright_feature) whenever the user adds a feature.

Never claim a step succeeded without the matching tool result.`;

export const ADOPT_PLAYBOOK = `Archwright — existing project adoption playbook

1. AUDIT: Call archwright_audit to discover existing docs, stack hints, and markdown sprawl. Report findings to the user.
2. CONSOLIDATE: If the user agrees, call archwright_audit with consolidate=true to move non-canonical markdown into docs/archive/ (non-destructive).
3. RECONCILE: Read the canonical docs and scan the code. Ask targeted questions about gaps and contradictions; record with archwright_record_answers and archwright_update_project.
4. GAP-FILL: Call archwright_questions to cover areas missing a node, until archwright_confidence is >= 95% (same opt-out rule as greenfield).
5. PROPOSE + REFINE + CONFIRM + GENERATE + VALIDATE: same as the greenfield flow.

After the charter exists, use the feature playbook (archwright_feature) whenever the user adds a feature.

Never delete project files. Only move sprawl into docs/archive/ on explicit confirmation.`;

export const FEATURE_PLAYBOOK = `Archwright — feature intake playbook

Use this after the charter exists, whenever the user wants to add or change a feature.

1. CAPTURE: Listen to the user describe the feature in plain language. Do not guess; ask for the missing scope.
2. INTAKE: Call archwright_feature with the description (optional name and areas). It records the feature and returns the affected areas, guardrails, questions, and doc updates.
3. RESOLVE: Ask the returned questions conversationally. If the answers change the scope, call archwright_feature again with the same name to refresh it.
4. UPDATE: Read the returned docUpdates paths and edit only those nodes. Keep changes consistent with the existing decisions and invariants.
5. DECIDE: Once the user agrees, call archwright_apply_decisions to record the durable choice (what and why).
6. VALIDATE: If you regenerated the charter, call archwright_validate and fix any reported errors.

Never invent a feature's scope, and never skip the security or data guardrails when the feature touches them.`;
