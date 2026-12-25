// Matching memories by meaning: where the vectors come from, and memories written
// before there was anything to make them with. The model here is a stand-in.

import { test } from "node:test";
import assert from "node:assert/strict";

process.env.FABLE_DB_PATH = ":memory:";
const { FableStore } = await import("../../lib/db/store.ts");
const { embedMissing } = await import("../../lib/server/embedMissing.ts");
const { retrieveFactsForPrompt } = await import("../../lib/server/retrieval.ts");

// "ferry", "boat" and "crossing" mean one thing here, "bread" another
const vector = (t) => [/ferry|boat|crossing/i.test(t) ? 1 : 0, /bread/i.test(t) ? 1 : 0, 0.05];
let n = 0;
/** A fresh copy of the module (it remembers what was not there), with a fake Ollama and LM Studio. */
async function withServers({ ollama = false, state, ids = ["text-embedding-nomic-embed-text-v1.5"] }, run) {
  const asked = [], real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname, input = init?.body && JSON.parse(init.body).input;
    asked.push(path);
    if (path === "/api/embed") return ollama ? Response.json({ embeddings: input.map(vector) }) : new Response("no such model", { status: 404 });
    if (path === "/api/v0/models") return Response.json({ data: ids.map((id) => ({ id, state })) });
    if (path === "/v1/embeddings") return Response.json({ data: input.map((t) => ({ embedding: vector(t) })) });
    throw new Error(path);
  };
  try { return await run(await import(`../../lib/llm/embeddings.ts?copy=${n++}`), asked); }
  finally { globalThis.fetch = real; }
}

test("Ollama first; else LM Studio, but only a model it already has loaded", async () => {
  await withServers({ ollama: true, state: "loaded" }, async (m, asked) => {
    assert.equal((await m.embedTexts(["a", "b"])).length, 2);
    assert.deepEqual(asked, ["/api/embed"]);
  });
  await withServers({ state: "loaded" }, async (m, asked) => {
    assert.ok(await m.embedText("the ferry"));
    await m.embedText("again");
    assert.equal(asked.filter((p) => p === "/api/embed").length, 1, "Ollama is not asked again straight away");
  });
  await withServers({ state: "not-loaded" }, async (m, asked) => {
    assert.equal(await m.embedText("the ferry"), null);
    assert.equal(asked.includes("/v1/embeddings"), false, "asking would load it and drop the chat model");
  });
  await withServers({ state: "loaded", ids: ["some-other-embedder"] }, async (m) => assert.equal(await m.embedText("x"), null));
});

test("memories without a vector are matched by words, then get one, and an edit meanwhile is not overwritten", async () => {
  const s = new FableStore(":memory:");
  for (const id of ["june", "player", "kael"]) s.ensureEntity("c", id, "character", id);
  const add = (predicate, objectLiteral, importance = 0.1) => s.assertFact("c", { subjectId: "kael", predicate, objectLiteral, importance }).factId;
  for (let i = 0; i < 40; i++) add(`did_thing_${i}`, `item ${i}`, 0.9);
  const boat = add("sold", "the old boat"), bread = add("bakes", "rye bread");
  s.setFactEmbedding("c", bread, Buffer.from(Float32Array.from(vector("bread")).buffer));
  const ask = (context) => retrieveFactsForPrompt(s, "c", "june", { limit: 20, context, queryEmbedding: Float32Array.from(vector(context)) });
  assert.ok(ask("Whose boat is that?").some((l) => l.includes("old boat")), "by words, though the question has a vector");
  assert.equal(ask("The ferry leaves soon").some((l) => l.includes("old boat")), false);

  const real = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    s.updateFact("c", boat - 1, { objectLiteral: "changed" });
    return Response.json({ embeddings: JSON.parse(init.body).input.map(vector) });
  };
  try { assert.equal(await embedMissing(s, "c"), 40, "42 facts, one had a vector, one changed while the model worked"); }
  finally { globalThis.fetch = real; }
  assert.equal(s.getFactEmbedding("c", boat - 1), null);
  assert.ok(ask("The ferry leaves soon").some((l) => l.includes("old boat")), "now by meaning");
});
