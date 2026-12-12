#!/usr/bin/env node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.resolve(here, "..", "packages", "mcp", "dist", "server.js");
const dir = await fs.mkdtemp(path.join(tmpdir(), "archwright-demo-"));

function section(title) {
  console.log(`\n${"=".repeat(64)}\n${title}\n${"=".repeat(64)}`);
}

async function call(name, args = {}) {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content?.[0]?.text ?? "";
  if (res.isError) throw new Error(`${name} failed: ${text}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// A small existing project for the adopt flow to discover.
await fs.writeFile(
  path.join(dir, "package.json"),
  JSON.stringify(
    {
      name: "acme-dashboard",
      description: "Payments dashboard for small businesses",
      dependencies: { react: "^18", next: "^14", pg: "^8", stripe: "^15" },
      devDependencies: { typescript: "^5" },
    },
    null,
    2,
  ) + "\n",
  "utf8",
);
await fs.writeFile(
  path.join(dir, "README.md"),
  [
    "# Acme Dashboard",
    "",
    "A dashboard where small businesses track payments and export reports.",
    "",
    "## Features",
    "- View payments",
    "- Export monthly reports",
    "",
    "## Users",
    "- Small business owner",
    "- Accountant",
    "",
    "## Non-goals",
    "- No mobile app in v1",
    "",
    "We are GDPR compliant.",
  ].join("\n"),
  "utf8",
);

console.log("Demo project:", dir);

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath],
  cwd: dir,
  env: { ...process.env, ARCHWRIGHT_ROOT: dir },
});
const client = new Client({ name: "archwright-demo", version: "0.0.0" });
await client.connect(transport);

section("1. Adopt an existing repo (prefill)");
const init = await call("archwright_init", { mode: "adopt" });
console.log("Created new spec:", init.created);
console.log("Prefill notes:", init.audit.prefill.notes);
console.log("Prefilled fields:", init.prefillApplied.fields);
console.log("Prefilled answers:", init.prefillApplied.answers);
console.log("Project:", init.spec.project.name, `(${init.spec.project.type})`);
console.log("Stack:", JSON.stringify(init.spec.stack));

section("2. Edit the project incrementally (append/remove)");
const updated = await call("archwright_update_project", {
  append: { project: { users: ["Event staff"] }, compliance: ["SOC 2"] },
  remove: { compliance: ["OWASP-Top10"] },
});
console.log("Users:", updated.spec.project.users);
console.log("Compliance:", updated.spec.compliance);
const statusAfter = await call("archwright_status");
console.log("Confidence after prefill:", `${statusAfter.confidence.overall}%`);
console.log("Next:", statusAfter.initialized ? "questions" : statusAfter);

section("3. Answer the remaining questions");
let rounds = 0;
while (rounds < 8) {
  rounds++;
  const q = await call("archwright_questions", { limit: 50 });
  const ids = q.questions.flatMap((b) => b.items.map((i) => i.id));
  if (ids.length === 0) break;
  await call("archwright_record_answers", {
    answers: ids.map((id) => ({ id, answer: `Demo answer for ${id}.` })),
  });
  const conf = await call("archwright_confidence");
  console.log(`Round ${rounds}: answered ${ids.length} -> ${conf.overall}% (target ${conf.threshold}%)`);
  if (conf.meetsThreshold) break;
}

section("4. Preview and generate the charter");
const preview = await call("archwright_generate", { dryRun: true });
const created = preview.plan.filter((p) => p.status === "create").length;
console.log(`Dry run: ${created} file(s) would be created, ${preview.plan.length} total planned.`);
const gen = await call("archwright_generate", { mode: "write" });
console.log("Generated files:");
for (const f of gen.files) console.log("  -", f);
console.log("Validation ok:", gen.validation.ok, gen.validation.errors);

section("5. Detect drift and reconcile");
await fs.appendFile(path.join(dir, "docs", "security.md"), "\n<!-- hand edit -->\n", "utf8");
const drift = await call("archwright_sync", {});
console.log("Summary:", drift.summary);
console.log("Stale:", drift.stale);
console.log("Missing:", drift.missing);

const synced = await call("archwright_sync", { apply: true });
console.log("Regenerated", synced.applied.files.length, "file(s).");
console.log("Backups:", synced.applied.backups);
console.log("Validation ok:", synced.validation.ok);

section("6. Add a feature with answers, status, and linked decisions");
const feature = await call("archwright_feature", {
  description: "Add QR check-in for events so staff can scan attendees quickly.",
  name: "Check-in",
  areas: ["product", "security"],
  status: "designed",
  answers: [
    { question: "Does it add an authentication surface?", answer: "Yes, staff-only access." },
    { question: "What data does it store?", answer: "Attendance timestamps only." },
  ],
});
console.log("Feature areas:", feature.feature.areas);
console.log("Recorded status:", feature.recorded.feature.status);
console.log(
  "Stored answers:",
  feature.recorded.feature.answers.map((a) => a.question),
);
console.log("Feature questions to resolve:", feature.questions.length);

const decision = await call("archwright_apply_decisions", {
  feature: "Check-in",
  decisions: [
    {
      area: "security",
      what: "Restrict check-in to staff roles",
      why: "Prevent attendees from tampering with attendance",
    },
  ],
});
console.log("Linked feature:", decision.linkedFeature);
console.log("Decision:", decision.added[0]?.id, "->", decision.added[0]?.what);

const regen = await call("archwright_generate", { mode: "write" });
console.log("Regenerated:", regen.files.length, "file(s); backups:", regen.backups.length);

section("7. Show the rendered feature and decision");
const product = await fs.readFile(path.join(dir, "docs", "product.md"), "utf8");
const decisionsDoc = await fs.readFile(path.join(dir, "docs", "decisions.md"), "utf8");
const featureLines = product.split("\n").filter((l) => /Check-in|Attendance|staff-only/i.test(l));
const decisionLines = decisionsDoc.split("\n").filter((l) => /Check-in|Restrict check-in/i.test(l));
console.log("docs/product.md:");
for (const line of featureLines) console.log("  ", line.trim());
console.log("docs/decisions.md:");
for (const line of decisionLines) console.log("  ", line.trim());

section("8. Final status and next step");
const finalStatus = await call("archwright_status");
console.log("Confidence:", `${finalStatus.confidence.overall}%`);
console.log("Decisions:", finalStatus.decisions, "| Features:", finalStatus.features);
const next = await call("archwright_next");
console.log(`Next: ${next.stage} — ${next.message}`);

section("9. Generated layout");
const docsFiles = await fs.readdir(path.join(dir, "docs"));
const archFiles = await fs.readdir(path.join(dir, ".archwright"));
console.log("AGENTS.md");
console.log("docs/:", docsFiles.join(", "));
console.log(".archwright/:", archFiles.join(", "));

section("10. Run conformance checks");
const conformance = await call("archwright_conformance", {});
console.log("Archetypes:", conformance.archetypes);
console.log("Summary:", conformance.summary);
console.log("Passed:", conformance.ok);

section("11. Preview enforcement artifacts");
const enforcement = await call("archwright_enforce", {});
console.log("Targets:", enforcement.targets.join(", "));
for (const artifact of enforcement.artifacts) console.log(`  [${artifact.status}] ${artifact.path}`);
console.log("Applied:", enforcement.applied);

section("12. Aggregate charters under the workspace");
const overview = await call("archwright_overview", {});
console.log("Charters:", overview.totals.charters);
console.log("Totals:", JSON.stringify(overview.totals));
for (const note of overview.notes) console.log("Note:", note);

await client.close();
await fs.rm(dir, { recursive: true, force: true });
console.log("\nDEMO_OK");
