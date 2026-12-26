// Memory that was already saved must follow the story when the story changes:
// a discarded or edited newest turn is taken back exactly, hand edits survive,
// and a branch knows only what had happened by its branch point.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fable-invalidate-"));
process.env.FABLE_DB_PATH = join(dir, "test.db");
const { getStore, closeStore } = await import("../../lib/db/index.ts");
const { swapInDatabase } = await import("../../lib/db/backup.ts");
const { settleTurn, discardTurn } = await import("../../lib/server/settlement.ts");
after(() => { closeStore(); rmSync(dir, { recursive: true, force: true }); });

const TABLES = {
  facts: "subject_id, predicate, object_literal, t_valid_end, superseded_by, pinned, locked, importance",
  relationship_stats: "observer_id, target_id, stat_name, value, rupture_recovery",
  commitments: "description, status, resolved_at",
  memory_cards: "title, content, importance",
  entities: "id, name, description",
};
/** Everything a chat remembers, without row ids and timestamps that may move. */
function memory(chatId, store = getStore()) {
  const out = {};
  for (const [t, cols] of Object.entries(TABLES)) {
    out[t] = store.db.prepare(`SELECT ${cols} FROM ${t} WHERE chat_id = ? ORDER BY rowid`).all(chatId);
  }
  out.core = store.db.prepare("SELECT character_id, data FROM core_memory WHERE chat_id = ? ORDER BY character_id").all(chatId)
    .map(r => ({ ...JSON.parse(r.data), version: 0, updatedAt: "" }));
  return out;
}

const REPLIES = {
  Oak: { facts: [["lives_in", "Oak"]], delta: 4, promise: "Bring the brass lantern", summary: "In Oak" },
  Elm: { facts: [["lives_in", "Elm"], ["fears", "deep water"]], delta: -10, promise: "Return the silver compass",
    resolved: "brass lantern", bond: "the kettle joke", summary: "In Elm" },
  Ash: { facts: [["lives_in", "Ash"]], delta: 6, promise: "Paint the garden fence", summary: "In Ash" },
};

function story(t, id, replies = ["Oak", "Elm"]) {
  const messages = replies.flatMap((r, i) => [
    { id: `${id}-u${i}`, chatId: id, role: "user", content: `Line ${i}`, timestamp: "2026-01-01T00:00:00.000Z" },
    { id: `${id}-r${i}`, chatId: id, role: "assistant", characterId: "june", content: r, timestamp: "2026-01-01T00:00:00.000Z" },
  ]);
  const save = () => getStore().patchAppState({ upserts: { chats: [{ id, characterId: "june", messages }] } });
  save();
  const task = (last = messages.length - 1) => {
    const lines = messages.slice(0, last + 1);
    const w = lines.slice(-16);
    return {
      chatId: id, characterId: "june", characterName: "June",
      providerType: "ollama", providerBaseUrl: "http://localhost:11434", modelId: "stub",
      messages: w.map(({ role, content }) => ({ role, content })),
      source: { messageId: messages[last].id, exchanges: lines.filter(m => m.role === "assistant").length,
        lines: w.map(m => [m.id, m.characterId ?? null, "scene"]) },
    };
  };
  const stub = { down: false, prompts: [] };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.includes("embed")) return new Response(null, { status: 503 });
    if (stub.down) throw new Error("offline");
    stub.prompts.push(JSON.parse(init.body).prompt);
    const say = REPLIES[stub.reply];
    return Response.json({ response: JSON.stringify({
      narrative_summary: say.summary, state: "kept",
      entities: [{ id: stub.reply.toLowerCase() + "-town", name: stub.reply + " Town", type: "place" }],
      facts: say.facts.map(([predicate, object]) => ({ subject: "june", predicate, object })),
      stat_changes: [{ observer: "june", target: "player", stat: "trust", delta: say.delta }],
      commitments: [{ promisor: "june", description: say.promise }],
      resolved_commitments: say.resolved ? [{ match: say.resolved, status: "fulfilled", quote: stub.reply }] : [],
      shared_language: say.bond ? [{ kind: "joke", text: say.bond }] : [],
    }) });
  });
  const settle = async (last = messages.length - 1) => { stub.reply = messages[last].content; await settleTurn(task(last)); };
  return { messages, save, task, stub, settle };
}

test("discarding the newest settled reply restores exactly what was remembered before it", async t => {
  const s = story(t, "discard");
  await s.settle(1);
  const before = memory("discard");
  await s.settle(3);
  assert.notDeepEqual(memory("discard"), before);
  assert.equal(discardTurn("discard", "discard-r1"), true);
  assert.deepEqual(memory("discard"), before);
  assert.equal(getStore().db.prepare("SELECT 1 FROM memory_snapshots WHERE message_id='discard-r1'").get(), undefined);
  assert.equal(discardTurn("discard", "discard-r1"), false, "a second press has nothing left to undo");
  assert.deepEqual(memory("discard"), before);
});

