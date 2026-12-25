import { test } from "node:test";
import assert from "node:assert/strict";

process.env.FABLE_DB_PATH = ":memory:";
globalThis.window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { generateAssistantReply, flushPendingExtraction, regenerateLastReply, rereadAfterEdit, nextSpeakerId } =
  await import("../../lib/chat/generation.ts");
const { extractMemory } = await import("../../lib/server/memoryExtractor.ts");
const { getStore } = await import("../../lib/db/index.ts");
const state = store.getState;
const chat = () => state().chats[0];
const secret = "The letter is in locker KESTREL-417.";

function scene(t, id, absentIds = ["elias"]) {
  const tasks = [];
  const characters = ["June", "Elias"].map(name => ({ id: name.toLowerCase(), name, description: "", tags: [] }));
  store.setState({ characters, personas: [{ id: "nora", name: "Nora", description: "" }], activePersonaId: "nora",
    chats: [{ id, name: id, characterId: "june", messages: [],
      ...(absentIds ? { memberIds: ["june", "elias"], absentIds } : {}) }] });
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    if (url.endsWith("/api/chat")) return new Response(JSON.stringify({ message: { content: "I will wait by the door." } }) + "\n");
    if (url.includes("embed")) return new Response(null, { status: 503 });
    if (url.endsWith("/api/generate")) return Response.json({ response: JSON.stringify({
      facts: [{ subject: "june", predicate: "knows", object: "KESTREL-417" }],
    }) });
    if (init.method === "POST") tasks.push({ url, ...JSON.parse(init.body) });
    return Response.json({ ok: true, coreMemory: null });
  });
  t.after(async () => { flushPendingExtraction(); await new Promise(resolve => setImmediate(resolve)); });
  state().addMessage(id, { chatId: id, role: "user", content: secret });
  return tasks;
}

test("a return before flush does not add a witness, even after JSON round-trip", async t => {
  const tasks = scene(t, "return");
  assert.ok(await generateAssistantReply("return"));
  state().toggleMemberPresence("return", "elias");
  store.setState({ chats: JSON.parse(JSON.stringify(state().chats)), activePersonaId: null });
  flushPendingExtraction();
  const task = tasks.find(x => x.url === "/api/drawer/settle");
  assert.equal(task.personaName, "Nora");
  assert.equal(task.messages[0].content, secret);
  assert.ok((await extractMemory(task)).ok);
  assert.deepEqual(getStore().queryFacts("return", "june")[0].knownTo, ["june", "player"]);
});

test("one present member stays a group and a later batch cannot restamp the secret", async t => {
  const tasks = scene(t, "rolling");
  await generateAssistantReply("rolling");
  flushPendingExtraction();
  state().toggleMemberPresence("rolling", "elias");
  state().addMessage("rolling", { chatId: "rolling", role: "user", content: "June looks anxious." });
  await generateAssistantReply("rolling", "elias");
  flushPendingExtraction();
  const jobs = tasks.filter(x => x.messages);
  assert.equal(jobs.length, 2);
  for (const job of jobs.slice(0, 1)) assert.deepEqual(job.participants?.map(p => p.id), ["june", "player"]);
  for (const job of jobs.slice(1)) assert.deepEqual(job.messages.map(m => m.content), ["June looks anxious.", "I will wait by the door."]);
});

test("absent lead cannot speak or replace the sole present member on regenerate", async t => {
  const tasks = scene(t, "lead", ["june"]);
  assert.equal(nextSpeakerId(chat(), state().characters), "elias");
  await generateAssistantReply("lead", "june");
  await regenerateLastReply("lead");
  flushPendingExtraction();
  assert.equal(chat().messages.at(-1).characterId, "elias");
  assert.deepEqual(tasks.filter(x => x.messages).map(x => x.characterId), ["elias"]);
});

test("direct chat keeps its original task format and excludes lines after the settled reply", async t => {
  const tasks = scene(t, "solo", null);
  await generateAssistantReply("solo");
  state().addMessage("solo", { chatId: "solo", role: "user", content: "Later" });
  flushPendingExtraction();
  assert.equal(tasks[0].participants, undefined);
  assert.deepEqual(tasks[0].messages, [{ role: "user", content: secret }, { role: "assistant", content: "I will wait by the door." }]);
});

