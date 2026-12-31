// Regenerate removed the old reply first; with the model down it was simply gone.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";

globalThis.window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { useUiStore: ui } = await import("../../lib/store/ui.ts");
const { regenerateLastReply, stopGeneration, flushPendingExtraction } = await import("../../lib/chat/generation.ts");
after(() => flushPendingExtraction()); // or its two-minute timer keeps the run open
const { changedFields } = await import("../../lib/store/changedFields.ts");

const m = (id, role, content, x = {}) => ({ id, chatId: "c", role, content, timestamp: "2026-01-01T10:00:00Z", ...(role === "assistant" ? { characterId: "june" } : {}), ...x });
const messages = () => store.getState().chats[0].messages;
let model, asked;
beforeEach(() => {
  asked = [];
  model = () => new Response(JSON.stringify({ message: { content: "new" } }) + "\n");
  globalThis.fetch = async (u, i = {}) => {
    u = String(u);
    if (u.includes("/api/chat/core-memory")) return Response.json({ coreMemory: null, knownFacts: [], episodes: [], insights: [], sharedLanguage: [] });
    if (u.includes("11434")) { asked.push(JSON.parse(i.body)); return model(); }
    return Response.json({ ok: true });
  };
});
const open = (...msgs) => store.setState({
  characters: [{ id: "june", name: "June", description: "", personality: "", scenario: "", firstMessage: "", tags: [] }], personas: [], isGenerating: false,
  chats: [{ id: "c", name: "c", characterId: "june", providerId: "ollama", modelId: "stub", updatedAt: "2026-01-01", messages: msgs }],
});

test("the model is down: the old reply comes back whole, and the reason is said", async () => {
  model = () => { throw new TypeError("fetch failed"); };
  open(m("u", "user", "hi"), m("a", "assistant", "old", { rating: "up" }));
  await regenerateLastReply("c");
  assert.deepEqual(messages().map((x) => x.content), ["hi", "old"]);
  assert.equal(messages()[1].rating, "up");
  assert.match(ui.getState().remoteNotices.at(-1).text, /the old one is back.*fetch failed/);
});

test("a retry of a failed reply that fails again shows the failure", async () => {
  model = () => { throw new TypeError("fetch failed"); };
  open(m("u", "user", "hi"), m("a", "assistant", "⚠️ failed", { error: true }));
  await regenerateLastReply("c");
  assert.equal(messages().length, 2);
  assert.equal(messages()[1].error, true);
});

test("when it works the new reply replaces the old", async () => {
  open(m("u", "user", "hi"), m("a", "assistant", "old"));
  await regenerateLastReply("c");
  assert.deepEqual(messages().map((x) => x.content), ["hi", "new"]);
});

test("Stop while memory is being taken back keeps the old reply", async () => {
  open(m("u", "user", "hi"), m("a", "assistant", "old"));
  const job = regenerateLastReply("c");
  stopGeneration();
  await job;
  assert.deepEqual(messages().map((x) => x.content), ["hi", "old"]);
  assert.equal(asked.length, 0);
});

test("a text they sent on their own is written again as one", async () => {
  open(m("u", "user", "Good night."), m("a", "assistant", "miss you", { channel: "text", outreach: { trigger: "checkin", reason: "it has been a while" } }));
  await regenerateLastReply("c");
  assert.equal(messages()[1].content, "new");
  assert.equal(messages()[1].channel, "text");
  assert.equal(messages()[1].outreach.trigger, "checkin");
  assert.match(asked[0].messages.at(-1).content, /it has been a while/);
});

test("a missed call is not deleted", async () => {
  open(m("u", "user", "hi"), m("a", "assistant", "", { channel: "call", callEvent: { kind: "missed" } }));
  await regenerateLastReply("c");
  assert.equal(messages().length, 2);
  assert.equal(messages()[1].callEvent.kind, "missed");
});

test("an editor saves only what was changed in it", () => {
  assert.deepEqual(changedFields({ name: "June", tags: ["a"], voice: { demo: "x" } }, { name: "June", tags: ["a", "b"], voice: undefined }), { tags: ["a", "b"], voice: undefined });
});
