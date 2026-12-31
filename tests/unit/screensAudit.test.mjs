// The parts of the screens' audit that have logic of their own: what is a clip,
// what a failed model says, and answers slower than Node's own patience.

import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const { clipExt, renderFilename } = await import("../../lib/media/renders.ts");
const { callLLM } = await import("../../lib/llm/callers.ts");
const { patientFetch } = await import("../../lib/server/patientFetch.ts");

const serve = async (t, handler) => {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
};

test("a clip is known by its address or its job, and keeps its file type", () => {
  assert.equal(clipExt("/api/comfyui/view?filename=clip_1.mp4&type=output"), "mp4");
  assert.equal(clipExt("/api/comfyui/view?filename=clip_1.WEBM"), "webm");
  assert.equal(clipExt("/api/assets/abc", "video"), "mp4");
  assert.equal(clipExt("/api/comfyui/view?filename=mp4_test.png"), null);
  assert.equal(renderFilename("x?filename=a.webm", "0123456789"), "fablechat-01234567.webm");
  assert.equal(renderFilename("x?filename=a.png", "0123456789"), "fablechat-01234567.png");
});

test("a model that fails says why, whichever way the server puts it", async (t) => {
  for (const [body, why] of [
    [JSON.stringify({ error: "Failed to load model" }), /LLM HTTP 500: Failed to load model$/],
    [JSON.stringify({ error: { message: "Context too long" } }), /LLM HTTP 500: Context too long$/],
    ["out of memory", /LLM HTTP 500: out of memory$/], ["", /LLM HTTP 500$/],
  ]) {
    const base = await serve(t, (_, res) => { res.statusCode = 500; res.end(body); });
    await assert.rejects(callLLM({ providerType: "lmstudio", providerBaseUrl: base, modelId: "m" }, "hi"), why);
  }
});

test("patientFetch answers like fetch, and stops when told to", async (t) => {
  const base = await serve(t, (req, res) => {
    if (req.url === "/never") return;
    let sent = ""; req.on("data", (d) => { sent += d; });
    req.on("end", () => { res.statusCode = 201; res.setHeader("X-Test", "yes"); res.end(JSON.stringify({ method: req.method, sent })); });
  });
  const res = await patientFetch(`${base}/`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "héllo" });
  assert.deepEqual([res.status, res.ok, res.headers.get("x-test"), await res.json()], [201, true, "yes", { method: "POST", sent: "héllo" }]);
  await assert.rejects(patientFetch(`${base}/never`, { signal: AbortSignal.timeout(50) }), { name: "TimeoutError" });
  await assert.rejects(patientFetch("http://127.0.0.1:1/"), /ECONNREFUSED/);
});