test("a removed pending reply never settles against a previous assistant line", async t => {
  const tasks = scene(t, "removed");
  state().addMessage("removed", { chatId: "removed", role: "assistant", characterId: "june", content: "Earlier." });
  await generateAssistantReply("removed");
  state().removeMessage("removed", chat().messages.at(-1).id);
  flushPendingExtraction();
  assert.equal(tasks.length, 0);
});

test("unknown older group lines stay out of new tasks without erasing history or changing cadence", async t => {
  const tasks = scene(t, "legacy", []);
  const legacy = Array.from({ length: 23 }, (_, i) => ({
    id: String(i), chatId: "legacy", role: "assistant", characterId: "june", content: "Unknown audience",
  }));
  store.setState({ chats: [{ ...chat(), messages: [...legacy, ...chat().messages] }] });
  await generateAssistantReply("legacy", "elias");
  flushPendingExtraction();
  const jobs = tasks.filter(x => x.messages);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].source.exchanges, 24);
  for (const job of jobs) {
    assert.deepEqual(job.messages.map(m => m.content), [secret, "I will wait by the door."]);
    assert.deepEqual(job.participants.map(p => p.id), ["june", "elias", "player"]);
  }
  assert.equal(chat().messages.length, 25);
});

test("a group without an eligible speaker sends no chat or memory request", async t => {
  const tasks = scene(t, "empty", ["elias"]);
  store.setState({ characters: state().characters.filter(c => c.id !== "june") });
  assert.equal(nextSpeakerId(chat(), state().characters), undefined);
  assert.equal(await generateAssistantReply("empty"), false);
  assert.equal(chat().messages.at(-1).error, true);
  assert.equal(globalThis.fetch.mock.callCount(), 0);
  assert.equal(tasks.length, 0);
});

test("an unsynced edit aborts the ongoing request while unrelated appends do not", async t => {
  scene(t, "edit");
  await generateAssistantReply("edit");
  flushPendingExtraction();
  const request = globalThis.fetch.mock.calls.find(call => call.arguments[0] === "/api/drawer/settle");
  const { signal } = request.arguments[1];
  state().addMessage("edit", { chatId: "edit", role: "user", content: "A later line." });
  assert.equal(signal.aborted, false);
  state().updateMessageContent("edit", chat().messages[0].id, "Changed.");
  assert.equal(signal.aborted, true);
});

test("regenerating a settled reply forgets it before the new one is written; a pending one needs no request", async t => {
  scene(t, "reroll", null);
  const sent = () => globalThis.fetch.mock.calls.map(c => `${c.arguments[1]?.method ?? "GET"} ${c.arguments[0].replace(/^http.*\/\/[^/]+/, "")}`);
  await generateAssistantReply("reroll");
  await regenerateLastReply("reroll");
  assert.ok(!sent().includes("DELETE /api/drawer/settle"));
  flushPendingExtraction();
  const old = chat().messages.at(-1).id;
  const from = sent().length;
  const job = regenerateLastReply("reroll");
  assert.equal(state().isGenerating, true, "a second press is refused while memory is taken back");
  await job;
  const after = sent().slice(from);
  assert.ok(after.indexOf("DELETE /api/drawer/settle") >= 0);
  assert.ok(after.indexOf("DELETE /api/drawer/settle") < after.indexOf("POST /api/chat"));
  const del = globalThis.fetch.mock.calls.find(c => c.arguments[1]?.method === "DELETE");
  assert.deepEqual(JSON.parse(del.arguments[1].body), { chatId: "reroll", messageId: old });
});

test("editing the newest settled exchange reads it again; pending and older lines do not", async t => {
  const tasks = scene(t, "reread", null);
  await generateAssistantReply("reread");
  const [user, reply] = chat().messages;
  rereadAfterEdit("reread", user.id);
  assert.equal(tasks.length, 0, "still pending: read when it settles");
  flushPendingExtraction();
  state().updateMessageContent("reread", user.id, "Changed.");
  rereadAfterEdit("reread", user.id);
  assert.deepEqual(tasks.map(x => [x.source.messageId, x.messages[0].content]), [[reply.id, secret], [reply.id, "Changed."]]);
  state().addMessage("reread", { chatId: "reread", role: "user", content: "Next" });
  await generateAssistantReply("reread");
  flushPendingExtraction();
  rereadAfterEdit("reread", user.id);
  assert.equal(tasks.length, 3, "an older edit leaves memory alone");
});
