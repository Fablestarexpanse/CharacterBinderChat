// LM Studio is reached through our server: only the calls the app makes, streamed.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const { callOpenAICompat } = await import("../../lib/llm/callers.ts");
const { LMStudioProvider } = await import("../../lib/providers/lmstudio.ts");

const seen = [];
const server = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    const body = JSON.parse(b || "{}"); seen.push(body);
    if (body.response_format && body.model === "old") { res.statusCode = 400; return res.end("{}"); }
    res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ choices: [{ message: { content: '{"text":"hi"}' } }] }));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
after(() => server.close());
const base = `http://127.0.0.1:${server.address().port}`;

test("the shape is sent, and a server that refuses it is asked again without it", async () => {
  const schema = { type: "object" };
  assert.equal(await callOpenAICompat(base, "new", "p", undefined, 5000, 10, undefined, schema), '{"text":"hi"}');
  assert.deepEqual(seen[0].response_format.json_schema.schema, schema);
  assert.equal(await callOpenAICompat(base, "old", "p", undefined, 5000, 10, undefined, schema), '{"text":"hi"}');
  assert.equal(seen.length, 3);
  assert.equal("response_format" in seen[2], false);
  await callOpenAICompat(base, "new", "p");
  assert.equal("response_format" in seen[3], false, "callers that ask for no shape are unchanged");
});

test("a model that can think is told not to, unless you choose it", async () => {
  const real = globalThis.fetch; const sent = [];
  globalThis.fetch = async (_, i) => { sent.push(JSON.parse(i.body)); return new Response('data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'); };
  const go = async (model, params) => { for await (const w of new LMStudioProvider("http://x").streamChat([{ role: "system", content: "You are June." }, { role: "user", content: "hi" }], model, params)) void w; return sent.at(-1); };
  try {
    const muse = await go("muse-glimmer-1.5-30b-uncensored");
    assert.equal(muse.reasoning_effort, "none");
    assert.match(muse.messages[0].content, /^You are June\.\n\nReasoning strength: 8\.$/);
    const other = await go("qwen/qwen3-1.7b");
    assert.equal(other.reasoning_effort, "none");
    assert.equal(other.messages[0].content, "You are June.");
    const chosen = await go("muse-glimmer-1.5-30b-uncensored", { thinking: true });
    assert.equal("reasoning_effort" in chosen, false);
    assert.equal(chosen.messages[0].content, "You are June.");
    assert.equal("thinking" in chosen, false);
  } finally { globalThis.fetch = real; }
});

test("the window is the one the model was loaded with", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => Response.json({ data: String(u).includes("api/v0/models") ? [{ id: "a", loaded_context_length: 4096 }, { id: "b", state: "not-loaded" }] : [] });
  try {
    const p = new LMStudioProvider("http://x");
    assert.equal(await p.contextLength("a"), 4096);
    assert.equal(await p.contextLength("b"), undefined);
  } finally { globalThis.fetch = real; }
});

test("the page never asks LM Studio itself", async () => {
  const real = globalThis.fetch; const urls = [];
  globalThis.fetch = async (u) => { urls.push(String(u)); return Response.json({ data: [{ id: "a/b" }] }); };
  try {
    const p = new LMStudioProvider("http://127.0.0.1:1234/");
    assert.equal(await p.checkConnection(), true);
    assert.equal((await p.listModels())[0].id, "a/b");
  } finally { globalThis.fetch = real; }
  assert.deepEqual([...new Set(urls)], ["/api/lmstudio/v1/models?base=http%3A%2F%2F127.0.0.1%3A1234"]);
});
