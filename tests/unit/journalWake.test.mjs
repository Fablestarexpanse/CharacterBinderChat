// Journals (lib/chat/journal.ts) and set times (decideWakeUp in lib/outreach/rules.ts)
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const J = await import("../../lib/chat/journal.ts");
const R = await import("../../lib/outreach/rules.ts");
const { lastWake } = await import("../../lib/outreach/runner.ts");
const { useFableStore } = await import("../../lib/store/index.ts");

const at = (day, h, m = 0) => new Date(2026, 10, day, h, m);
const line = (day, h, i, extra = {}) => ({ id: `m${day}-${h}-${i}`, chatId: "c", role: i % 2 ? "assistant" : "user", content: `Line ${i}`, timestamp: at(day, h, i).toISOString(), ...extra });
const dayLines = (day, n) => Array.from({ length: n }, (_, i) => line(day, 20, i));

test("the day to write about is the newest finished day with enough lines and no entry", () => {
  const msgs = [...dayLines(3, 8), ...dayLines(4, 3), ...dayLines(5, 10)];
  assert.equal(J.journalDue(msgs, at(5, 23), []), "2026-11-03", "day 4 is too short to write about, so the one before it");
  assert.equal(J.journalDue(msgs, at(5, 23), ["2026-11-03"]), null);
  assert.equal(J.journalDue(msgs, at(6, 9), []), "2026-11-05", "today is never due, yesterday is");
  assert.equal(J.journalDue(msgs, at(6, 9), ["2026-11-05"]), null, "written once, never again");
  assert.equal(J.journalDue([], at(6, 9), []), null);
});

test("a day's lines are words only", () => {
  const msgs = [...dayLines(3, 4), line(3, 21, 0, { error: true }), line(3, 21, 1, { imageJobId: "j" }), line(3, 21, 2, { content: "", callEvent: { kind: "started" } }), line(4, 1, 0)];
  assert.equal(J.linesOfDay(msgs, "2026-11-03").length, 4);
});

test("an entry is one paragraph: no heading, no wrapping quotes, no thinking, cut at a sentence", () => {
  assert.equal(J.cleanEntry('<think>hm</think>Dear diary, "We fixed the lamp.\n\nHe laughed."'), "We fixed the lamp. He laughed.");
  assert.equal(J.cleanEntry("**Journal entry**: Rain all day."), "Rain all day.");
  assert.equal(J.cleanEntry("One. Two! Three? Four. Five. Six."), "One. Two! Three? Four.");
  const said = ["I'll carve your name on the tiller beside mine.", "Mind the shavings."];
  assert.ok(J.copiedShare("I'll carve your name on the tiller beside mine.", said) > 0.9);
  assert.ok(J.copiedShare("He promised to carve my name on the tiller, and I believed him.", said) < J.JOURNAL.copied);
  assert.equal(J.entryFrom(["I mended the lamp. Then more", "She paid me", 7, "x", "A third thing happened.", "A fourth."], "I felt glad! And more."), "I mended the lamp. She paid me. A third thing happened. I felt glad!");
  assert.equal(J.entryFrom([], "I felt a great deal."), "", "feeling alone is not a day");
  assert.equal(J.entryFrom(["I hung the cloth up.", "I felt a quiet warmth, like the tide."], "a quiet warmth, like the tide."), "I hung the cloth up. I felt a quiet warmth, like the tide.");
  assert.equal(J.entryFrom("no", null), "");
  const long = J.cleanEntry("A sentence that goes on and on without any stop at all for a very long while here ".repeat(20) + "and ends. Next.");
  assert.ok(long.length <= J.JOURNAL.chars);
});

const S = { enabled: true, paused: false, userStatus: "available", quietStart: 23 * 60, quietEnd: 7 * 60, dailyLimit: 6 };
const C = { canContact: true, wakeUps: [{ at: 8 * 60, note: "morning hello" }, { at: 20 * 60, note: "" }] };
const sent = (o = {}) => ({ lastUserAt: at(4, 22).getTime(), lastWakeAt: null, all: 0, mine: 0, ...o });

test("a set time goes out at its time, within the grace, once", () => {
  const d = R.decideWakeUp(at(5, 8, 0), S, C, sent());
  assert.equal(d.send, true);
  assert.equal(d.trigger, "wake");
  assert.match(d.reason, /08:00.*morning hello/);
  assert.equal(R.decideWakeUp(at(5, 8, 20), S, C, sent()).send, true, "a tab opened late still sends it");
  assert.equal(R.decideWakeUp(at(5, 8, 31), S, C, sent()).send, false);
  assert.equal(R.decideWakeUp(at(5, 7, 59), S, C, sent()).send, false);
  assert.equal(R.decideWakeUp(at(5, 8, 5), S, C, sent({ lastWakeAt: at(5, 8, 1).getTime() })).send, false, "already sent today");
  assert.equal(R.decideWakeUp(at(5, 8, 5), S, C, sent({ lastWakeAt: at(4, 8, 1).getTime() })).send, true, "yesterday's does not count");
  const evening = R.decideWakeUp(at(5, 20, 3), S, C, sent({ lastWakeAt: at(5, 8, 1).getTime() }));
  assert.ok(evening.send && !/in mind/.test(evening.reason), "the evening one still goes, with no note");
});

