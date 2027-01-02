// Story packages (lib/cards/story.ts, lib/import/story.ts): the demo is the first one
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const { buildDemo } = await import("../../lib/demo.ts");
const S = await import("../../lib/cards/story.ts");
const { buildArchive } = await import("../../lib/cards/archive.ts");
const { readZip } = await import("../../lib/cards/zip.ts");
const { planArchive, applyArchive, storyIn } = await import("../../lib/import/archive.ts");
const { startStory } = await import("../../lib/import/story.ts");
const { characterToCard, lorebookToCard, personaToCard, loreToCharacterBook } = await import("../../lib/cards/tavern.ts");
const { useFableStore } = await import("../../lib/store/index.ts");

const empty = { characters: [], personas: [], lorebooks: [], scenarios: [], chats: [], openers: [], presets: [], activePersonaId: null, activeChatId: null };
beforeEach(() => useFableStore.setState(empty));
const enc = (o) => new TextEncoder().encode(JSON.stringify(o));
const demo = buildDemo(new Date("2026-11-05T22:00:00Z"));
const library = { ...demo, activePersonaId: demo.personas[0].id };

/** What exportStory writes, without the browser's download */
function pack(parts) {
  const book = (c) => { const b = demo.lorebooks.find((x) => x.id === c.lorebookId); return b && loreToCharacterBook(b.name, b.description, b.entries); };
  return buildArchive([
    ...parts.characters.map((c) => ({ id: c.id, kind: "character", name: c.name, bytes: enc(characterToCard(c, book(c))), ext: "json" })),
    ...(parts.persona ? [{ id: parts.persona.id, kind: "persona", name: parts.persona.name, bytes: enc(personaToCard(parts.persona)), ext: "json" }] : []),
    ...parts.lorebooks.map((b) => ({ id: b.id, kind: "lorebook", name: b.name, bytes: enc(lorebookToCard(b)), ext: "json" })),
  ], [{ name: S.STORY_FILE, data: enc(parts.manifest) }]);
}
const bringIn = async (zip) => { const entries = await readZip(zip); const tally = await applyArchive(planArchive(entries), async () => null); return { tally, said: startStory(storyIn(entries)) }; };

test("a chat's story names its cast, persona, lorebooks, setting and first line, and none of what was said", () => {
  const [solo, group] = demo.chats;
  const a = S.storyFromChat(solo, library), b = S.storyFromChat(group, library);
  assert.deepEqual(a.manifest.cast, ["June Okafor"]);
  assert.equal(a.manifest.persona, demo.personas[0].name);
  assert.deepEqual(a.manifest.lorebooks, [demo.lorebooks[0].name]);
  assert.equal(a.manifest.opening.text, solo.messages[0].content);
  assert.ok(!JSON.stringify(a.manifest).includes(solo.messages[1].content), "your own lines stay out");
  assert.equal(b.manifest.cast.length, 2);
  assert.match(S.storyFromChat({ ...solo, characterId: "gone" }, library).error, /no longer in the Library/);
});

test("the demo story, packed, opens in an empty library ready to play, and a second import doubles nothing", async () => {
  const solo = demo.chats[0], zip = pack(S.storyFromChat(solo, library));
  const first = await bringIn(zip);
  assert.deepEqual([first.tally.characters, first.tally.personas, first.tally.skipped.length], [1, 1, 0]);
  assert.match(first.said, /is ready/);
  let st = useFableStore.getState();
  const chat = st.chats[0], june = st.characters[0];
  assert.equal(chat.name, solo.name);
  assert.equal(chat.characterId, june.id);
  assert.equal(chat.messages.length, 1);
  assert.equal(chat.messages[0].content, solo.messages[0].content);
  assert.equal(st.activeChatId, chat.id);
  assert.equal(st.personas.find((p) => p.id === st.activePersonaId).name, demo.personas[0].name);
  assert.deepEqual(chat.lorebookIds.map((id) => st.lorebooks.find((b) => b.id === id).name), [demo.lorebooks[0].name]);

  const again = await bringIn(zip);
  st = useFableStore.getState();
  assert.match(again.said, /already here/);
  assert.deepEqual([st.chats.length, st.characters.length, st.personas.length, st.lorebooks.length], [1, 1, 1, 1]);
  // Once you have played in it, a new import starts a fresh chat and leaves yours alone
  useFableStore.getState().addMessage(chat.id, { chatId: chat.id, role: "user", content: "Hello." });
  await bringIn(zip);
  assert.equal(useFableStore.getState().chats.length, 2);
});

test("a group story comes back as a group with its first line heard by everyone", async () => {
  const group = { ...demo.chats[1], chimeIn: true }, parts = S.storyFromChat(group, library);
  await bringIn(pack(parts));
  const st = useFableStore.getState(), chat = st.chats[0];
  assert.deepEqual(chat.memberIds.map((id) => st.characters.find((c) => c.id === id).name), parts.manifest.cast);
  assert.equal(chat.chimeIn, true);
  if (parts.manifest.opening) assert.deepEqual(chat.messages[0].attendance.memberIds, chat.memberIds);
});

test("story.json from outside: capped, unknown keys dropped, and never a story without a cast", () => {
  assert.equal(S.cleanStory({ format: "fablechat-story", cast: [] }), null);
  assert.equal(S.cleanStory({ format: "other", cast: ["A"] }), null);
  const m = S.cleanStory({ format: "fablechat-story", cast: ["A", "A", 7, "B"], script: "alert(1)", opening: { by: "Nobody", text: "x" }, secondReply: true, scenario: "s".repeat(50_000) });
  assert.deepEqual(m.cast, ["A", "B"]);
  assert.ok(!("script" in m) && !("opening" in m));
  assert.equal(m.scenario.length, 20_000);
  assert.equal(m.name, "A & B");
});

test("a story whose character is missing, or there twice, is not started", () => {
  const m = S.cleanStory({ format: "fablechat-story", name: "X", cast: ["June", "Elias"], lorebooks: ["World"] });
  const r = S.resolveStory(m, { characters: [{ id: "1", name: "june" }, { id: "2", name: "Elias" }, { id: "3", name: "elias" }], personas: [], lorebooks: [] });
  assert.deepEqual(r.missing, ["Elias", "World"]);
  assert.match(startStory(m), /was not started/);
  assert.equal(useFableStore.getState().chats.length, 0);
});