test("discarding the very first turn leaves no facts, stats or promises", async t => {
  const s = story(t, "first", ["Oak"]);
  await s.settle();
  discardTurn("first", "first-r0");
  const m = memory("first");
  for (const k of ["facts", "relationship_stats", "commitments", "memory_cards", "entities"]) assert.deepEqual(m[k], [], k);
  assert.equal(m.core[0].narrative_summary, "The story is just beginning.");
});

test("an older turn is never discarded out from under a newer one", async t => {
  const s = story(t, "older");
  await s.settle(1); await s.settle(3);
  const now = memory("older");
  assert.equal(discardTurn("older", "older-r0"), false);
  assert.deepEqual(memory("older"), now);
});

test("a discarded reply still being read cannot save afterwards", async t => {
  const s = story(t, "racing", ["Oak"]);
  const job = s.settle();
  discardTurn("racing", "racing-r0");
  await assert.rejects(job, /stale/i);
  assert.deepEqual(memory("racing").relationship_stats, []);
});

for (const kind of ["reply", "user line"]) {
  test(`editing the newest ${kind} and settling again matches a story that was always written that way`, async t => {
    const s = story(t, "edit-" + kind);
    await s.settle(1); await s.settle(3);
    if (kind === "reply") s.messages[3].content = "Ash"; else s.messages[2].content = "Reworded";
    s.save();
    await s.settle(3);
    const got = memory("edit-" + kind);
    const want = story(t, "edit-want-" + kind, ["Oak", kind === "reply" ? "Ash" : "Elm"]);
    await want.settle(1); await want.settle(3);
    const drop = m => ({ ...m, facts: m.facts.map(({ superseded_by, t_valid_end, ...f }) => ({ ...f, live: t_valid_end === null, superseded: superseded_by !== null })),
      commitments: m.commitments.map(({ resolved_at, ...c }) => ({ ...c, resolved: resolved_at !== null })) });
    assert.deepEqual(drop(got), drop(memory("edit-want-" + kind)));
  });
}

test("a reply edited after the next one arrives is re-read as new evidence with it", async t => {
  const s = story(t, "late-edit");
  await s.settle(1);
  s.messages[1].content = "Ash"; s.save();
  s.stub.prompts.length = 0;
  await s.settle(3);
  assert.equal(getStore().getStat("late-edit", "june", "player", "trust").value, -15, "only the new turn counts");
  assert.ok(s.stub.prompts.every(p => !/New evidence begins here/.test(p)), "nothing is marked as already read");
});

test("an unreachable model leaves the turn unread, and the next one picks it up", async t => {
  const s = story(t, "offline");
  await s.settle(1);
  const before = memory("offline");
  await s.settle(3);
  s.messages[3].content = "Ash"; s.save();
  s.stub.down = true;
  await assert.rejects(s.settle(3), /could not be reached/);
  assert.deepEqual(memory("offline"), before, "the old reading is gone, not kept as if true");
  s.stub.down = false;
  await s.settle(3);
  assert.equal(getStore().getCoreMemory("offline", "june").data.narrative_summary, "In Ash");
});

test("what you changed by hand after a turn survives taking that turn back", async t => {
  const s = story(t, "hand");
  await s.settle(1); await s.settle(3);
  const store = getStore();
  const fact = store.queryFacts("hand", "june").find(f => f.predicate === "fears");
  store.updateFact("hand", fact.id, { pinned: true });
  store.patchCoreMemory("hand", "june", { persona: "Mine" });
  store.setStat("hand", "june", "player", "trust", store.getStat("hand", "june", "player", "trust").value + 20);
  discardTurn("hand", "hand-r1");
  const core = store.getCoreMemory("hand", "june").data;
  assert.equal(core.persona, "Mine");
  assert.equal(core.narrative_summary, "In Oak");
  assert.equal(store.getStat("hand", "june", "player", "trust").value, 24, "4 from the kept turn, 20 by hand");
  assert.deepEqual(store.queryFacts("hand", "june").map(f => f.objectLiteral ?? f.objectId).sort(), ["Oak", "deep water"]);
});

// ── Branches ────────────────────────────────────────────────────────────────

function branch(s, from, to, keep, store = getStore()) {
  const kept = s.messages.slice(0, keep);
  const messageIdMap = Object.fromEntries(kept.map((m, i) => [m.id, `${to}-${i}`]));
  const messages = kept.map((m, i) => ({ ...m, id: `${to}-${i}`, chatId: to }));
  store.patchAppState({ upserts: { chats: [{ id: to, characterId: "june", messages }] } });
  const next = s.messages[keep];
  // Every turn here settles within the same second or so: the worst case for a cutoff in seconds
  const r = store.branchMemory({ fromChatId: from, toChatId: to, keptMessageIds: kept.map(m => m.id), messageIdMap,
    fallbackCutoff: next ? Math.floor(Date.now() / 1000) + 5 : null });
  return { ...r, messages };
}
const said = (chatId) => getStore().queryAllLiveFacts(chatId).map(f => f.objectLiteral ?? f.objectId).sort();

