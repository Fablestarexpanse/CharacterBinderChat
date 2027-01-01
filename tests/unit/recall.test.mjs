// Story recall: the old lines the newest ones are about (lib/chat/recall.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { recallLines, recalledBlock } from "../../lib/chat/recall.ts";

const old = [
  { who: "Wren", text: "I owe sixty-three crowns back home, to a chandler in Orrin." },
  { who: "Vane", text: "Then you'll work it off. The Petrel sails at dawn." },
  { who: "Wren", text: "I can't abide the smell of cloves, not since the fever." },
  { who: "Vane", text: "My first boat was a yawl called the Linnet. Lost her on a sandbar." },
  { who: "Wren", text: "The weather looks fair for the crossing tomorrow." },
  { who: "Vane", text: "Fair enough. Mind the halyard and keep your hands dry." },
];

test("finds the line a question is about, in its own words", () => {
  const got = recallLines(old, ["What was the name of the yawl you lost on the sandbar?"], { places: 1 });
  assert.deepEqual(got, [old[3]]);
  assert.match(recalledBlock(got), /Vane: My first boat was a yawl called the Linnet/);
});

test("the newest line counts for more than the ones before it", () => {
  const got = recallLines(old, ["The yawl, the sandbar.", "Which spice can't I abide since the fever?"], { places: 1 });
  assert.deepEqual(got, [old[2]]);
});

test("shows found lines in story order, and the other half of the exchange when asked", () => {
  const got = recallLines(old, ["How many crowns did I owe the chandler back home?"], { places: 2, pair: true });
  assert.deepEqual(got, [old[0], old[1]]);
});

test("nothing in common, nothing shown", () => {
  assert.deepEqual(recallLines(old, ["Shall we have supper?"]), []);
  assert.equal(recalledBlock([]), "");
  assert.deepEqual(recallLines([], ["anything"]), []);
});

test("a word every old line shares finds nothing", () => {
  const same = Array.from({ length: 8 }, (_, i) => ({ who: "A", text: `The harbour was quiet on day ${i}.` }));
  assert.deepEqual(recallLines(same, ["Tell me about the harbour."]), []);
});
