// Dice are rolled in code and written into the line (lib/chat/dice.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { rollDice, hasRolled, hasRollMark } from "../../lib/chat/dice.ts";

const fixed = (...n) => { let i = 0; return () => n[i++ % n.length]; };

test("a roll against a target says whether it worked", () => {
  assert.deepEqual(rollDice("I go for the lock. [roll d20+3 vs 15]", fixed(9)), { text: "I go for the lock. [rolled d20+3 vs 15: 9 + 3 = 12, fails]" });
  assert.deepEqual(rollDice("[roll d20+3 vs 15]", fixed(12)), { text: "[rolled d20+3 vs 15: 12 + 3 = 15, succeeds]" });
  assert.deepEqual(rollDice("[roll d20 dc 10]", fixed(10)), { text: "[rolled d20 vs 10: 10, succeeds]" });
});

test("several dice, a penalty, and no target", () => {
  assert.deepEqual(rollDice("[roll 2d6-1]", fixed(4, 2)), { text: "[rolled 2d6-1: 4 + 2 - 1 = 5]" });
  assert.deepEqual(rollDice("[Roll D20]", fixed(17)), { text: "[rolled d20: 17]" });
});

test("/roll puts the roll after the words", () => {
  assert.deepEqual(rollDice("/roll d20+2 vs 12 I jump the gap", fixed(3)), { text: "I jump the gap [rolled d20+2 vs 12: 3 + 2 = 5, fails]" });
  assert.deepEqual(rollDice("/roll d6", fixed(6)), { text: "[rolled d6: 6]" });
});

test("a mark that cannot be read rolls nothing", () => {
  for (const bad of ["[roll twenty]", "[roll 0d6]", "[roll 99d6]", "[roll d1]", "[roll d20 [roll d6]"]) {
    assert.ok("error" in rollDice(bad, fixed(1)), bad);
  }
});

test("a mark that names no die uses the chosen one", () => {
  assert.deepEqual(rollDice("[roll]", fixed(7)), { text: "[rolled d20: 7]" });
  assert.deepEqual(rollDice("[roll vs 12]", fixed(5), 6), { text: "[rolled d6 vs 12: 5, fails]" });
  assert.deepEqual(rollDice("/roll +2 I jump", fixed(5), 8), { text: "I jump [rolled d8+2: 5 + 2 = 7]" });
  assert.deepEqual(rollDice("/roll", fixed(3)), { text: "[rolled d20: 3]" });
});

test("a line without a roll is left exactly as written", () => {
  assert.deepEqual(rollDice("  We roll out at dawn.  ", fixed(1)), { text: "  We roll out at dawn.  " });
  assert.equal(hasRollMark("the [rolled d20: 4] stays"), false);
  assert.equal(hasRolled("x [rolled d20: 4]"), true);
  assert.equal(hasRolled("I rolled my eyes"), false);
});

test("the real die stays in range", () => {
  for (let i = 0; i < 300; i++) {
    const n = Number(/: (\d+)\]/.exec(rollDice("[roll d6]").text)[1]);
    assert.ok(n >= 1 && n <= 6, String(n));
  }
});
