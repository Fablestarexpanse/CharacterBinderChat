// A group character may only draw on what they were there for or were told.
// Every check here looks at what is actually sent to a model or returned to one,
// because a leak anywhere upstream shows up there and nowhere else.

import { test } from "node:test";
import assert from "node:assert/strict";

process.env.FABLE_DB_PATH = ":memory:";
globalThis.window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { assemblePrompt, flushPendingExtraction, generateAssistantReply, nextSpeakerId } = await import("../../lib/chat/generation.ts");
const { textAudience, privateTo } = await import("../../lib/chat/attendance.ts");
const { extractMemory } = await import("../../lib/server/memoryExtractor.ts");
const { writeEpisode } = await import("../../lib/server/episodeWriter.ts");
const { getStore } = await import("../../lib/db/index.ts");
const { GET } = await import("../../app/api/chat/core-memory/route.ts");

const CODE = "KESTREL-417";
const state = store.getState;
const chat = (id) => state().chats.find(c => c.id === id);
const at = "2026-01-01T00:00:00.000Z";

/** June and Elias with Nora. Nora tells June a secret while Elias is out, then he comes back. */
function scene(t, id, { group = true, stamped = true } = {}) {
  const who = (...memberIds) => stamped && group ? { attendance: { memberIds, personaId: "nora" } } : {};
  const line = (n, role, content, extra) => ({ id: `${id}-${n}`, chatId: id, role, content, timestamp: at,
    ...(role === "assistant" ? { characterId: "june" } : {}), ...extra });
  store.setState({
    characters: ["June", "Elias"].map(name => ({ id: name.toLowerCase(), name, description: `${name} lives here.`,
      personality: "", scenario: "", firstMessage: "", exampleDialogues: "", systemPrompt: "", tags: [] })),
    personas: [{ id: "nora", name: "Nora", description: "" }], activePersonaId: "nora", isGenerating: false,
    lorebooks: [{ id: "book", name: "Book", entries: [{ id: "e", lorebookId: "book", key: "KESTREL", value: "HIDDENLORE", enabled: true }] }],
    chats: [{ id, name: id, characterId: "june", lorebookIds: ["book"], ...(group ? { memberIds: ["june", "elias"], absentIds: [] } : {}), messages: [
      line(0, "user", "Good morning, both.", who("june", "elias")),
      line(1, "user", `The letter is in locker ${CODE}.`, who("june")),
      line(2, "assistant", "I will keep it to myself.", who("june")),
      line(3, "user", "Elias, you're back.", who("june", "elias")),
    ] }],
  });
  getStore().patchAppState({ upserts: { chats: [chat(id)], characters: state().characters } });
  const seen = { recall: [], chat: [], prompts: [], reply: {} };
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    if (url.startsWith("/api/chat/core-memory")) { seen.recall.push(decodeURIComponent(url)); return GET(new Request("http://localhost" + url)); }
    if (url.includes("embed")) return new Response(null, { status: 503 });
    if (url.endsWith("/api/chat")) { seen.chat.push(init.body); return new Response(JSON.stringify({ message: { content: seen.say ?? "All right." } }) + "\n"); }
    if (url.endsWith("/api/generate")) { seen.prompts.push(JSON.parse(init.body).prompt); return Response.json({ response: JSON.stringify(seen.reply) }); }
    return Response.json({ ok: true });
  });
  return seen;
}
const people = { june: { id: "june", name: "June" }, elias: { id: "elias", name: "Elias" }, player: { id: "player", name: "Nora" } };
const task = (chatId, ids, characterId = ids[0], extra = {}) => ({
  chatId, characterId, characterName: people[characterId].name, personaName: "Nora",
  providerType: "ollama", providerBaseUrl: "http://localhost:11434", modelId: "stub",
  messages: [{ role: "user", speaker: "Nora", content: "…" }], participants: [...ids, "player"].map(i => people[i]), ...extra,
});
const sent = async (id, who) => JSON.stringify(await assemblePrompt(id, who));

