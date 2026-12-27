// Whispers in a group, and correcting afterwards who was there.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.FABLE_DB_PATH = ":memory:";
globalThis.window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { assemblePrompt, flushPendingExtraction, generateAssistantReply, nextSpeakerId } = await import("../../lib/chat/generation.ts");
const { privateTo } = await import("../../lib/chat/attendance.ts");
const { parseWhispers } = await import("../../lib/chat/channel.ts");
const { correctAttendance, stretches } = await import("../../lib/chat/presence.ts");
const { getStore } = await import("../../lib/db/index.ts");
const presence = await import("../../app/api/drawer/presence/route.ts");

const cast = [{ id: "june", name: "June Okafor" }, { id: "elias", name: "Elias" }];
const state = store.getState;
const chat = (id) => state().chats.find((c) => c.id === id);
const past = "2020-01-01T00:00:00.000Z";

test("marked words leave the line, and a mark that cannot be followed is an error", () => {
  assert.deepEqual(parseWhispers("I pour the wine. [whisper June: Meet me at the pier.] Then I sit.", cast),
    { whispers: [{ to: "june", text: "Meet me at the pier." }], aloud: "I pour the wine. Then I sit." });
  assert.deepEqual(parseWhispers("[Whispers to Elias: hush] [whisper june okafor: go]", cast),
    { whispers: [{ to: "elias", text: "hush" }, { to: "june", text: "go" }], aloud: "" });
  // Left open: the rest is private, never public
  assert.deepEqual(parseWhispers("Hello. [whisper June: the code\nis 417", cast), { whispers: [{ to: "june", text: "the code\nis 417" }], aloud: "Hello." });
  assert.equal(parseWhispers("I whisper to June: hello", cast), null);
  for (const bad of ["[whisper Jnue: x]", "[whisper June and Elias: x]", "[whisper: x]", "[whisper June x]", "[whisper June: ]", "ok [whisper"]) {
    assert.ok(parseWhispers(bad, cast).error, bad);
  }
});

function scene(t, id, messages) {
  store.setState({
    characters: cast.map((c) => ({ ...c, description: `${c.name} lives here.`, personality: "", scenario: "", firstMessage: "", exampleDialogues: "", systemPrompt: "", tags: [] })),
    personas: [{ id: "nora", name: "Nora", description: "" }], activePersonaId: "nora", isGenerating: false, isExtracting: false, lorebooks: [],
    chats: [{ id, name: id, characterId: "june", memberIds: ["june", "elias"], absentIds: [], messages }],
  });
  const seen = { chat: [], settle: [] };
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    if (url.endsWith("/api/chat")) { seen.chat.push(init.body); return new Response(JSON.stringify({ message: { content: "(whispered) All right." } }) + "\n"); }
    if (url === "/api/drawer/settle") { seen.settle.push(JSON.parse(init.body)); return Response.json({ ok: true }); }
    if (url === "/api/drawer/presence") return presence.POST(new Request("http://localhost" + url, init));
    if (url.startsWith("/api/chat/core-memory")) return Response.json({ coreMemory: null, knownFacts: [], episodes: [], insights: [], sharedLanguage: [] });
    return Response.json({ ok: true });
  });
  return seen;
}
const whisper = (id, to, content) => state().addMessage(id, { chatId: id, role: "user", content, channel: "whisper", characterId: to, ...privateTo(to) });
const sent = async (id, who) => JSON.stringify(await assemblePrompt(id, who));

test("a whisper is answered in a whisper, and the other person never reads either", async (t) => {
  scene(t, "w", []);
  whisper("w", "june", "The code is KESTREL.");
  assert.equal(nextSpeakerId(chat("w"), state().characters), "june");
  assert.match(await sent("w", "june"), /\[Whispering\][\s\S]*out of earshot: Elias[\s\S]*\(whispered, only between you two\) The code/);
  await generateAssistantReply("w");
  const reply = chat("w").messages.at(-1);
  assert.deepEqual([reply.characterId, reply.channel, reply.content, reply.attendance.memberIds], ["june", "whisper", "All right.", ["june"]]);
  state().addMessage("w", { chatId: "w", role: "user", content: "Elias, sit down." });
  assert.doesNotMatch(await sent("w", "elias"), /KESTREL|All right|hisper/);
  assert.doesNotMatch(await sent("w", "june"), /\[Whispering\]/);
});

test("a whisper cannot reach someone who has left", (t) => {
  scene(t, "gone", []);
  whisper("gone", "june", "Psst.");
  state().toggleMemberPresence("gone", "june");
  assert.equal(nextSpeakerId(chat("gone"), state().characters), "elias");
});