test("a rewind excludes a later turn that settled in the same second", async t => {
  const s = story(t, "second");
  await s.settle(1);
  const then = memory("second");
  await s.settle(3);
  const r = branch(s, "second", "second-b", 2);
  assert.equal(r.approximate, false);
  assert.deepEqual(memory("second-b"), then);
});

test("branching from the latest message keeps what you changed by hand since", async t => {
  const s = story(t, "present", ["Oak"]);
  await s.settle();
  getStore().assertFact("present", { subjectId: "june", predicate: "likes", objectLiteral: "tea" });
  getStore().patchCoreMemory("present", "june", { narrative_summary: "By hand" });
  branch(s, "present", "present-b", 2);
  assert.deepEqual(said("present-b"), ["Oak", "tea"]);
  assert.equal(getStore().getCoreMemory("present-b", "june").data.narrative_summary, "By hand");
});

test("branching from before anything was remembered starts fresh instead of copying the future", async t => {
  const s = story(t, "greeting");
  await s.settle(1); await s.settle(3);
  getStore().db.prepare("UPDATE facts SET t_ingested = t_ingested + 100 WHERE chat_id='greeting'").run();
  for (const table of ["entities", "commitments", "memory_cards"]) getStore().db.prepare(`UPDATE ${table} SET created_at = created_at + 100 WHERE chat_id='greeting'`).run();
  getStore().db.prepare("UPDATE relationship_stats SET last_updated = last_updated + 100 WHERE chat_id='greeting'").run();
  getStore().db.prepare("UPDATE core_memory SET updated_at = updated_at + 100 WHERE chat_id='greeting'").run();
  const r = branch(s, "greeting", "greeting-b", 1);
  assert.equal(r.approximate, false);
  assert.deepEqual(memory("greeting-b"), { facts: [], relationship_stats: [], commitments: [], memory_cards: [], entities: [], core: [] });
});

test("a branch can take back the turn it inherited, and does not read it twice", async t => {
  const s = story(t, "inherit");
  await s.settle(1);
  const before = memory("inherit");
  await s.settle(3);
  branch(s, "inherit", "inherit-b", 4);
  const source = memory("inherit");
  assert.equal(discardTurn("inherit-b", "inherit-b-3"), true);
  assert.deepEqual(said("inherit-b"), ["Oak"]);
  assert.equal(getStore().getStat("inherit-b", "june", "player", "trust").value, before.relationship_stats[0].value);
  assert.equal(getStore().listAllCommitments("inherit-b", "active").length, 1);
  assert.deepEqual(memory("inherit"), source, "the source chat is untouched");
  // and a branch of the branch, back at the first turn, is still exact
  const s2 = { messages: s.messages.map((m, i) => ({ ...m, id: `inherit-b-${i}` })) };
  assert.equal(branch(s2, "inherit-b", "inherit-c", 2).approximate, false);
  assert.deepEqual(said("inherit-c"), ["Oak"]);
});

// ── Backup, restore, upgrade ────────────────────────────────────────────────

test("a turn can still be taken back after a backup is restored", async t => {
  const s = story(t, "backup");
  await s.settle(1);
  const before = memory("backup");
  await s.settle(3);
  const live = memory("backup");
  const file = join(dir, "copy.db");
  await getStore().backupTo(file);
  discardTurn("backup", "backup-r1");
  closeStore();
  assert.ok(swapInDatabase({ livePath: process.env.FABLE_DB_PATH, stagedPath: file, closeLive() {} }).summary);
  assert.deepEqual(memory("backup"), live, "the restore brings the turn back");
  await s.settle(3);
  assert.deepEqual(memory("backup"), live, "and it counts as already read");
  assert.equal(discardTurn("backup", "backup-r1"), true);
  assert.deepEqual(memory("backup"), before);
});

test("receipts from before the undo journal refuse a second reading rather than stack one", async t => {
  const s = story(t, "old-receipt", ["Oak"]);
  await s.settle();
  const store = getStore();
  store.db.exec("ALTER TABLE memory_receipts DROP COLUMN undo; ALTER TABLE memory_receipts DROP COLUMN lines");
  closeStore();
  s.messages[1].content = "Ash"; s.save();
  await assert.rejects(s.settle(), /stale|already settled/i);
  assert.equal(discardTurn("old-receipt", "old-receipt-r0"), false);
  assert.equal(getStore().getStat("old-receipt", "june", "player", "trust").value, 4);
});