test("an unheard line reaches neither the prompt, the lore scan nor the recall query", async t => {
  const seen = scene(t, "secret");
  const june = await sent("secret", "june");
  assert.match(june, /KESTREL-417/); assert.match(june, /HIDDENLORE/);
  seen.recall.length = 0;
  const elias = await sent("secret", "elias");
  assert.doesNotMatch(elias, /KESTREL|HIDDENLORE|keep it to myself/);
  assert.doesNotMatch(seen.recall.join(), /KESTREL/);
  assert.match(elias, /Good morning, both/); assert.match(elias, /you're back/);
});

test("direct chats and older group lines without a roster read as they always did", async t => {
  scene(t, "direct", { group: false });
  assert.match(await sent("direct", "june"), /KESTREL-417/);
  scene(t, "older", { stamped: false });
  assert.match(await sent("older", "elias"), /KESTREL-417/);
});

test("someone who walks in on a conversation is told they missed it, not what was said", async t => {
  scene(t, "arrive");
  store.setState({ chats: [{ ...chat("arrive"), messages: chat("arrive").messages.slice(0, 3) }] });
  const p = await assemblePrompt("arrive", "elias");
  assert.equal(p.history.at(-1).role, "user");
  assert.match(p.history.at(-1).content, /Elias/);
  assert.match(p.history.at(-1).content, /did not hear/);
  assert.doesNotMatch(JSON.stringify(p.history), /KESTREL/);
});

test("a running joke is one you said too, not a character's own passing line", async t => {
  const seen = scene(t, "jokes");
  seen.reply = { shared_language: [{ kind: "phrase", text: "Keep it warm by the fire" }, { kind: "ritual", text: "Tapping the kettle twice for luck" }] };
  await extractMemory(task("jokes", ["june"], "june", { messages: [
    { role: "assistant", speaker: "June", content: "Keep it warm by the fire." }, { role: "user", speaker: "Nora", content: "*taps the kettle twice* For luck." }] }));
  const june = await sent("jokes", "june");
  assert.match(june, /Tapping the kettle twice/);
  assert.doesNotMatch(june, /Keep it warm/);
});

test("scenes, understandings, nicknames and promises stay with who was there", async t => {
  const seen = scene(t, "cards");
  seen.reply = { title: "CARDMARK", content: "CARDMARK scene", insights: [{ content: "INSIGHTMARK" }],
    shared_language: [{ kind: "nickname", text: "NICKMARK" }], commitments: [{ promisor: "june", description: "PROMISEMARK keep quiet" }] };
  await extractMemory(task("cards", ["june"], "june", { messages: [{ role: "user", speaker: "Nora", content: "I call her NICKMARK." }] }));
  await writeEpisode(task("cards", ["june"], "june", { mode: "episode" }));
  await writeEpisode(task("cards", ["june", "elias"], "june", { mode: "reflect" }));
  seen.reply = {};
  await extractMemory(task("cards", ["june", "elias"], "june"));
  await extractMemory(task("cards", ["june", "elias"], "elias"));
  const june = await sent("cards", "june"), elias = await sent("cards", "elias");
  for (const m of ["CARDMARK", "INSIGHTMARK", "NICKMARK", "PROMISEMARK"]) {
    assert.match(june, new RegExp(m), "June keeps " + m);
    assert.doesNotMatch(elias, new RegExp(m), "Elias never sees " + m);
  }
});

test("private cards do not use up the room for ones a character does know", async t => {
  scene(t, "room");
  const s = getStore();
  for (let i = 0; i < 6; i++) s.insertMemoryCard("room", { title: "p" + i, content: "private", tags: ["episode"], entityIds: [], importance: 0.9, knownTo: ["june", "player"] });
  s.insertMemoryCard("room", { title: "OPEN", content: "shared", tags: ["episode"], entityIds: [], importance: 0.1, knownTo: ["june", "elias", "player"] });
  assert.match(await sent("room", "elias"), /OPEN/);
});

test("the memory model is not shown a private name when it reads a shared scene", async t => {
  const seen = scene(t, "names");
  seen.reply = { entities: [{ id: "zorvane", name: "Zorvane", type: "character" }, { id: "quell", name: "Quell", type: "place" }],
    facts: [{ subject: "zorvane", predicate: "owes", object: "june" }] };
  await extractMemory(task("names", ["june"]));
  seen.prompts.length = 0;
  await writeEpisode(task("names", ["june", "elias"], "elias", { mode: "episode" }));
  await extractMemory(task("names", ["june", "elias"], "elias"));
  assert.equal(seen.prompts.length, 3);
  for (const p of seen.prompts) assert.doesNotMatch(p, /zorvane|quell/i);
  assert.equal(getStore().listEntities("names").filter(e => e.name === "Zorvane").length, 1, "named again, it is still one entity");
  seen.prompts.length = 0;
  await extractMemory(task("names", ["june"]));
  assert.match(seen.prompts[0], /zorvane/i);
});

test("a merged entity is known to everyone who knew either name", t => {
  scene(t, "merge");
  const s = getStore();
  s.ensureEntity("merge", "a", "place", "Quell", "", ["june", "player"]);
  s.ensureEntity("merge", "b", "place", "The Quell", "", ["elias", "player"]);
  s.mergeEntity("merge", "a", "b");
  assert.deepEqual([...s.getEntity("merge", "b").knownTo].sort(), ["elias", "june", "player"]);
});

test("feelings do not move over a scene someone missed", async t => {
  const seen = scene(t, "stats");
  seen.reply = { stat_changes: ["june", "elias"].map(observer => ({ observer, target: "player", stat: "trust", delta: 5 })) };
  await extractMemory(task("stats", ["june"]));
  assert.ok(getStore().getStat("stats", "june", "player", "trust"));
  assert.ok(!getStore().getStat("stats", "elias", "player", "trust"));
});

test("a promise kept while someone is away is still open to them, and told twice it is held once", async t => {
  const seen = scene(t, "promise"), s = getStore();
  const open = (who) => s.listAllCommitments("promise", "active").filter(c => c.knownTo.includes(who)).length;
  seen.reply = { commitments: [{ promisor: "june", description: "Repair the harbor lantern" }] };
  await extractMemory(task("promise", ["june"]));
  await extractMemory(task("promise", ["june", "elias"]));
  assert.deepEqual([open("june"), open("elias")], [1, 1]);
  seen.reply = { state: "kept", resolved_commitments: [{ match: "repair harbor lantern", status: "fulfilled", quote: "It shines again" }] };
  await extractMemory(task("promise", ["june"], "june", { messages: [{ role: "user", speaker: "Nora", content: "It shines again!" }] }));
  assert.deepEqual([open("june"), open("elias")], [0, 1]);
});

test("your lock and pin survive a fact being told to more people, and undoing a correction leaves one copy", t => {
  scene(t, "curate");
  const s = getStore(), all = ["june", "elias", "player"];
  s.ensureEntity("curate", "elias", "character", "Elias");
  const { factId } = say("curate", "Oak Row", ["june", "player"]);
  s.updateFact("curate", factId, { pinned: true, locked: true });
  say("curate", "Oak Row", all);
  const [told] = s.queryFacts("curate", "elias");
  assert.ok(told.pinned && told.locked);
  assert.ok(say("curate", "Elm Row", ["june", "player"]).blockedByLock);
  s.updateFact("curate", told.id, { locked: false });
  const wrong = say("curate", "Elm Row", ["june", "player"]);
  s.deleteFact("curate", wrong.factId);
  assert.deepEqual(s.queryFacts("curate", "elias").map(f => [f.objectLiteral, f.knownTo]), [["Oak Row", all]]);
});

const recall = (id, who) => getStore().queryFacts(id, "elias").filter(f => !f.knownTo.length || f.knownTo.includes(who)).map(f => f.objectLiteral);
const say = (id, object, knownTo) => getStore().assertFact(id, { subjectId: "elias", predicate: "lives_at", objectLiteral: object, knownTo });

test("telling someone later lets them in on it; a private correction leaves others believing the old version", t => {
  scene(t, "belief");
  getStore().ensureEntity("belief", "elias", "character", "Elias");
  const all = ["june", "elias", "player"];
  say("belief", "Oak Row", all);
  say("belief", "Elm Row", ["june", "player"]);
  assert.deepEqual(recall("belief", "june"), ["Elm Row"]);
  assert.deepEqual(recall("belief", "elias"), ["Oak Row"]);
  say("belief", "Elm Row", all);
  assert.deepEqual(recall("belief", "elias"), ["Elm Row"], "told, so the old belief is gone");
  assert.equal(getStore().queryFacts("belief", "elias").length, 1);
});

test("a fact everyone knew before rosters were kept splits the same way", t => {
  scene(t, "public");
  getStore().ensureEntity("public", "elias", "character", "Elias");
  say("public", "Oak Row", []);
  say("public", "Elm Row", ["june", "player"]);
  assert.deepEqual(recall("public", "elias"), ["Oak Row"]);
  say("public", "Ash Row", []);
  assert.deepEqual(recall("public", "june"), ["Ash Row"], "your own entry replaces every version");
  assert.equal(getStore().queryFacts("public", "elias").length, 1);
});

test("a branch from before someone was told does not carry the telling back", t => {
  scene(t, "rewind");
  const s = getStore();
  s.ensureEntity("rewind", "elias", "character", "Elias");
  say("rewind", "Elm Row", ["june", "player"]);
  s.insertCommitment("rewind", "elias", "Paint the fence", "player", ["june", "player"]);
  s.saveMemorySnapshot("rewind", "rewind-2");
  say("rewind", "Elm Row", ["june", "elias", "player"]);
  const go = (from, to, a, b) => s.branchMemory({ fromChatId: from, toChatId: to, keptMessageIds: [a], fallbackCutoff: 9e9, messageIdMap: { [a]: b } });
  go("rewind", "rewind-b", "rewind-2", "b2");
  assert.deepEqual(recall("rewind-b", "elias"), []);
  assert.deepEqual(s.listAllCommitments("rewind-b")[0].knownTo, ["june", "player"]);
  go("rewind-b", "rewind-c", "b2", "c2");
  assert.deepEqual(recall("rewind-c", "elias"), [], "nor does a branch of the branch");
});

test("memories carried into another chat keep who knows them", t => {
  scene(t, "carry");
  const s = getStore();
  s.ensureEntity("carry", "june", "character", "June");
  s.insertCommitment("carry", "june", "Keep quiet", "player", ["june", "player"]);
  s.insertMemoryCard("carry", { title: "a", content: "b", tags: ["episode"], entityIds: [], importance: 0.5, knownTo: ["june", "player"] });
  s.transferMemory("carry", "carry-2");
  assert.deepEqual(s.listAllCommitments("carry-2")[0].knownTo, ["june", "player"]);
  assert.deepEqual(s.listMemoryCards("carry-2")[0].knownTo, ["june", "player"]);
});

// ── Texting one person in a group ────────────────────────────────────────────

test("a text to one person is theirs alone, answered by them even when they are away", async t => {
  const seen = scene(t, "text");
  store.setState({ chats: [{ ...chat("text"), absentIds: ["elias"] }] });
  state().addMessage("text", { chatId: "text", role: "user", content: "Meet me at PIER-9.", channel: "text", ...privateTo("elias") });
  assert.equal(nextSpeakerId(chat("text"), state().characters), "elias");
  t.after(flushPendingExtraction); // or its idle timer holds the run open
  assert.ok(await generateAssistantReply("text"));
  const reply = chat("text").messages.at(-1);
  assert.equal(reply.characterId, "elias"); assert.equal(reply.channel, "text");
  assert.deepEqual(reply.attendance.memberIds, ["elias"], "the answer is private too");
  assert.match(seen.chat[0], /PIER-9/); assert.doesNotMatch(seen.chat[0], /KESTREL/);
  assert.doesNotMatch(seen.chat[0], /Also present/, "he is not in the room");
  assert.deepEqual(textAudience(chat("text")), ["elias"], "the next text carries on with him");
  assert.deepEqual(textAudience(chat("text"), "june"), ["june"]);
  assert.ok(await generateAssistantReply("text", "june"));
  assert.equal(chat("text").messages.at(-1).channel, undefined, "June, asked to speak, speaks in the room");
  assert.doesNotMatch(seen.chat[1], /PIER-9|by text/);
  assert.doesNotMatch(seen.chat[1], /still a secret/, "she is not told there is one");
  // Back in the room after others have talked, he is no longer on the phone
  state().addMessage("text", { chatId: "text", role: "user", content: "June, shall we?" });
  store.setState({ chats: [{ ...chat("text"), absentIds: [] }] });
  assert.ok(await generateAssistantReply("text", "elias"));
  const back = chat("text").messages.at(-1);
  assert.equal(back.channel, undefined);
  assert.deepEqual(back.attendance.memberIds, ["june", "elias"]);
  assert.match(seen.chat[2], /Also present/); assert.match(seen.chat[2], /PIER-9/);
  assert.match(seen.chat[2], /by text, only between you two\) Meet me/, "or he mentions it in front of the others");
  assert.match(seen.chat[2], /Everyone here hears what Elias says now/);
  assert.match(seen.chat[2], /did not hear/); assert.doesNotMatch(seen.chat[2], /shall we/);
});

