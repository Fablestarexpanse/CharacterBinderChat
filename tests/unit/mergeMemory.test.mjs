// Merging, undoing, branching and moving memory without losing or doubling anything.
process.env.FABLE_DB_PATH = ":memory:";
import { test } from "node:test";
import assert from "node:assert/strict";
const { getStore } = await import("../../lib/db/index.ts");
const { findDuplicateClusters } = await import("../../lib/server/entityDedupe.ts");
const { POST } = await import("../../app/api/drawer/entities/merge/route.ts");
const s = getStore();
const people = (chat, ...ids) => ids.forEach((i) => s.ensureEntity(chat, i, "character", i));
const live = (chat, who) => s.queryFacts(chat, who).map((f) => `${f.predicate}=${f.objectLiteral}`).sort();
const put = (chat, subjectId, predicate, objectLiteral, x = {}) => s.assertFact(chat, { subjectId, predicate, objectLiteral, ...x });

test("you and the chat's characters are merged into, never away", async () => {
  s.patchAppState({ upserts: { chats: [{ id: "m", characterId: "char-june", messages: [] }] } });
  const e = (id, name) => ({ id, name });
  assert.deepEqual(findDuplicateClusters([e("char-june", "June"), e("june", "June"), e("a", "Al"), e("b", "al")], s.castIds("m")), [["june", "char-june"], ["a", "b"]]);
  assert.deepEqual(findDuplicateClusters([e("char-june", "June"), e("player", "June")], s.castIds("m")), []);
  people("m", "char-june", "june", "player");
  const post = (fromId, toId) => POST(new Request("http://x", { method: "POST", body: JSON.stringify({ chatId: "m", fromId, toId }) }));
  assert.equal((await post("char-june", "june")).status, 400);
  assert.equal((await post("player", "june")).status, 400);
  assert.equal((await post("june", "char-june")).status, 200);
});

test("a merge leaves one home and one of each thing said twice", () => {
  people("k", "a", "b", "player");
  put("k", "a", "lives_at", "the mill"); put("k", "a", "fears", "heights");
  put("k", "b", "lives_at", "the harbour"); put("k", "b", "fears", "heights"); put("k", "b", "fears", "dogs");
  s.mergeEntity("k", "a", "b");
  assert.deepEqual(live("k", "b"), ["fears=dogs", "fears=heights", "lives_at=the harbour"]);
});

test("a locked fact wins the merge", () => {
  people("l", "a", "b");
  const home = put("l", "a", "lives_at", "the mill").factId;
  s.db.prepare("UPDATE facts SET locked = 1 WHERE id = ?").run(home);
  put("l", "b", "lives_at", "the harbour");
  s.mergeEntity("l", "a", "b");
  assert.deepEqual(live("l", "b"), ["lives_at=the mill"]);
});

test("a fact folded into a new wording keeps its pin", () => {
  people("p", "a");
  const old = put("p", "a", "fears", "deep water").factId, now = put("p", "a", "fears", "deep dark water").factId;
  s.db.prepare("UPDATE facts SET pinned = 1, importance = 0.9 WHERE id = ?").run(old);
  s.carryOver("p", now, s.queryFacts("p", "a").find((f) => f.id === old));
  const f = s.queryFacts("p", "a").find((x) => x.id === now);
  assert.deepEqual([f.pinned, f.importance], [true, 0.9]);
});

const stat = (chat) => s.db.prepare("SELECT value, rupture_recovery AS wound FROM relationship_stats WHERE chat_id = ?").get(chat);
test("a wound goes with the turn that made it, even after the feeling moved", () => {
  people("w", "june", "player");
  const msgs = [0, 1].map((i) => ({ id: `w${i}`, role: i ? "assistant" : "user", characterId: i ? "june" : undefined, content: "x", timestamp: new Date().toISOString() }));
  s.patchAppState({ upserts: { chats: [{ id: "w", characterId: "june", messages: msgs }] } });
  s.setStat("w", "june", "player", "trust", 40);
  s.commitMemoryTurn("w", "w1", "r", ["w0", "w1"], () => s.deltaStat("w", "june", "player", "trust", -20));
  assert.ok(stat("w").wound > 0);
  s.db.prepare("UPDATE relationship_stats SET value = value + 5 WHERE chat_id = 'w'").run();
  s.undoLastTurn("w", "w1");
  assert.deepEqual({ ...stat("w") }, { value: 45, wound: 0 });
});

