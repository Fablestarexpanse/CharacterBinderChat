import { test } from "node:test";
import assert from "node:assert/strict";
const { promisorOf } = await import("../../lib/server/promisor.ts");

const you = (text) => ({ by: "player", text }), june = (text) => ({ by: "june", text });
const who = (lines, description) => promisorOf(lines, description, ["Nora", "June"]);

test("whoever said I'll made the promise", () => {
  const lines = [you("Tell her I’ll photograph the wedding. No charge."), june("You're serious? She'll cry down the phone.")];
  assert.equal(who(lines, "Nora will photograph the wedding, no charge"), "player");
  assert.equal(who([you("I promised Joss I'd bring him home a meteorite. A real one."), june("That's paint.")], "Bring Joss a real meteorite"), "player");
  assert.equal(who([you("I promised Joss I'd bring him home a meteorite. A real one."), june("That's paint.")],
    "Bring Joss a real meteorite, with a deadline implied by the conversation"), "player");
  assert.equal(who([you("You're kind."), june("I will teach you to read.")], "Teach Nora to read"), "june");
});

test("a promise asked for, or said back in the same words, is left to the model", () => {
  assert.equal(who([you("You'll teach me to read, and I'll bring candles.")], "Teach Nora to read"), null);
  assert.equal(who([you("I'll mend the garden gate."), june("I'll believe it when you mend the garden gate.")], "Mend the garden gate"), null);
  assert.equal(who([you("Mend the garden gate, would you?"), june("Of course.")], "Mend the garden gate"), null);
  assert.equal(who([you("I'll go.")], "Go"), null);
});
