// Group chats: whoever you name answers, by first name or full name; otherwise turns rotate.

import { test } from "node:test";
import assert from "node:assert/strict";

const { nextSpeakerId, secondSpeakerId } = await import("../../lib/chat/generation.ts");

const characters = [
  { id: "elias", name: "Elias Brandt", description: "", tags: [], createdAt: "", updatedAt: "" },
  { id: "june", name: "June Okafor", description: "", tags: [], createdAt: "", updatedAt: "" },
];
const chat = (lastUser, lastSpeaker = "elias") => ({
  id: "g", name: "g", memberIds: ["elias", "june"], absentIds: [], createdAt: "", updatedAt: "",
  messages: [
    { id: "1", chatId: "g", role: "assistant", characterId: lastSpeaker, content: "…", timestamp: "" },
    { id: "2", chatId: "g", role: "user", content: lastUser, timestamp: "" },
  ],
});

test("a first name alone picks who answers, and the earliest name wins", () => {
  assert.equal(nextSpeakerId(chat("Elias, who's Anna? June said she'd approve."), characters), "elias");
  assert.equal(nextSpeakerId(chat("June, is the station okay?", "june"), characters), "june");
  assert.equal(nextSpeakerId(chat("Thanks, Elias Brandt."), characters), "elias");
});

test("a name inside another word does not count, and no name means taking turns", () => {
  assert.equal(nextSpeakerId(chat("Must be a Junebug kind of night."), characters), "june", "Junebug is not June: Elias spoke last, so June's turn");
  assert.equal(nextSpeakerId(chat("Junebug again", "june"), characters), "elias");
});

const scene = (...lines) => ({
  id: "g", name: "g", memberIds: ["elias", "june"], absentIds: [], createdAt: "", updatedAt: "",
  messages: lines.map(([who, content, extra], i) => ({
    id: String(i), chatId: "g", content, timestamp: "", ...extra,
    ...(who === "you" ? { role: "user" } : { role: "assistant", characterId: who }),
  })),
});

test("the person spoken to answers, not the first name in the line", () => {
  assert.equal(nextSpeakerId(chat("Elias is back. June, tell him what happened to the lighthouse.", "june"), characters), "june");
  assert.equal(nextSpeakerId(chat("Do you trust Elias?", "june"), characters), "june");
});

test("a short line about what was just said stays with whoever said it", () => {
  const talk = [["june", "I drove him home."], ["elias", "*pours the tea*"], ["you", "And what did he say?"]];
  assert.equal(nextSpeakerId(scene(...talk), characters), "june");
  // Answered already: the next one in turn, not June for ever
  assert.equal(nextSpeakerId(scene(...talk, ["june", "Nothing."]), characters), "elias");
  assert.equal(nextSpeakerId({ ...scene(...talk), absentIds: ["june"] }, characters), "elias", "June has left");
});

test("a private text does not hold the floor in the room", () => {
  const text = { channel: "text", attendance: { memberIds: ["june"], personaId: null } };
  assert.equal(nextSpeakerId(scene(["elias", "The bread is in."], ["june", "Don't tell him.", text], ["you", "Is it still warm?"]), characters), "elias");
});

test("a second reply is off unless switched on, and only for lines said to more than one", () => {
  const after = (line, extra) => scene(["june", "Hm."], ["you", line, extra], ["elias", "I did."]);
  const on = (c) => secondSpeakerId({ ...c, chimeIn: true }, characters);
  assert.equal(secondSpeakerId(after("Did either of you go in?"), characters), undefined);
  assert.equal(on(after("Did either of you go in?")), "june");
  assert.equal(on(after("Elias, June, did you go in?")), "june");
  assert.equal(on(after("Elias, did you go in?")), undefined);
  assert.equal(on(after("Elias, did June go in with everyone?")), undefined);
  assert.equal(on(after("So what now?")), undefined);
  assert.equal(on(after("Did either of you go in?", { channel: "text" })), undefined);
  assert.equal(on({ ...after("Did either of you go in?"), absentIds: ["june"] }), undefined);
  assert.equal(on(scene(["you", "Did either of you go in?"], ["elias", "I did."], ["june", "So did I."])), undefined, "never a third");
});
