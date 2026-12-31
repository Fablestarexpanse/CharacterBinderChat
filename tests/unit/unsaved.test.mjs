// A change made just before a reload was replaced by the server's older copy.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const mem = new Map(); const on = {};
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
globalThis.window = { localStorage, location: { reload() {} }, addEventListener: (n, f) => { on[n] = f; }, removeEventListener() {} };
globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { useUiStore: ui } = await import("../../lib/store/ui.ts");
const { startSync } = await import("../../lib/sync/engine.ts");
const { keepUnsaved } = await import("../../lib/sync/unsaved.ts");

const line = (i) => ({ id: `m${i}`, chatId: "c", role: "user", content: `line ${i}`, timestamp: "2026-01-01T00:00:00Z" });
const chat = (n, day) => ({ id: "c", name: "C", updatedAt: `2026-01-0${day}`, messages: Array.from({ length: n }, (_, i) => line(i)) });
const empty = { characters: [], personas: [], lorebooks: [], scenarios: [], openers: [], presets: [] };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let server, changes, sent;
beforeEach(() => {
  mem.clear(); sent = []; changes = { rev: 5, upserts: {}, removals: {}, events: [] };
  server = { ...empty, chats: [chat(1, 1)], rev: 5, epoch: "e" };
  globalThis.fetch = async (u, i = {}) => {
    if (i.method === "PATCH") { sent.push({ ...JSON.parse(i.body), keepalive: i.keepalive }); return Response.json({ ok: true, rev: 6, prevRev: 5 }); }
    return Response.json(String(u).includes("/changes") ? changes : server);
  };
});
const marker = (x) => mem.set("fablechat-unsaved", JSON.stringify({ epoch: "e", rev: 5, upserts: {}, removals: {}, singletons: [], ...x }));
const lines = () => store.getState().chats[0]?.messages.length;

test("a line sent, then the page reloaded before the save: it is there, and is saved", async () => {
  let stop = startSync(); await wait(20);
  store.getState().addMessage("c", { chatId: "c", role: "user", content: "just now" });
  on.pagehide();                       // closing
  assert.equal(sent[0].keepalive, true);
  assert.equal(sent[0].upserts.chats[0].messages.length, 2);
  stop(); sent = [];
  stop = startSync(); await wait(20);  // the next page: same cache, the server still has the old row
  assert.equal(lines(), 2);
  await wait(900); stop();
  assert.equal(sent[0].upserts.chats[0].messages.at(-1).content, "just now");
  assert.equal(mem.has("fablechat-unsaved"), false, "nothing left to put back");
});

test("with nothing unsaved the server's copy is taken, as before", async () => {
  store.setState({ chats: [chat(3, 9)] });
  const stop = startSync(); await wait(20); stop();
  assert.equal(lines(), 1);
});

test("a note from another database is ignored", async () => {
  store.setState({ chats: [chat(3, 9)] }); marker({ epoch: "older", upserts: { chats: ["c"] } });
  const stop = startSync(); await wait(20); stop();
  assert.equal(lines(), 1);
});

test("a chat carried on elsewhere since is not replaced by this tab's older copy", () => {
  const u = { epoch: "e", rev: 1, upserts: { chats: ["c"] }, removals: {}, singletons: [] };
  assert.deepEqual(keepUnsaved({ chats: [chat(5, 5)] }, { chats: [chat(2, 2)] }, u, new Set(["chats:c"])).next, {});
  assert.equal(keepUnsaved({ chats: [chat(2, 2)] }, { chats: [chat(3, 3)] }, u, new Set(["chats:c"])).next.chats[0].messages.length, 3, "our own write on its way: the newer local copy stands");
});

test("a character changed elsewhere since keeps that version, and you are told", async () => {
  const june = (d) => ({ id: "june", name: "June", description: d });
  server.characters = [june("theirs")]; changes.upserts = { characters: [{ seq: 0, data: june("theirs") }] };
  store.setState({ characters: [june("mine")] }); marker({ rev: 3, upserts: { characters: ["june"] } });
  const stop = startSync(); await wait(20); stop();
  assert.equal(store.getState().characters[0].description, "theirs");
  assert.match(ui.getState().remoteNotices.at(-1).text, /June.*was not saved/);
});

test("something deleted just before the reload stays deleted", () => {
  const u = { epoch: "e", rev: 5, upserts: {}, removals: { characters: ["june"] }, singletons: [] };
  assert.deepEqual(keepUnsaved({ characters: [{ id: "june" }] }, { characters: [] }, u, new Set()).next, { characters: [] });
  assert.deepEqual(keepUnsaved({ characters: [{ id: "june" }] }, { characters: [] }, u, new Set(["characters:june"])).next, {});
});
