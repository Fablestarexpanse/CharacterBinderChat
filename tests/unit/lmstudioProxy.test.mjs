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
