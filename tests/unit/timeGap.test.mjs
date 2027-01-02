import test from "node:test";
import assert from "node:assert/strict";
import { clockPhrase, dropTimeMark, gapMarks, gapPhrase, gapSince } from "../../lib/chat/timeGap.ts";
import { cleanContactSettings } from "../../lib/media/contact.ts";

const at = (d, h, m = 0) => new Date(2027, 0, d, h, m).getTime(); // 1 Jan 2027 is a Friday
const line = (id, ms, channel) => ({ id, timestamp: new Date(ms).toISOString(), channel });

test("a text minutes later is the same conversation", () => {
  assert.equal(gapPhrase(at(1, 20), at(1, 20, 40)), null);
  assert.equal(gapPhrase(at(1, 20), at(1, 22, 59)), null);
});

test("hours, a night and days are told as a story would", () => {
  assert.equal(gapPhrase(at(1, 9), at(1, 19)), "later that evening");
  assert.equal(gapPhrase(at(1, 21), at(2, 8)), "the next morning");
  assert.equal(gapPhrase(at(1, 21), at(2, 1)), "later that night"); // the small hours are still that night
  assert.equal(gapPhrase(at(1, 21), at(4, 15)), "3 days later, in the afternoon");
  assert.equal(gapPhrase(at(1, 21), at(5, 23)), "4 days later, at night");
  assert.equal(gapPhrase(at(1, 9), at(22, 9)), "about 3 weeks later");
});

test("the clock names the day, and the small hours by the night before", () => {
  assert.equal(clockPhrase(at(1, 19)), "Friday evening");
  assert.equal(clockPhrase(at(2, 2)), "Friday night");
  assert.equal(clockPhrase(at(2, 9)), "Saturday morning");
});

test("only texts and calls are marked: a scene picked up days later is the same scene", () => {
  const marks = gapMarks([
    line("a", at(1, 20), "text"), line("b", at(1, 20, 5), "text"),
    line("c", at(2, 9), "text"), line("d", at(5, 9), undefined),
    { id: "e", timestamp: new Date(at(6, 9)).toISOString(), callEvent: { kind: "started" } },
  ]);
  assert.deepEqual([...marks], [["c", "the next morning"], ["e", "the next morning"]]);
});

test("a character writing first is told how long it has been", () => {
  assert.equal(gapSince([line("a", at(1, 20), "text")], at(3, 8)), "2 days later, in the morning");
  assert.equal(gapSince([line("a", at(1, 20), "text")], at(1, 21)), null);
  assert.equal(gapSince([], at(1, 21)), null);
});

test("a reply that copies a mark loses it, and nothing else in brackets", () => {
  assert.equal(dropTimeMark("[the next morning] you up?"), "you up?");
  assert.equal(dropTimeMark("[3 days later, in the evening] hey"), "hey");
  assert.equal(dropTimeMark("[voice note: hi]"), "[voice note: hi]");
  assert.equal(dropTimeMark("[the next morning]"), "[the next morning]");
});

test("the switch is off unless it was turned on", () => {
  assert.equal(cleanContactSettings({}).realTime, false);
  assert.equal(cleanContactSettings({ realTime: "yes" }).realTime, false);
  assert.equal(cleanContactSettings({ realTime: true }).realTime, true);
});