test("a reply does not keep the name or label the model copied from the history", async t => {
  const seen = scene(t, "label");
  t.after(flushPendingExtraction);
  const said = async (say, who) => { seen.say = say; await generateAssistantReply("label", who); return chat("label").messages.at(-1).content; };
  assert.equal(await said("June: Morning, Nora.", "june"), "Morning, Nora.");
  assert.equal(await said("June nods: fine.", "june"), "June nods: fine.");
  assert.equal(await said("Elias: he asked me too.", "june"), "Elias: he asked me too.", "someone else's name is left alone");
  state().addMessage("label", { chatId: "label", role: "user", content: "Where?", channel: "text", ...privateTo("elias") });
  assert.equal(await said("(by text, only between you two) Elias: The pier.", "elias"), "The pier.");
});

test("a character is told who was not there for what they heard and remember", async t => {
  scene(t, "aware");
  const s = getStore();
  s.ensureEntity("aware", "player", "character", "Nora");
  s.assertFact("aware", { subjectId: "player", predicate: "hid_letter_in", objectLiteral: CODE, knownTo: ["june", "player"] });
  s.assertFact("aware", { subjectId: "player", predicate: "likes", objectLiteral: "rye bread", knownTo: ["june", "elias", "player"] });
  s.insertMemoryCard("aware", { title: "The letter", content: "Nora told me where it is.", tags: ["episode"], importance: 0.5, knownTo: ["june", "player"] });
  const p = await assemblePrompt("aware", "june");
  const lines = p.history.slice(1).map(h => h.content);
  assert.match(lines.find(l => l.includes(CODE)), /^Nora: \(Elias was not there\) /);
  assert.doesNotMatch(lines.find(l => l.includes("Good morning, both")), /was not there/);
  assert.doesNotMatch(p.history.filter(h => h.role === "assistant").map(h => h.content).join(), /was not there/, "never on their own lines, or they copy it");
  assert.match(p.systemPrompt, /KESTREL-417"? \(Elias was not there\)/);
  assert.match(p.systemPrompt, /where it is\. \(Elias was not there\)/);
  assert.match(p.systemPrompt, /rye bread"? \(Elias knows too\)/);
  assert.match(p.systemPrompt, /did not hear/, "and what the mark means");
  assert.doesNotMatch(await sent("aware", "elias"), /KESTREL|June was not there/);
});

test("direct chats and older group lines get no such marks", async t => {
  scene(t, "plain", { group: false });
  assert.doesNotMatch(await sent("plain", "june"), /was not there/);
  scene(t, "old", { stamped: false });
  // The notes explain the mark; no line may carry it
  const lines = (await assemblePrompt("old", "june")).history.slice(1).map((m) => m.content.split("[End of notes.").at(-1));
  assert.doesNotMatch(lines.join("\n"), /was not there/);
});
