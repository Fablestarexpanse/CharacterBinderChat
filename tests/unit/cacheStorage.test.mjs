// A full browser store used to throw out of every action: no reply, or stuck on "Generating…".
import { test } from "node:test";
import assert from "node:assert/strict";

const box = {}; let max = Infinity;
const ls = { getItem: (k) => box[k] ?? null, removeItem: (k) => { delete box[k]; }, setItem: (k, v) => { if (v.length > max) throw new DOMException("full", "QuotaExceededError"); box[k] = v; } };
globalThis.window = { localStorage: ls };
const { useFableStore: store } = await import("../../lib/store/index.ts");
const cached = () => JSON.parse(box["fablechat-store"]).state;
const chat = (id, day, size) => ({ id, name: id, updatedAt: `2026-01-0${day}`, messages: [{ id: `m-${id}`, chatId: id, role: "user", content: "x".repeat(size), timestamp: "" }] });

test("while the server lacks the chats, the old cached copy is left alone", () => {
  store.setState({ syncReady: true, lastSyncError: "down", chats: [chat("a", 1, 10)] });
  max = 20_000;
  store.setState({ chats: [chat("a", 1, 10), chat("b", 2, 50_000)] });
  assert.equal(store.getState().chats.length, 2, "the change itself went through");
  assert.deepEqual(cached().chats.map((c) => c.id), ["a"]);
});

test("once it is full only the newest chat is cached, and other things still are", () => {
  max = 90_000;
  store.setState({ lastSyncError: null, chats: [chat("a", 1, 60_000), chat("b", 2, 60_000)], globalInstructions: { systemPrompt: "kept" } });
  assert.equal(store.getState().chats.length, 2);
  assert.deepEqual(cached().chats.map((c) => c.id), ["b"]);
  assert.equal(cached().globalInstructions.systemPrompt, "kept");
});

test("when even one chat is too big, none is cached and nothing throws", () => {
  store.setState({ chats: [chat("c", 3, 200_000)], defaultPresetId: "p" });
  assert.deepEqual(cached().chats, []);
  assert.equal(cached().chats.length, 0);
  store.getState().setIsGenerating(true);
  assert.equal(store.getState().isGenerating, true);
});
