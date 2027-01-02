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
