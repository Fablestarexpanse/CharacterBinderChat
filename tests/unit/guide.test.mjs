// The first-time guide's "Ready" mark and its open-once rule (lib/guide.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasChatted, memoryReady, firstVisit } from "../../lib/guide.ts";

const st = (o = {}) => ({ settings: {}, memoryModel: { id: "qwen3:4b" }, ollama: { running: true, models: [] }, builtin: { installed: false }, ...o });

test("memory is ready with the memory model in Ollama, a utility model, or the built-in one", () => {
  assert.equal(memoryReady(st()), false);
  assert.equal(memoryReady(st({ ollama: { running: true, models: ["qwen3:4b"] } })), true);
  assert.equal(memoryReady(st({ ollama: { running: true, models: ["llama3:latest"] } }), "llama3"), true);
  assert.equal(memoryReady(st({ builtin: { installed: true } })), true);
});

test("a model in an Ollama that is not running is not ready", () => {
  assert.equal(memoryReady(st({ ollama: { running: false, models: ["qwen3:4b"] } })), false);
});

test("the guide opens once per browser, and never when storage refuses", () => {
  const m = new Map(), box = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.equal(firstVisit(box), true);
  assert.equal(firstVisit(box), false);
  assert.equal(firstVisit({ getItem() { throw new Error("no"); }, setItem() {} }), false);
});

test("the demo's own lines do not count as having chatted", () => {
  const t = (min) => new Date(Date.UTC(2027, 0, 1, 12, min)).toISOString();
  const demo = { id: "demo-night-shift", createdAt: t(0), messages: [{ role: "user", timestamp: t(20) }] };
  assert.equal(hasChatted([demo]), false);
  assert.equal(hasChatted([{ ...demo, messages: [...demo.messages, { role: "user", timestamp: t(50) }] }]), true);
  assert.equal(hasChatted([{ id: "chat-1", createdAt: t(0), messages: [{ role: "user", timestamp: t(1) }] }]), true);
  assert.equal(hasChatted([{ id: "chat-1", createdAt: t(0), messages: [{ role: "assistant", timestamp: t(1) }] }]), false);
});
