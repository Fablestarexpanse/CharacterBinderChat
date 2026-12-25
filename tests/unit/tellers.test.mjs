// Who told whom: a character remembers how a fact reached them, each their own way.
process.env.FABLE_DB_PATH = ":memory:";

import { test } from "node:test";
import assert from "node:assert/strict";

const { extractMemory } = await import("../../lib/server/memoryExtractor.ts");
const { retrieveFactsForPrompt } = await import("../../lib/server/retrieval.ts");
const { getStore } = await import("../../lib/db/index.ts");

const NAMES = { june: "June", elias: "Elias", player: "Nora" };
const group = ["june", "elias"];
function chat(id, members = group) {
  getStore().patchAppState({ upserts: { chats: [{ id, name: id, memberIds: members, messages: [] }], characters: group.map((c) => ({ id: c, name: NAMES[c] })) } });
}
/** The model hears `lines` ([speaker id, words]) and answers with `facts` ([subject, predicate, object]). */
async function hear(chatId, who, lines, facts, extra = {}) {
  globalThis.fetch = async (url) => String(url).includes("embed") ? new Response("no", { status: 503 })
    : Response.json({ response: JSON.stringify({ facts: facts.map(([subject, predicate, object]) => ({ subject, predicate, object })) }) });
  const r = await extractMemory({ chatId, characterId: who[0] ?? "june", characterName: NAMES[who[0] ?? "june"], personaName: "Nora",
    providerType: "ollama", providerBaseUrl: "http://127.0.0.1:11434", modelId: "m",
    messages: lines.map(([s, content]) => ({ role: s === "player" ? "user" : "assistant", speaker: NAMES[s], content })),
    participants: who.length ? [...who, "player"].map((id) => ({ id, name: NAMES[id] })) : undefined, ...extra });
  assert.ok(r.ok, r.error);
}
const knows = (chatId, who) => retrieveFactsForPrompt(getStore(), chatId, who).join("\n");

test("a fact is remembered with the person whose line it came from", async () => {
  chat("told");
  await hear("told", group, [["player", "Any news from town?"], ["june", "The bakery closes in April, they say."]], [["bakery", "closes_in", "April"]]);
  assert.match(knows("told", "elias"), /April"? \(June told you\)/);
  assert.doesNotMatch(knows("told", "june"), /told you/, "you do not tell yourself");
});

test("what someone says about themselves needs no teller, and an echo is not one", async () => {
  chat("self");
  await hear("self", group, [["player", "I start at the Harbour Gazette on Monday. Marcus sold the lighthouse."], ["june", "Marcus sold the lighthouse?"]],
    [["player", "works_at", "Harbour Gazette"], ["marcus", "sold", "lighthouse"]]);
  assert.match(knows("self", "elias"), /Gazette"? \(June knows too\)/);
  assert.match(knows("self", "elias"), /lighthouse"? \(Nora told you\)/);
  assert.match(knows("self", "june"), /lighthouse"? \(Nora told you\)/);
});

test("passed on, each remembers who told them, and the first telling is kept", async () => {
  chat("chain");
  await hear("chain", ["june"], [["player", "Philippa hid the letter in the lighthouse."]], [["philippa", "hid_letter_in", "lighthouse"]]);
  await hear("chain", group, [["june", "Philippa hid that letter in the lighthouse, Elias."]], [["philippa", "hid_letter_in", "lighthouse"]]);
  assert.match(knows("chain", "june"), /\(Nora told you\)/);
  assert.match(knows("chain", "elias"), /\(June told you\)/);
});

test("nobody is named when no line contains it, or in a direct chat", async () => {
  chat("vague");
  await hear("vague", group, [["player", "Is there any tea left?"]], [["marcus", "owns", "trawler"]]);
  assert.doesNotMatch(knows("vague", "elias"), /told you/);
  chat("direct", []);
  await hear("direct", [], [["player", "The bakery closes in April."]], [["bakery", "closes_in", "April"]]);
  assert.match(knows("direct", "june"), /April"?$/);
});

test("someone who missed a correction keeps who told them the old version", async () => {
  chat("corrected");
  await hear("corrected", group, [["player", "Marcus lives at Oak Row."]], [["marcus", "lives_at", "Oak Row"]]);
  await hear("corrected", ["june"], [["june", "Marcus lives at Elm Street now."]], [["marcus", "lives_at", "Elm Street"]]);
  assert.match(knows("corrected", "elias"), /Oak Row"?.*\(Nora told you\)/);
});

test("who told whom survives an old database, a branch, a transfer and an undone turn", async () => {
  const { FableStore } = await import("../../lib/db/store.ts");
  const { memoryImage, turnChanges, undoChanges } = await import("../../lib/db/turnUndo.ts");
  const { default: Database } = await import("better-sqlite3");
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tellers-")), file = path.join(dir, "old.db");
  try {
    // A database from before the column: opened, it gains it and keeps its rows
    let s = new FableStore(file);
    s.ensureEntity("old", "marcus", "character", "Marcus");
    s.assertFact("old", { subjectId: "marcus", predicate: "owns", objectLiteral: "a trawler", knownTo: ["june", "player"] });
    s.db.close();
    const raw = new Database(file); raw.exec("ALTER TABLE facts DROP COLUMN told_by"); raw.close();
    s = new FableStore(file);
    const live = (chat) => s.queryAllLiveFacts(chat).map((f) => f.toldBy);
    assert.deepEqual(live("old"), [{}]);

    const before = memoryImage(s.db, "old");
    s.assertFact("old", { subjectId: "marcus", predicate: "owns", objectLiteral: "a trawler", knownTo: ["june", "elias", "player"], source: "june" });
    assert.deepEqual(live("old"), [{ elias: "june" }]);
    s.branchMemory({ fromChatId: "old", toChatId: "branch", keptMessageIds: [], fallbackCutoff: null, messageIdMap: {} });
    assert.deepEqual(live("branch"), [{ elias: "june" }]);
    s.transferMemory("old", "elsewhere");
    assert.deepEqual(live("elsewhere"), [{ elias: "june" }]);
    undoChanges(s.db, "old", turnChanges(before, memoryImage(s.db, "old")));
    assert.deepEqual(live("old"), [{}]);
    s.db.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
