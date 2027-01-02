import { test } from "node:test";
import assert from "node:assert/strict";
const { saidOutright, sameOath: covers, toName } = await import("../../lib/server/promisor.ts");
const by = (who, text) => [{ by: who, text }];

test("a promise given in so many words is read from the line", () => {
  assert.deepEqual(saidOutright(by("player", `I tie my boat. "Evening. I'm allergic to shellfish. I promise I'll bring you lamp oil on Friday."`)),
    [{ by: "player", description: "Bring you lamp oil on Friday" }]);
  assert.deepEqual(saidOutright(by("char-tam", `*Tam wipes the lens.* "I'll keep it lit until your ferry is home, every night. That's a promise."`)),
    [{ by: "char-tam", description: "Keep it lit until your ferry is home, every night" }]);
  assert.deepEqual(saidOutright(by("player", "I swear I’ll return your ledger before the next full moon.")),
    [{ by: "player", description: "Return your ledger before the next full moon" }]);
  assert.deepEqual(saidOutright(by("player", "I'll fix the shutter tomorrow, I promise.")), [{ by: "player", description: "Fix the shutter tomorrow" }]);
});

test("a bare I'll, a threat, a bargain and a maybe are left to the model", () => {
  for (const line of [
    "I'll come back tomorrow and fix that shutter for you.",
    "If you touch my axe again I swear I'll break your fingers.",
    "I promise I'll try to be there.",
    "I promise nothing.",
    "She promised she'd write.",
    "I swear I'll go.",
    "You promise you'll bring the oil?",
  ]) assert.deepEqual(saidOutright(by("player", line)), [], line);
});

test("a promise the model already wrote down is not added twice", () => {
  assert.ok(covers("Return the ledger before the next full moon", "Return your ledger before the next full moon"));
  assert.ok(covers("Will bring lamp oil to Tam on Friday", "Bring you lamp oil on Friday"));
  assert.ok(!covers("Write lamp oil on Friday in ledger", "Keep it lit until your ferry is home"));
});

test("who you was goes into the words", () => {
  assert.equal(toName("Bring you lamp oil on Friday", "Tam"), "Bring Tam lamp oil on Friday");
  assert.equal(toName("Return your ledger before the next full moon", "Tam"), "Return Tam's ledger before the next full moon");
  assert.equal(toName("Keep it lit until your ferry is home", ""), "Keep it lit until your ferry is home");
});
