import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { emptySpec, migrateSpec } from "../src/engine/spec.js";
import { recordMemory, redactSecrets } from "../src/engine/memory.js";
import { buildMemoryIndex, citationsFor, retrieve } from "../src/engine/retrieve.js";
import { specHash } from "../src/engine/hash.js";
import { dispatch } from "../src/server.js";
import type { MemoryEntry } from "../src/types.js";

async function tempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "archwright-memory-"));
}

function remembered(text: string, overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    id: "M1",
    kind: "fact",
    text,
    tags: [],
    source: "test",
    date: "2026-01-01",
    ...overrides,
  };
}

describe("spec migration", () => {
  it("upgrades a v1 spec to v2 with an empty memory store", () => {
    const spec = migrateSpec({ version: 1 } as never);
    expect(spec.version).toBe(2);
    expect(spec.memory).toEqual([]);
  });

  it("creates v2 specs with memory and normalizes missing tags", () => {
    const spec = emptySpec();
    expect(spec.version).toBe(2);
    expect(spec.memory).toEqual([]);

    const legacy = migrateSpec({
      ...spec,
      memory: [{ id: "M1", kind: "fact", text: "Note", source: "x", date: "2026-01-01" }],
    } as never);
    expect(legacy.memory[0].tags).toEqual([]);
  });

  it("excludes memory from the generation hash so recall does not cause doc drift", () => {
    const spec = emptySpec();
    const before = specHash(spec);
    spec.memory.push(remembered("A durable fact"));
    expect(specHash(spec)).toBe(before);
  });
});

describe("recordMemory", () => {
  it("assigns ids and deduplicates by normalized text", () => {
    const first = recordMemory([], [{ kind: "fact", text: "Use PostgreSQL 17" }], { date: "2026-01-01" });
    expect(first.added[0].id).toBe("M1");

    const second = recordMemory(first.entries, [{ kind: "rule", text: "  use   postgresql   17 " }]);
    expect(second.added).toHaveLength(0);
    expect(second.duplicates).toEqual(["M1"]);
    expect(second.entries).toHaveLength(1);
  });

  it("marks superseded entries and hides them from recall", () => {
    const first = recordMemory([], [{ kind: "fact", text: "Use PostgreSQL 17" }], { date: "2026-01-01" });
    const second = recordMemory(first.entries, [{ kind: "fact", text: "Use PostgreSQL 18", supersedes: "M1" }], {
      date: "2026-01-02",
    });
    expect(second.superseded).toEqual(["M1"]);

    const hits = retrieve(second.entries, "postgresql", { limit: 10 });
    expect(hits.map((hit) => hit.text)).toContain("Use PostgreSQL 18");
    expect(hits.map((hit) => hit.text)).not.toContain("Use PostgreSQL 17");
  });

  it("redacts obvious secrets before storing", () => {
    const secret = "sk-abcdefghijklmnopqrstuvwx";
    expect(redactSecrets(`token: ${secret}`)).not.toContain(secret);
    expect(redactSecrets("postgres://user:hunter2@db.local/app")).toContain("[redacted]@");

    const result = recordMemory([], [{ kind: "gotcha", text: `API key is ${secret}; rotate it.` }]);
    expect(result.added[0].text).not.toContain(secret);
    expect(result.added[0].text).toContain("[redacted");
  });
});

describe("retrieve", () => {
  const store = recordMemory(
    [],
    [
      {
        kind: "gotcha",
        text: "Auth middleware reads the token from cookies",
        tags: ["auth"],
        fileAnchor: "src/api/auth.ts",
      },
      { kind: "fact", text: "Auth lives in the API layer", tags: ["api"], fileAnchor: "src/api" },
      { kind: "fact", text: "Database migrations run on deploy", tags: ["db"], area: "data" },
    ],
    { date: "2026-01-01" },
  ).entries;

  it("is deterministic and ranks lexical and tag matches first", () => {
    const first = retrieve(store, "auth token", { limit: 5 });
    const second = retrieve(store, "auth token", { limit: 5 });
    expect(first).toEqual(second);
    expect(first[0].text).toContain("Auth middleware");
    expect(first[0].matched.length).toBeGreaterThan(0);
  });

  it("boosts entries anchored above the queried file", () => {
    const hits = retrieve(store, "auth", { fileAnchor: "src/api/auth.ts/session", limit: 5 });
    expect(hits[0].fileAnchor).toBe("src/api/auth.ts");
  });

  it("filters by kind and area, and clamps the limit", () => {
    const facts = retrieve(store, "auth", { kind: "fact", limit: 5 });
    expect(facts.every((hit) => hit.kind === "fact")).toBe(true);

    const dataOnly = retrieve(store, "", { area: "data", limit: 5 });
    expect(dataOnly).toHaveLength(1);
    expect(dataOnly[0].area).toBe("data");

    expect(retrieve(store, "", { limit: 1 })).toHaveLength(1);
    expect(retrieve(store, "", { limit: 0 })).toHaveLength(1);
  });

  it("returns stable citations", () => {
    const hits = retrieve(store, "auth", { limit: 5 });
    const citations = citationsFor(hits);
    expect(citations[0]).toEqual({ id: hits[0].id, source: hits[0].source });
    expect(new Set(citations.map((c) => c.id)).size).toBe(citations.length);
  });
});

