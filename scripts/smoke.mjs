import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = await mkdtemp(path.join(tmpdir(), "archwright-smoke-"));
const serverPath = path.resolve("packages/mcp/dist/server.js");

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath],
  cwd: dir,
  env: { ...process.env, ARCHWRIGHT_ROOT: dir },
});

const client = new Client({ name: "archwright-smoke", version: "0.0.0" });
await client.connect(transport);

const tools = await client.listTools();
console.log("TOOLS:", tools.tools.map((t) => t.name).join(", "));

const init = await client.callTool({ name: "archwright_init", arguments: { mode: "new" } });
const initText = init.content?.[0]?.text ?? "";
console.log("INIT_OK:", initText.includes("playbook"));

const status = await client.callTool({ name: "archwright_status", arguments: {} });
const statusText = status.content?.[0]?.text ?? "";
console.log("STATUS_OK:", statusText.includes("initialized"));

const conf = await client.callTool({ name: "archwright_confidence", arguments: {} });
console.log("CONFIDENCE:", (conf.content?.[0]?.text ?? "").slice(0, 120));

const feature = await client.callTool({
  name: "archwright_feature",
  arguments: { description: "Add user authentication and store profile entities containing pii", name: "Login" },
});
const featureData = JSON.parse(feature.content?.[0]?.text ?? "{}");
const featureOk = !feature.isError && (featureData.feature?.areas ?? []).includes("security");
console.log("FEATURE_OK:", featureOk);

const next = await client.callTool({ name: "archwright_next", arguments: {} });
const nextData = JSON.parse(next.content?.[0]?.text ?? "{}");
console.log("NEXT_STAGE:", nextData.stage);

const sync = await client.callTool({ name: "archwright_sync", arguments: {} });
const syncData = JSON.parse(sync.content?.[0]?.text ?? "{}");
console.log("SYNC_OK:", typeof syncData.summary === "string");

const conformance = await client.callTool({ name: "archwright_conformance", arguments: {} });
const conformanceData = JSON.parse(conformance.content?.[0]?.text ?? "{}");
console.log("CONFORMANCE_OK:", typeof conformanceData.ok === "boolean");

const enforce = await client.callTool({ name: "archwright_enforce", arguments: {} });
const enforceData = JSON.parse(enforce.content?.[0]?.text ?? "{}");
console.log("ENFORCE_OK:", enforceData.applied === false && Array.isArray(enforceData.artifacts));

const overview = await client.callTool({ name: "archwright_overview", arguments: {} });
const overviewData = JSON.parse(overview.content?.[0]?.text ?? "{}");
console.log("OVERVIEW_OK:", overviewData.totals?.charters >= 1);

const resources = await client.listResources();
const uris = new Set(resources.resources.map((resource) => resource.uri));
const wanted = ["archwright://memory", "archwright://conformance", "archwright://evidence"];
console.log(
  "RESOURCES_OK:",
  wanted.every((uri) => uris.has(uri)),
);

const memory = await client.readResource({ uri: "archwright://memory" });
console.log("MEMORY_RESOURCE_OK:", (memory.contents?.[0]?.text ?? "").includes("ledger"));

await client.close();
await rm(dir, { recursive: true, force: true });
console.log("SMOKE_OK");
