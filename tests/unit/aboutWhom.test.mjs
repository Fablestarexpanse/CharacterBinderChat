import test from "node:test";
import assert from "node:assert/strict";
const { saidOfAnother } = await import("../../lib/server/aboutWhom.ts");
const of = (subject, name, predicate, object, ...lines) => saidOfAnother(subject, name, predicate, object, lines.map(([by, text]) => ({ by, text })));

test("what was only said of an absent he or she is not the speaker's", () => {
  const dad = [["player", "he's in hospital in Marlow. it's his heart"], ["ada", "Marlow? That's far."]];
  assert.equal(of("player", "Theo", "lives_at", "marlow hospital", ...dad), true, "her echo settles nothing");
  assert.equal(of("ada", "Ada", "located_at", "hospital", ...dad), true, "nor is it the listener's");
  assert.equal(of("wren", "Wren", "is", "a dog", ["wren", "That's Pickle. *Her voice comes flat.* She's my dog, and she goes where she likes."]), true);
  assert.equal(of("player", "Theo", "is_in", "hospital", ["player", "My dad is in hospital."]), true);
});

test("anything that could be about them is left alone", () => {
  assert.equal(of("player", "Theo", "located_at", "hospital", ["player", "he's fine. I'm the one in hospital now"]), false);
  assert.equal(of("player", "Milo", "has_injury", "broken wrist", ["player", "she's packed. broke my wrist again though"]), false);
  assert.equal(of("rook", "Rook", "is", "harbour pilot", ["player", "\"He says you're still the harbour pilot.\""]), false, "said to them");
  assert.equal(of("rook", "Rook", "is", "harbour pilot", ["player", "\"She told me Rook is the harbour pilot.\""]), false, "named");
  assert.equal(of("ada", "Ada", "located_at", "platform", ["ada", "*She is already on the platform.* \"He's late.\""]), false, "narration calls the speaker she");
  assert.equal(of("player", "Theo", "fears", "hospital", ["player", "he's in hospital"]), false, "a feeling about it is the speaker's own");
  assert.equal(of("dad", "Dad", "located_at", "hospital", ["player", "he's in hospital"]), false, "somebody absent keeps it");
  assert.equal(of("player", "Theo", "works_at", "bakery", ["ada", "Good morning."]), false, "not in these lines: no opinion");
});