describe("memory index", () => {
  it("includes decisions, features, and confirmed evidence with sources", () => {
    const spec = emptySpec();
    spec.decisions.push({
      id: "D1",
      date: "2026-01-01",
      area: "security",
      what: "Use MFA for staff",
      why: "Reduce account takeover risk",
    });
    spec.features.push({
      id: "F1",
      date: "2026-01-02",
      name: "Staff login",
      description: "Add staff-only login to the dashboard.",
      areas: ["product", "security"],
      answers: [],
      decisionIds: ["D1"],
    });
    const item = spec.areas.security.checklist[0];
    item.status = "answered";
    item.answer = "Sessions are issued via SSO.";
    item.source = "package.json";

    const index = buildMemoryIndex(spec, [remembered("Deploys use Fly.io")]);
    expect(index.some((entry) => entry.id === "D1" && entry.kind === "decision")).toBe(true);
    expect(index.some((entry) => entry.id === "F1" && entry.kind === "feature")).toBe(true);
    expect(index.some((entry) => entry.id === `E:${item.id}` && entry.kind === "fact")).toBe(true);

    const hits = retrieve(index, "account takeover", { limit: 5 });
    expect(hits[0].id).toBe("D1");
  });
});

describe("server memory dispatch", () => {
  it("remembers and recalls through the tools, and context carries citations", async () => {
    const root = await tempRoot();
    await dispatch("archwright_init", { mode: "new", root });

    const rememberedResult = (await dispatch("archwright_remember", {
      root,
      entries: [
        {
          kind: "gotcha",
          text: "Billing webhooks retry twice",
          tags: ["billing"],
          fileAnchor: "src/billing/webhook.ts",
        },
      ],
    })) as { added: MemoryEntry[]; total: number };
    expect(rememberedResult.added).toHaveLength(1);
    expect(rememberedResult.total).toBe(1);

    const context = (await dispatch("archwright_context", { root, task: "billing webhook retry" })) as {
      recall: MemoryEntry[];
      citations: { id: string; source: string }[];
      instructions: { always: string; read: string };
    };
    expect(context.recall[0].id).toBe("M1");
    expect(context.citations).toContainEqual({ id: "M1", source: "archwright_remember" });
    expect(context.instructions.always).toContain("invariants");
    expect(context.instructions.read.length).toBeGreaterThan(0);

    const recall = (await dispatch("archwright_recall", { root, query: "webhook" })) as {
      hits: MemoryEntry[];
    };
    expect(recall.hits).toHaveLength(1);
    expect(recall.hits[0].text).toContain("retry twice");

    await fs.rm(root, { recursive: true, force: true });
  });

  it("keeps local memory out of the spec and tells the user to gitignore it", async () => {
    const root = await tempRoot();
    await dispatch("archwright_init", { mode: "new", root });

    const config = (await dispatch("archwright_config", { root, memoryLocation: "local" })) as {
      config: { memoryLocation?: string };
    };
    expect(config.config.memoryLocation).toBe("local");

    const remembered = (await dispatch("archwright_remember", {
      root,
      entries: [{ kind: "fact", text: "Local-only deployment note" }],
    })) as { note?: string };
    expect(remembered.note).toContain("gitignore");

    const spec = JSON.parse(await fs.readFile(path.join(root, ".archwright", "spec.json"), "utf8")) as {
      memory: unknown[];
    };
    expect(spec.memory).toEqual([]);

    const localFile = JSON.parse(await fs.readFile(path.join(root, ".archwright", "memory.local.json"), "utf8")) as {
      entries: MemoryEntry[];
    };
    expect(localFile.entries).toHaveLength(1);

    const recall = (await dispatch("archwright_recall", { root, query: "deployment note" })) as {
      hits: MemoryEntry[];
    };
    expect(recall.hits).toHaveLength(1);

    await fs.rm(root, { recursive: true, force: true });
  });
});
