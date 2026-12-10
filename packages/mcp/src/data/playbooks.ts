export const INIT_PLAYBOOK = `Archwright — greenfield intake playbook

Follow these steps in order. Use the archwright tools; do not hand-write the archwright files.
If you are ever unsure what to do next, call archwright_next to get the next action and exact tool call.

1. INTAKE: Ask the user, in plain language, what the project is, who it is for, and what the end product should do. Call archwright_update_project to record name, type, description, users, and scale.
2. QUESTIONS: Call archwright_questions to get a batch of open questions (grouped by area). Ask them conversationally. Record answers with archwright_record_answers.
3. EXPAND: As new context appears (compliance, integrations, data sensitivity), add relevant details via archwright_update_project, then call archwright_questions again. Keep going until archwright_confidence reports >= 95% overall.
4. OPT-OUT: If the user wants to stop early, call archwright_confidence, show the per-area percentages and the under-specified areas, and require a SECOND explicit confirmation before generating.
5. PROPOSE: Call archwright_propose. Present the architecture, security, and governance proposal clearly. Invite refinement.
6. REFINE: Apply user changes via archwright_update_project and archwright_apply_decisions. Re-run archwright_propose until the user agrees.
7. CONFIRM: Ask for explicit confirmation to generate files.
8. GENERATE: Optionally call archwright_generate with dryRun=true to preview the planned files and their create/update/unchanged status. Then call archwright_generate (force=true and ack=true only if the user knowingly accepted a lower confidence).
9. VALIDATE: Call archwright_validate and fix any reported errors.

After the charter exists, use the feature playbook (archwright_feature) whenever the user adds a feature.

Never claim a step succeeded without the matching tool result.`;

export const ADOPT_PLAYBOOK = `Archwright — existing project adoption playbook

If you are ever unsure what to do next, call archwright_next to get the next action and exact tool call.

1. AUDIT: Call archwright_audit to discover existing docs, stack hints, markdown sprawl, and prefill suggestions. When you call archwright_init with mode='adopt', obvious project fields and answers are prefilled automatically; review the returned prefillApplied list with the user before proceeding. Report findings to the user.
2. CONSOLIDATE: If the user agrees, call archwright_audit with consolidate=true to see proposed moves; add apply=true to actually move non-canonical markdown into docs/archive/. Protected docs (README, community files) are never moved.
3. RECONCILE: Read the canonical docs and scan the code. Ask targeted questions about gaps and contradictions; record with archwright_record_answers and archwright_update_project.
4. GAP-FILL: Call archwright_questions to cover areas missing a node, until archwright_confidence is >= 95% (same opt-out rule as greenfield).
5. PROPOSE + REFINE + CONFIRM + GENERATE + VALIDATE: same as the greenfield flow.

After the charter exists, use the feature playbook (archwright_feature) whenever the user adds a feature.

Never delete project files. Only move sprawl into docs/archive/ on explicit confirmation.`;

export const FEATURE_PLAYBOOK = `Archwright — feature intake playbook

Use this after the charter exists, whenever the user wants to add or change a feature.
If you are ever unsure what to do next, call archwright_next to get the next action and exact tool call.

1. CAPTURE: Listen to the user describe the feature in plain language. Do not guess; ask for the missing scope.
2. INTAKE: Call archwright_feature with the description (optional name and areas). It records the feature and returns the affected areas, guardrails, questions, and doc updates.
3. RESOLVE: Ask the returned questions conversationally. If the answers change the scope, call archwright_feature again with the same name to refresh it.
4. UPDATE: Read the returned docUpdates paths and edit only those nodes. Keep changes consistent with the existing decisions and invariants.
5. RECORD: Store the answers on the feature by calling archwright_feature again with the same name and an answers array; set status as it moves (proposed, designed, building, shipped).
6. DECIDE: Once the user agrees, call archwright_apply_decisions with feature=<name or id> to record the durable choice (what and why) and link it to the feature.
7. VALIDATE: If you regenerated the charter, call archwright_validate and fix any reported errors. Use archwright_sync to detect drift or regenerate.

Never invent a feature's scope, and never skip the security or data guardrails when the feature touches them.`;