test("every hard limit still holds for a set time", () => {
  const no = (s, c, o) => R.decideWakeUp(at(5, 8, 0), { ...S, ...s }, { ...C, ...c }, sent(o)).send;
  assert.equal(no({ enabled: false }), false);
  assert.equal(no({ paused: true }), false);
  assert.equal(no({ userStatus: "dnd" }), false);
  assert.equal(no({}, { canContact: false }), false);
  assert.equal(no({ quietEnd: 9 * 60 }), false, "quiet hours");
  assert.equal(no({}, {}, { all: 6 }), false, "the overall daily limit");
  assert.equal(no({}, { dailyLimit: 1 }, { mine: 1 }), false, "their own limit");
  assert.equal(no({}, {}, { lastUserAt: null }), false, "you have not talked yet");
  assert.equal(no({}, { wakeUps: [] }), false);
});

test("set times from outside are cleaned: bad ones dropped, doubles dropped, sorted, five at most", () => {
  const w = R.cleanWakeUps([{ at: 600, note: "  b\n b " }, { at: 600, note: "again" }, { at: -1 }, { at: 1440 }, { at: 1.5 }, null, { at: 60, note: 7 }, ...[1, 2, 3, 4, 5].map((n) => ({ at: 700 + n, note: "" }))]);
  assert.deepEqual(w.slice(0, 2), [{ at: 60, note: "" }, { at: 600, note: "b b" }]);
  assert.equal(w.length, R.WAKE.max);
  assert.deepEqual(R.cleanWakeUps("x"), []);
});

test("the last set-time text is found by its mark, failed ones aside", () => {
  const chats = [{ messages: [
    { role: "assistant", characterId: "a", timestamp: at(5, 8, 1).toISOString(), outreach: { trigger: "wake", reason: "" } },
    { role: "assistant", characterId: "a", timestamp: at(5, 9).toISOString(), outreach: { trigger: "promise", reason: "" } },
    { role: "assistant", characterId: "a", timestamp: at(5, 20).toISOString(), outreach: { trigger: "wake", reason: "" }, error: true },
    { role: "assistant", characterId: "b", timestamp: at(5, 21).toISOString(), outreach: { trigger: "wake", reason: "" } },
  ] }];
  assert.equal(lastWake(chats, "a"), at(5, 8, 1).getTime());
  assert.equal(lastWake(chats, "z"), null);
});

beforeEach(() => useFableStore.setState({ characters: [], chats: [{ id: "c", name: "C", characterId: "a", messages: dayLines(3, 2), createdAt: "", updatedAt: "" }] }));

test("the journal on the chat: on, an entry a day, never replaced, emptied by Clear chat, gone when switched off", () => {
  const s = useFableStore.getState(), chat = () => useFableStore.getState().chats[0];
  s.addJournalEntry("c", "a", { day: "2026-11-03", text: "ignored: it is off" });
  assert.ok(!chat().journal);
  s.setJournal("c", "a", true);
  s.addJournalEntry("c", "a", { day: "2026-11-04", text: "Second." });
  s.addJournalEntry("c", "a", { day: "2026-11-03", text: "First." });
  s.addJournalEntry("c", "a", { day: "2026-11-03", text: "A rewrite." });
  assert.deepEqual(chat().journal.a.map((e) => e.text), ["First.", "Second."]);
  s.clearChat("c");
  assert.deepEqual(chat().journal, { a: [] });
  s.setJournal("c", "a", false);
  assert.ok(!("journal" in chat()));
});

test("a chat's background is a stored picture or nothing", async () => {
  const { backgroundStyle } = await import("../../lib/chat/assets.ts");
  const s = useFableStore.getState(), chat = () => useFableStore.getState().chats[0];
  s.setChatBackground("c", "https://elsewhere.example/x.png");
  assert.ok(!("background" in chat()), "a picture from another site is not kept");
  s.setChatBackground("c", "data:image/png;base64,AAAA");
  assert.ok(!("background" in chat()), "nor an inline one");
  s.setChatBackground("c", "/api/assets/../secrets");
  assert.ok(!("background" in chat()), "nor an address that only starts like a stored one");
  s.setChatBackground("c", "/api/assets/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  assert.equal(chat().background, "/api/assets/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  assert.match(backgroundStyle(chat().background).backgroundImage, /url\("\/api\/assets\/a{64}"\)$/);
  assert.equal(backgroundStyle("https://elsewhere.example/x.png"), undefined);
  assert.equal(backgroundStyle('/api/assets/a") , url("//evil'), undefined, "nothing in the address can close the url()");
  s.setChatBackground("c", null);
  assert.ok(!("background" in chat()));
});
