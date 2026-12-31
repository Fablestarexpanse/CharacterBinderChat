// What a character is told is read at the moment they speak. It used to come from a
// copy made after their own last reply, so a promise made to someone else in the room,
// or feelings that had faded since, reached them late.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fable-live-"));
process.env.FABLE_DB_PATH = join(dir, "test.db");
globalThis.fetch = async () => new Response("{}", { status: 503 });
const { getStore, closeStore } = await import("../../lib/db/index.ts");
after(() => { closeStore(); rmSync(dir, { recursive: true, force: true }); });
const { GET } = await import("../../app/api/chat/core-memory/route.ts");

const read = async (chatId, id, name) =>
  (await GET(new Request(`http://localhost/x?chatId=${chatId}&characterId=${id}&name=${name}`))).json();

function room(id) {
  const s = getStore();
  for (const [who, name] of [["player", "Nora"], ["june", "June"], ["elias", "Elias"]]) s.ensureEntity(id, who, "character", name);
  for (const [who, name] of [["june", "June"], ["elias", "Elias"]]) s.ensureCoreMemory(id, who, name);
  return s;
}

test("everyone who heard a promise is told of it, not only who spoke last", async () => {
  const s = room("heard");
  s.insertCommitment("heard", "player", "bring the lantern", "june", ["june", "elias", "player"]);
  s.insertCommitment("heard", "player", "keep the letter secret", "june", ["june", "player"]);
  const told = (await read("heard", "elias", "Elias")).coreMemory.active_commitments;
  assert.deepEqual(told, ["Nora promised: bring the lantern"], "and never one they were not there for");
});

test("feelings that faded while you were away are read as they are now", async () => {
  const s = room("faded");
  s.setStat("faded", "june", "player", "trust", 80);
  const before = (await read("faded", "june", "June"));
  assert.equal(before.coreMemory.relationship_with_user.trust, 90);
  s.setStat("faded", "june", "player", "trust", 40);
  const now = await read("faded", "june", "June");
  assert.equal(now.coreMemory.relationship_with_user.trust, 70);
  assert.equal(now.version, before.version, "reading must not make a turn being remembered stale");
});

test("a run of strong scenes does not push out what they came to understand", async () => {
  const s = room("insight");
  const card = (title, tag, importance) => s.insertMemoryCard("insight", { title, content: title, tags: [tag], entityIds: [], importance });
  for (let i = 0; i < 6; i++) card(`Scene ${i}`, "episode", 0.9);
  card("Nora jokes when she is afraid", "reflection", 0.6);
  const got = await read("insight", "june", "June");
  assert.equal(got.episodes.length, 3);
  assert.deepEqual(got.insights, ["Nora jokes when she is afraid"]);
});

test("feelings toward others are told to the one who has them, strongest first", async () => {
  const s = room("others");
  s.ensureEntity("others", "marcus", "character", "Marcus");
  s.setStat("others", "june", "elias", "trust", -60);
  s.setStat("others", "june", "elias", "affection", 25);
  s.setStat("others", "june", "marcus", "affection", 4); // too slight to act on
  s.setStat("others", "june", "player", "trust", 70);    // has its own line
  s.setStat("others", "elias", "june", "affection", 90); // his, not hers
  assert.deepEqual((await read("others", "june", "June")).feelings, ["Elias: trust low, affection above avg"]);
});

test("an old promise comes up when it is named, however many were made since", async () => {
  const { formatCoreMemoryBlock } = await import("../../lib/chat/promptBuilder.ts");
  const { syncToCore } = await import("../../lib/server/coreMemory.ts");
  const s = room("old");
  s.insertCommitment("old", "june", "repair the lighthouse lantern", "player", ["june", "player"]);
  s.insertCommitment("old", "elias", "paint the ferry cabin", "june", ["elias"]);
  for (let i = 0; i < 40; i++) s.insertCommitment("old", i % 2 ? "june" : "player", `deliver parcel number ${i}`, "player", []);
  const june = (await read("old", "june", "June")).coreMemory;
  const shown = (text) => formatCoreMemoryBlock(june, text).split("\n").filter((l) => l.includes("promised: "));
  assert.match(shown("Did you ever repair that lantern?")[0], /repair the lighthouse lantern/);
  assert.equal(shown("Did you ever repair that lantern?").length, 7);
  assert.doesNotMatch(shown("Who will paint the ferry cabin?").join(), /ferry cabin/, "June never heard that one");
  syncToCore("old", "june");
  assert.equal(s.getCoreMemory("old", "june").data.active_commitments.length, 20, "the stored copy stays short");
});
