// What a memory model may send back: a number for a name, an object for the persona,
// null in a list. Each once lost the turn, or left a document no prompt could be built from.
process.env.FABLE_DB_PATH = ":memory:";
import { test } from "node:test";
import assert from "node:assert/strict";
const { getStore } = await import("../../lib/db/index.ts");
const { settleTurn } = await import("../../lib/server/settlement.ts");
const { buildSystemPrompt } = await import("../../lib/chat/promptBuilder.ts");
const { memoryContent } = await import("../../lib/chat/channel.ts");
const { normalizeText, contentWords } = await import("../../lib/text/overlap.ts");
const s = getStore();

const answer = (x) => { globalThis.fetch = async (u) => /embed|api\/v0/.test(String(u)) ? new Response(null, { status: 503 }) : Response.json({ response: JSON.stringify(x) }); };
async function settle(id, x, lines = ["My sister Lila is 30.", "Nice."], extra = {}) {
  answer(x);
  const messages = lines.map((content, i) => ({ id: `${id}${i}`, chatId: id, role: i % 2 ? "assistant" : "user", ...(i % 2 ? { characterId: "june" } : extra), content }));
  s.patchAppState({ upserts: { chats: [{ id, characterId: "june", messages }] } });
  return settleTurn({
    chatId: id, characterId: "june", characterName: "June", personaName: "Ronan", providerType: "ollama", providerBaseUrl: "http://localhost:11434", modelId: "stub",
    messages: messages.map((m) => ({ role: m.role, content: memoryContent(m) })),
    source: { messageId: messages.at(-1).id, exchanges: 1, lines: messages.map((m) => [m.id, m.characterId ?? null, "scene"]) },
  });
}
const said = (id) => s.queryAllLiveFacts(id).map((f) => `${f.predicate}=${f.objectLiteral ?? f.objectId}`);
const sister = { subject: "player", predicate: "has_sister", object: "Lila" };

test("numbers, nulls and wrong shapes cost at most their own row", async () => {
  await settle("a", {
    entities: [{ id: "room", name: 7, type: "place" }, null, "x"],
    facts: [sister, null, { subject: "player", predicate: "age", object: 30 }, { subject: {}, predicate: 1, object: [] }],
    commitments: { a: 1 }, stat_changes: [null, 4], shared_language: "no", resolved_commitments: [null],
  });
  const facts = said("a").join(" ");
  assert.match(facts, /Lila/i);
  assert.match(facts, /age=30/);
});

test("a persona or thoughts of the wrong shape never replace good ones", async () => {
  await settle("b", { persona: { traits: ["warm"] }, internal_thoughts: "I like them", narrative_summary: ["x"], facts: [] });
  const cm = s.getCoreMemory("b", "june").data;
  assert.equal(typeof cm.persona, "string");
  assert.deepEqual(cm.internal_thoughts, ["I like them"]);
  assert.equal(typeof cm.narrative_summary, "string");
});

test("a document already damaged that way can be read again", () => {
  s.ensureCoreMemory("d", "june", "June");
  const cm = s.getCoreMemory("d", "june");
  s.setCoreMemory("d", { ...cm.data, persona: { a: 1 }, internal_thoughts: "one", active_commitments: null });
  const got = s.getCoreMemory("d", "june").data;
  assert.deepEqual([got.persona, got.internal_thoughts, got.active_commitments], ["", [], []]);
  buildSystemPrompt({ character: { id: "june", name: "June" }, coreMemory: got });
});

test("names in any alphabet are different people, and an accent is not", async () => {
  await settle("c", {
    entities: [{ id: "анна", name: "Анна", type: "character" }, { id: "борис", name: "Борис", type: "character" }, { id: "山田", name: "山田", type: "character" }],
    facts: [{ subject: "анна", predicate: "works_as", object: "врач" }, { subject: "борис", predicate: "works_as", object: "повар" }],
  }, ["Анна врач. Борис повар. 山田.", "Да."]);
  const by = Object.fromEntries(s.queryAllLiveFacts("c").map((f) => [f.subjectId, f.objectLiteral]));
  assert.deepEqual(by, { анна: "врач", борис: "повар" });
  assert.equal(normalizeText("José, ok!"), "jose ok");
  assert.equal(contentWords("Привет, дорогая").size, 2);
});

test("a picture you sent is remembered as what it shows", async () => {
  const attachments = [{ id: "p", type: "photo", status: "ready", fromUser: true, prompt: "a grey cat on a sill" }];
  assert.match(memoryContent({ role: "user", content: "look", attachments }), /look\n.*grey cat/);
  assert.equal(memoryContent({ role: "assistant", content: "look", attachments }), "look");
  await settle("e", { facts: [{ subject: "player", predicate: "owns", object: "grey cat" }] }, ["look", "Aw."], { attachments });
  assert.match(said("e").join(), /grey cat/);
});

test("nobody is named after somebody else in the story", async () => {
  await settle("named", { entities: [{ id: "lila", name: "Lila", type: "character" }],
    facts: [{ subject: "june", predicate: "has_name", object: "Lila" }, { subject: "june", predicate: "has_name", object: "Heron" }] },
    ["Lila calls you Heron, does she?", "She does. Heron it is."]);
  assert.deepEqual(said("named").filter((f) => f.startsWith("has_name")), ["has_name=Heron"]);
});

test("a promise said with \"I'll\" outweighs the model calling it an order or a threat, unless it has a condition", async () => {
  const kept = async (id, kind, line = "I'll bring Jonas down the mountain by first light. Keep the lamps lit on the ridge.", ...said) => {
    const both = (said.length ? said : ["Bring Jonas down the mountain by first light", "Keep the lamps lit on the ridge"]).map((description) => ({ promisor: "player", description }));
    globalThis.fetch = async (u, i) => /embed|api\/v0/.test(String(u)) ? new Response(null, { status: 503 })
      : Response.json({ response: JSON.stringify(/Which is it\?/.test(JSON.parse(i.body).prompt) ? { kind } : { commitments: both }) });
    const messages = [{ id: id + "0", chatId: id, role: "user", content: line }, { id: id + "1", chatId: id, role: "assistant", characterId: "june", content: "Go." }];
    s.patchAppState({ upserts: { chats: [{ id, characterId: "june", messages }] } });
    await settleTurn({ chatId: id, characterId: "june", characterName: "June", personaName: "Ronan", providerType: "ollama", providerBaseUrl: "http://localhost:11434", modelId: "stub",
      messages: messages.map((m) => ({ role: m.role, content: memoryContent(m) })), source: { messageId: id + "1", exchanges: 1, lines: messages.map((m) => [m.id, m.characterId ?? null, "scene"]) } });
    return s.listAllCommitments(id).map((c) => c.description.split(" ")[0]);
  };
  assert.deepEqual(await kept("ill-order", "order"), ["Bring"]);
  assert.deepEqual(await kept("ill-threat", "threat"), ["Bring"]);
  assert.deepEqual(await kept("ill-if", "threat", "Lie to me again and I'll throw your books in the harbour.", "Throw your books in the harbour if you lie again"), []);
});
