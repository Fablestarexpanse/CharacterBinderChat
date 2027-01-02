import { test } from "node:test";
import assert from "node:assert/strict";
import { justPickedUp } from "../../lib/chat/channel.ts";
import { noBorder } from "../../lib/cards/cardArt.ts";

const ev = (kind) => ({ role: "user", content: "", channel: "call", callEvent: { kind } });
const said = (role, content, channel) => ({ role, content, channel });

test("a call nobody has spoken on yet is just picked up", () => {
  assert.equal(justPickedUp({ messages: [said("assistant", "Sleep."), ev("started")] }), true);
  assert.equal(justPickedUp({ messages: [said("assistant", "Sleep.")] }), false, "no call at all");
  assert.equal(justPickedUp({ messages: [ev("started"), said("assistant", "Mm?", "call")] }), false, "they have answered");
  assert.equal(justPickedUp({ messages: [ev("started"), said("assistant", "Mm?", "call"), ev("ended"), ev("started")] }), true, "a second call starts fresh");
  assert.equal(justPickedUp({ messages: [ev("started"), { ...said("assistant", "", "call"), error: "failed" }] }), true, "a failed line is not an answer");
});

test("no border is asked for in what to avoid, and only then", () => {
  assert.match(noBorder({ frame: "none" }), /border, frame/);
  assert.equal(noBorder({ frame: "ornate" }), "");
});

test("a line on a call that is still on is spoken without read aloud", async () => {
  const { speaksUnasked } = await import("../../lib/chat/speech.ts");
  const chat = { id: "c1" }, on = { chatId: "c1", phase: "connected" };
  assert.equal(speaksUnasked(chat, { channel: "call" }, on), true);
  assert.equal(speaksUnasked(chat, { channel: "call" }, null), false, "the call is over");
  assert.equal(speaksUnasked(chat, { channel: "call" }, { chatId: "c2", phase: "connected" }), false, "another chat's call");
  assert.equal(speaksUnasked(chat, { channel: "text" }, on), false, "a text during a call");
  assert.equal(speaksUnasked(chat, {}, on), false);
  assert.equal(speaksUnasked({ id: "c1", readAloud: true }, {}, null), true);
});

test("a scene is played from one reply to your next line, past a narrator's passage", async () => {
  const { sceneFrom } = await import("../../lib/chat/speech.ts");
  const a = (id, content = '"Hello."', extra = {}) => ({ id, role: "assistant", content, ...extra });
  const u = (id, extra = {}) => ({ id, role: "user", content: "hi", ...extra });
  const msgs = [u("u1"), a("a1"), a("a2", "*nods*"), u("n", { narrator: true, content: "[Narrator: rain]" }), a("a3"), a("e", "oops", { error: true }), a("a4", "[photo: x]"), u("u2"), a("a5")];
  assert.deepEqual(sceneFrom(msgs, "a1"), ["a1", "a3"], "a reply that is only an action, a failed one and a photo are passed over");
  assert.deepEqual(sceneFrom(msgs, "a3"), ["a3"]);
  assert.deepEqual(sceneFrom(msgs, "gone"), []);
});
