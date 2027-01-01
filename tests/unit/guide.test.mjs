// The first-time guide's "Ready" mark and its open-once rule (lib/guide.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryReady, firstVisit } from "../../lib/guide.ts";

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
