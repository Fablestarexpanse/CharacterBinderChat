// The sidebar says when the graphics card is nearly full.
import { test } from "node:test";
import assert from "node:assert/strict";

const { cardIsFull } = await import("../../lib/providers/comfyui.ts");
const GB = 1024 ** 3;

test("the card is full under 1 GB free, or under 5% of a big one; unknown figures say nothing", () => {
  assert.equal(cardIsFull(23.5 * GB, 24 * GB), true);
  assert.equal(cardIsFull(20 * GB, 24 * GB), false);
  assert.equal(cardIsFull(46 * GB, 48 * GB), true, "2 GB free of 48 is under 5%");
  assert.equal(cardIsFull(null, 24 * GB), false);
  assert.equal(cardIsFull(1 * GB, 0), false);
});