test("moving memory to another chat carries an open wound", () => {
  people("t", "june", "player");
  s.setStat("t", "june", "player", "trust", 40); s.deltaStat("t", "june", "player", "trust", -20);
  s.patchAppState({ upserts: { chats: [{ id: "t", characterId: "june", messages: [] }, { id: "t2", characterId: "june", messages: [] }] } });
  s.transferMemory("t", "t2");
  assert.equal(stat("t2").wound, stat("t").wound);
});

test("someone who missed a change keeps the old fact in a branch, and only once after an undo", () => {
  const all = { memberIds: ["june", "elias"], personaId: null }, at = new Date().toISOString();
  const msgs = [0, 1, 2, 3, 4, 5].map((i) => ({ id: `g${i}`, role: i % 2 ? "assistant" : "user", characterId: i % 2 ? "june" : undefined, timestamp: at, attendance: all,
    content: ["We meet at the harbour", "Yes harbour", "Marcus moved to the mill", "The mill then", "Later", "Fine"][i] }));
  const chat = { id: "g", characterId: "june", memberIds: ["june", "elias"], messages: msgs };
  s.patchAppState({ upserts: { characters: [{ id: "june", name: "June" }, { id: "elias", name: "Elias" }], chats: [chat] } });
  people("g", "june", "elias", "player", "marcus");
  const home = (o) => () => put("g", "marcus", "lives_at", o, { knownTo: ["june", "elias", "player"] });
  s.commitMemoryTurn("g", "g1", "r", ["g0", "g1"], home("harbour"));
  s.commitMemoryTurn("g", "g3", "r", ["g2", "g3"], home("mill"));
  s.commitMemoryTurn("g", "g5", "r", ["g4", "g5"], () => {});
  s.correctPresence("g", ["g2", "g3"].map((id) => ({ id, was: ["june", "elias"], now: ["june"] })));
  const believes = (c, who) => s.queryFacts(c, "marcus").filter((f) => !f.knownTo.length || f.knownTo.includes(who)).map((f) => f.objectLiteral);
  assert.deepEqual([believes("g", "june"), believes("g", "elias")], [["mill"], ["harbour"]]);

  const map = { g0: "h0", g1: "h1", g2: "h2", g3: "h3" };
  s.patchAppState({ upserts: { chats: [{ ...chat, id: "h", messages: msgs.slice(0, 4).map((m) => ({ ...m, id: map[m.id] })) }] } });
  s.branchMemory({ fromChatId: "g", toChatId: "h", keptMessageIds: Object.keys(map), messageIdMap: map, fallbackCutoff: Math.floor(Date.now() / 1000) });
  assert.deepEqual([believes("h", "june"), believes("h", "elias")], [["mill"], ["harbour"]]);

  s.patchAppState({ upserts: { chats: [{ ...chat, id: "i", messages: msgs.slice(0, 2).map((m) => ({ ...m, id: `i${m.id}` })) }] } });
  s.branchMemory({ fromChatId: "g", toChatId: "i", keptMessageIds: ["g0", "g1"], messageIdMap: { g0: "ig0", g1: "ig1" }, fallbackCutoff: Math.floor(Date.now() / 1000) });
  assert.deepEqual(believes("i", "elias"), ["harbour"], "from before the change there is nothing to correct");

  s.undoLastTurn("g", "g5"); s.undoLastTurn("g", "g3");
  assert.deepEqual([believes("g", "june"), believes("g", "elias")], [["harbour"], ["harbour"]]);
});
