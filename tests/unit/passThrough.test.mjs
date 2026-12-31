// ComfyUI and LM Studio answer through this server at an address taken from the link.
// A page passed on that way once ran its own script inside FableChat.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { NextRequest } from "next/server.js";

let type = "text/html";
const upstream = http.createServer((_q, r) => { r.setHeader("content-type", type); r.end("<script>steal()</script>"); });
await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
after(() => upstream.close());
const base = `http://127.0.0.1:${upstream.address().port}`;

const routes = {
  comfyui: [(await import("../../app/api/comfyui/[...path]/route.ts")).GET, ["view"]],
  lmstudio: [(await import("../../app/api/lmstudio/[...path]/route.ts")).GET, ["v1", "models"]],
};
const ask = (name, headers = {}) => {
  const [get, path] = routes[name];
  return get(new NextRequest(`http://localhost:3000/api/${name}/${path.join("/")}?base=${base}`, { headers: { host: "localhost:3000", ...headers } }), { params: Promise.resolve({ path }) });
};

for (const name of Object.keys(routes)) {
  test(`${name}: a web page is never passed on as one, and nothing may run`, async () => {
    type = "text/html";
    const r = await ask(name);
    assert.equal(r.headers.get("content-type"), "application/octet-stream");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.match(r.headers.get("content-security-policy"), /default-src 'none'; sandbox/);
  });
  test(`${name}: data and media keep their type`, async () => {
    for (type of ["application/json; charset=utf-8", "image/png", "video/mp4", "text/event-stream"]) {
      assert.equal((await ask(name)).headers.get("content-type"), type);
    }
  });
  test(`${name}: another site's page or link is refused, ours is not`, async () => {
    type = "application/json";
    assert.equal((await ask(name, { "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await ask(name, { "sec-fetch-site": "same-site" })).status, 403);
    assert.equal((await ask(name, { "sec-fetch-site": "same-origin" })).status, 200);
  });
}
