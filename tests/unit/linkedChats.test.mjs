// Memory across chats by link (lib/chat/linkedChats.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkable, linkedFor, withoutLinksTo, elsewhereBlock, inChat } from "../../lib/chat/linkedChats.ts";
import { buildPromptParts } from "../../lib/chat/promptBuilder.ts";

const solo = { id: "a", name: "June alone", characterId: "june" };
const group = { id: "g", name: "The pier", characterId: "june", memberIds: ["june", "elias"] };
const other = { id: "x", name: "Elias alone", characterId: "elias" };
const third = { id: "t", name: "Somebody else", characterId: "mara" };
const all = [solo, group, other, third];

test("only chats that share somebody can be linked, never a chat to itself", () => {
  assert.deepEqual(linkable(solo, all).map((c) => c.id), ["g"]);
  assert.deepEqual(linkable(group, all).map((c) => c.id), ["a", "x"]);
  assert.equal(inChat(group, "elias"), true);
  assert.equal(inChat(solo, "elias"), false);
});

test("a character reads only the linked chats they are in, at most three, and none that are gone", () => {
  const here = { ...group, linkedChatIds: ["a", "x", "gone", "g"] };
  assert.deepEqual(linkedFor(here, all, "june").map((c) => c.id), ["a"]);
  assert.deepEqual(linkedFor(here, all, "elias").map((c) => c.id), ["x"]);
  assert.deepEqual(linkedFor(here, all, undefined), []);
  const many = ["1", "2", "3", "4"].map((id) => ({ ...solo, id }));
  assert.equal(linkedFor({ ...solo, id: "z", linkedChatIds: ["1", "2", "3", "4"] }, many, "june").length, 3);
});

test("deleting a chat takes it out of the lists that name it", () => {
  const chats = [{ ...solo, linkedChatIds: ["g"] }, { ...other, linkedChatIds: ["g", "a"] }, third];
  const left = withoutLinksTo(chats, "g");
  assert.equal(left[0].linkedChatIds, undefined);
  assert.deepEqual(left[1].linkedChatIds, ["a"]);
  assert.equal(left[2], third);
  assert.equal(withoutLinksTo(chats, "nobody"), chats);
});

test("the block names the conversation and says it is not this scene; nothing when empty", () => {
  assert.equal(elsewhereBlock([{ name: "The pier", facts: [], scenes: [] }]), "");
  const b = elsewhereBlock([{ name: 'The "pier"', facts: ["Nora is afraid of deep water"], scenes: ["The storm — they sheltered in the boathouse"] }]);
  assert.match(b, /^\[From Your Other Conversations\]/);
  assert.match(b, /not in this scene/);
  assert.match(b, /From "The 'pier'":\n  - The storm — they sheltered in the boathouse\n  - Nora is afraid of deep water$/);
});

test("it reaches the prompt's per-turn half, never the card", () => {
  const character = { id: "june", name: "June", description: "A night DJ." };
  const { card, now } = buildPromptParts({ character, elsewhere: [{ name: "The pier", facts: ["Nora is afraid of deep water"], scenes: [] }] });
  assert.ok(now.includes("Nora is afraid of deep water") && !card.includes("deep water"));
  assert.ok(!buildPromptParts({ character }).now.includes("Other Conversations"));
});
