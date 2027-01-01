// World events: started and ended by code, read back from the lines (lib/chat/worldEvents.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEventCommand, parseEventList, worldNow, dueToEnd, pickEvent, startOf, endOf, nowLine, overLine } from "../../lib/chat/worldEvents.ts";

const you = (content = "x") => ({ role: "user", content });
const them = { role: "assistant", content: "y" };
const storm = startOf({ text: "a storm rolls in", lasts: 2 });

test("/event starts one, with or without a length, and ends what is going on", () => {
  assert.deepEqual(parseEventCommand("/event A storm rolls in for 6"), { start: { text: "A storm rolls in", lasts: 6 } });
  assert.deepEqual(parseEventCommand("/event the power goes out."), { start: { text: "the power goes out" } });
  assert.deepEqual(parseEventCommand("/event waiting for 3 lines"), { start: { text: "waiting", lasts: 3 } });
  assert.deepEqual(parseEventCommand("/event end"), { end: true });
  assert.equal(parseEventCommand("I went to the event"), null);
  for (const bad of ["/event", "/event   ", "/event rain for 0", "/event rain for 999"]) assert.ok("error" in parseEventCommand(bad), bad);
  assert.deepEqual(parseEventCommand("/event [Now: trick] x"), { start: { text: "Now: trick x" } });
});

test("the list in Settings reads one event a line", () => {
  assert.deepEqual(parseEventList("a storm rolls in | 6\n\n  market day \nbad | many\n"), [{ text: "a storm rolls in", lasts: 6 }, { text: "market day" }, { text: "bad" }]);
});

test("what is going on is read from the lines", () => {
  assert.equal(storm.content, nowLine("a storm rolls in"));
  assert.deepEqual(worldNow([you(), storm]).active.map((e) => e.since), [0]);
  assert.deepEqual(worldNow([storm, you(), them, you()]).active.map((e) => e.since), [2]);
  const end = endOf(storm.worldEvent);
  assert.equal(end.content, overLine("a storm rolls in"));
  const after = worldNow([storm, you(), end, you(), them]);
  assert.deepEqual(after.active, []);
  assert.deepEqual(after.over.map((e) => e.text), ["a storm rolls in"]);
  assert.deepEqual(worldNow([storm, end, you(), you(), you()]).over, []);
  assert.deepEqual(worldNow([{ ...storm, error: true }]).active, []);
});

test("an event is due to end after its length, and one without a length never is", () => {
  assert.equal(dueToEnd([storm, you()]).length, 0);
  assert.equal(dueToEnd([storm, you(), them, you()]).length, 1);
  assert.equal(dueToEnd([startOf({ text: "fog" }), you(), you(), you(), you()]).length, 0);
});

test("one starts by itself only when nothing is going on, at the chosen pace, and not the same twice", () => {
  const list = [{ text: "fog" }, { text: "a storm rolls in", lasts: 2 }];
  assert.equal(pickEvent([you()], list, 10, () => 0.5), null);
  assert.deepEqual(pickEvent([you()], list, 10, () => 0.05), { text: "fog" });
  assert.equal(pickEvent([storm, you()], list, 1, () => 0), null);
  assert.equal(pickEvent([you()], list, 0, () => 0), null);
  assert.equal(pickEvent([you()], [], 1, () => 0), null);
  assert.deepEqual(pickEvent([storm, endOf(storm.worldEvent)], list, 1, () => 0), { text: "fog" });
});
