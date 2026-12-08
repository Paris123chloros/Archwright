import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const dir = await mkdtemp(path.join(tmpdir(), "archwright-demo-"));

const transport = new StdioClientTransport({
  command: npx,
  args: ["-y", "archwright-mcp"],
  cwd: dir,
  env: { ...process.env, ARCHWRIGHT_ROOT: dir },
});
const client = new Client({ name: "archwright-demo", version: "0.0.0" });
await client.connect(transport);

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

console.log("Scratch project:", dir);
const init = await call("archwright_init", { mode: "new" });
console.log("Init created new spec:", init.created);

await call("archwright_update_project", {
  project: {
    name: "Demo Payments App",
    type: "web-app",
    description: "A fintech demo that lets small businesses accept payments and view analytics.",
    users: ["Small business owner", "Accountant"],
    scale: "First 1,000 users",
    nonGoals: ["No mobile app in v1"],
  },
  stack: { frontend: ["React"], backend: ["Node.js"], database: ["PostgreSQL"], infra: ["Managed platform"] },
  compliance: ["OWASP-Top10", "PCI-DSS"],
  team: { size: 4, reviewModel: "one reviewer" },
});

let rounds = 0;
while (rounds < 6) {
  rounds++;
  const q = await call("archwright_questions", { limit: 50 });
  const ids = q.questions.flatMap((b) => b.items.map((i) => i.id));
  if (ids.length === 0) break;
  await call("archwright_record_answers", {
    answers: ids.map((id) => ({ id, answer: `Demo answer for ${id}.` })),
  });
  const conf = await call("archwright_confidence");
  console.log(`Round ${rounds}: answered ${ids.length} question(s); overall confidence ${conf.overall}%`);
  if (conf.meetsThreshold) break;
}

const conf = await call("archwright_confidence");
console.log("Final confidence:", `${conf.overall}%`, "meets 95% threshold:", conf.meetsThreshold);

const proposal = await call("archwright_propose");
console.log("\nProposal summary:", proposal.summary);
console.log("Security controls:", proposal.security.length, "| Governance rules:", proposal.governance.length);

const gen = await call("archwright_generate", {});
console.log("\nGenerated files:");
for (const f of gen.files) console.log("  -", f);
console.log("Validation ok:", gen.validation.ok, gen.validation.errors);

const ctx = await call("archwright_context", { task: "add a new payments endpoint" });
console.log("\nContext for 'add a payments endpoint':", ctx.nodes.join(", "));

const agents = await readFile(path.join(dir, "AGENTS.md"), "utf8");
console.log("\n--- AGENTS.md (first 24 lines) ---");
console.log(agents.split("\n").slice(0, 24).join("\n"));

console.log("\n--- docs/ ---");
console.log((await readdir(path.join(dir, "docs"))).join(", "));

await client.close();
await rm(dir, { recursive: true, force: true });
console.log("\nDEMO_OK");