test("said beside an open line, the whisper is remembered on its own by the one who heard it", async (t) => {
  const seen = scene(t, "both", []);
  whisper("both", "june", "The code is KESTREL.");
  state().addMessage("both", { chatId: "both", role: "user", content: "Elias, sit down." });
  await generateAssistantReply("both", "elias");
  flushPendingExtraction();
  assert.deepEqual(seen.settle.map((b) => [b.characterId, b.participants.map((p) => p.id), b.messages[0].content]), [
    ["june", ["june", "player"], "The code is KESTREL."],
    ["elias", ["june", "elias", "player"], "Elias, sit down."],
  ]);
  assert.doesNotMatch(JSON.stringify(seen.settle[1]), /KESTREL/);
});

/** Two settled turns: a town, then (the lines to correct) a new town, a promise and a scene. */
function remembered(t, id, legacy = false) {
  const everyone = legacy ? {} : { attendance: { memberIds: ["june", "elias"], personaId: "nora" } };
  const line = (n, role, content) => ({ id: `${id}-${n}`, chatId: id, role, content, timestamp: past, ...(role === "assistant" ? { characterId: "june" } : {}), ...everyone });
  scene(t, id, [line(0, "user", "I live in Ellery."), line(1, "assistant", "Nice."), line(2, "user", "I moved to Skellan."), line(3, "assistant", "I'll visit."),
    line(4, "user", "Good night."), line(5, "assistant", "Night.")]);
  const s = getStore(), known = legacy ? [] : ["june", "elias", "player"];
  s.patchAppState({ upserts: { chats: [chat(id)], characters: state().characters } });
  for (const [who, name] of [["player", "Nora"], ["june", "June"], ["elias", "Elias"]]) s.ensureEntity(id, who, "character", name);
  const lives = (where) => s.assertFact(id, { subjectId: "player", predicate: "lives_in", objectLiteral: where, knownTo: known });
  lives("Ellery");
  s.saveMemorySnapshot(id, `${id}-1`);
  lives("Skellan");
  s.insertCommitment(id, "june", "Visit Nora in Skellan", "player", known);
  s.insertMemoryCard(id, { title: "The move", content: "Nora moved.", tags: ["episode"], entityIds: [], importance: 0.5, knownTo: known });
  s.saveMemorySnapshot(id, `${id}-3`);
  s.assertFact(id, { subjectId: "player", predicate: "likes", objectLiteral: "tea", knownTo: known });
  s.saveMemorySnapshot(id, `${id}-5`);
  const knows = (who) => s.queryFacts(id, "player").filter((f) => !f.knownTo.length || f.knownTo.includes(who)).map((f) => f.objectLiteral).sort();
  return { s, knows };
}

for (const legacy of [false, true]) test(`leaving someone out takes back what they learned there, and only that${legacy ? " (old chat)" : ""}`, async (t) => {
  const id = legacy ? "old" : "fix", { s, knows } = remembered(t, id, legacy);
  assert.deepEqual(knows("elias"), ["Skellan", "tea"]);
  assert.ok(await correctAttendance(id, [`${id}-2`, `${id}-3`], ["june"]) >= 3);
  assert.deepEqual(knows("elias"), ["Ellery", "tea"], "he still believes the old town");
  assert.deepEqual(knows("june"), ["Skellan", "tea"]);
  assert.deepEqual(s.listAllCommitments(id)[0].knownTo, ["june", "player"]);
  assert.deepEqual(s.listMemoryCards(id)[0].knownTo, ["june", "player"]);
  assert.doesNotMatch(await sent(id, "elias"), /Skellan/);
  assert.deepEqual(stretches(chat(id)).map((p) => p.who.length), [2, 1, 2]);
  s.patchAppState({ upserts: { chats: [chat(id)] } });
  // and back again
  await correctAttendance(id, [`${id}-2`, `${id}-3`], ["june", "elias"]);
  assert.deepEqual(knows("elias"), ["Skellan", "tea"]);
  assert.deepEqual(knows("june"), ["Skellan", "tea"]);
});

test("a later turn that stored something from those lines again is corrected too", async (t) => {
  const { s, knows } = remembered(t, "again");
  // Written by the turn after next, which only had the move as context
  s.assertFact("again", { subjectId: "player", predicate: "has", objectLiteral: "moved to skellan recently", knownTo: ["june", "elias", "player"] });
  s.saveMemorySnapshot("again", "again-5");
  await correctAttendance("again", ["again-2", "again-3"], ["june"]);
  assert.deepEqual(knows("elias"), ["Ellery", "tea"]);
  assert.deepEqual(knows("june"), ["Skellan", "moved to skellan recently", "tea"]);
});

test("whoever speaks a line stays on it, and nothing changes while a reply is written", async (t) => {
  remembered(t, "own");
  await correctAttendance("own", ["own-3"], ["elias"]);
  assert.deepEqual(chat("own").messages[3].attendance.memberIds, ["june", "elias"]);
  store.setState({ isGenerating: true });
  await assert.rejects(correctAttendance("own", ["own-2"], ["june"]), /still being written/);
});
