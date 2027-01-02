// Story as chapters (lib/chat/chapters.ts, the Story format in lib/chat/chatExport.ts)
import { test } from "node:test";
import assert from "node:assert/strict";

const { chaptersOf, CHAPTERS } = await import("../../lib/chat/chapters.ts");
const X = await import("../../lib/chat/chatExport.ts");

const ids = (n) => Array.from({ length: n }, (_, i) => `m${i}`);
const scene = (id, title, at = id * 100) => ({ id, title, content: `About ${title}.`, at });
const span = (c) => [c.title, c.from, c.to];

test("a scene ends at the first reply whose snapshot holds its card, and the rest is 'Since then'", () => {
  const rows = { scenes: [scene(2, "The knock"), scene(1, "Rain on the quay")], snaps: [
    { messageId: "m15", at: 5, card: 1 }, { messageId: "m31", at: 9, card: 2 }, { messageId: "m13", at: 4, card: 0 }, { messageId: "gone", at: 1, card: 9 },
  ] };
  assert.deepEqual(chaptersOf(ids(40), rows).map(span), [["Rain on the quay", 0, 15], ["The knock", 16, 31], [CHAPTERS.latest, 32, 39]]);
  assert.equal(chaptersOf(ids(40), rows)[0].summary, "About Rain on the quay.");
  // A short tail joins the last chapter
  assert.deepEqual(chaptersOf(ids(34), rows).map(span), [["Rain on the quay", 0, 15], ["The knock", 16, 33]]);
});

test("no scenes, or scenes for replies that are gone: no chapters", () => {
  assert.deepEqual(chaptersOf(ids(20), { scenes: [], snaps: [{ messageId: "m3", at: 1, card: 0 }] }), []);
  assert.deepEqual(chaptersOf(ids(20), { scenes: [scene(1, "A")], snaps: [{ messageId: "elsewhere", at: 1, card: 1 }] }), []);
  assert.deepEqual(chaptersOf([], { scenes: [scene(1, "A")], snaps: [] }), []);
});

test("two characters' scenes ending a line apart make one chapter, not a two-line one", () => {
  const rows = { scenes: [scene(1, "Elias's view"), scene(2, "June's view"), scene(3, "Morning")], snaps: [
    { messageId: "m15", at: 1, card: 1 }, { messageId: "m16", at: 2, card: 2 }, { messageId: "m33", at: 3, card: 3 },
  ] };
  assert.deepEqual(chaptersOf(ids(34), rows).map(span), [["Elias's view", 0, 15], ["Morning", 16, 33]]);
});

test("old snapshots without marks fall back to time, and an untitled scene gets a number", () => {
  const rows = { scenes: [{ id: 7, title: " ", content: "x", at: 500 }], snaps: [{ messageId: "m7", at: 499 }, { messageId: "m9", at: 500 }] };
  assert.deepEqual(chaptersOf(ids(10), rows).map(span), [["Chapter 1", 0, 9]]);
});

const chat = { id: "c", name: "Storm <on> Quay Street", characterId: "june", createdAt: "2026-11-05T22:00:00Z",
  messages: ids(14).map((id, i) => ({ id, chatId: "c", role: i % 2 ? "assistant" : "user", content: i === 3 ? "*She laughs.* \"Mm.\"" : `Line ${i}`, timestamp: "2026-11-05T22:00:00Z", ...(i === 5 ? { channel: "text" } : {}) })) };
const ctx = { chat, characters: [{ id: "june", name: "June" }], imageJobs: [], userName: "Nora" };
const chapters = [{ title: "Rain & radio", from: 0, to: 7 }, { title: "Since then", from: 8, to: 13 }];

test("the story page: a heading for each chapter, a contents list, every line once, no times, titles escaped", () => {
  const lines = X.transcript(ctx, { pictures: true, clips: true });
  const html = X.toStoryHtml(ctx, lines, new Map(), chapters);
  assert.equal((html.match(/<h2>/g) ?? []).length, 2);
  assert.match(html, /<h2>Rain &amp; radio<\/h2>/);
  assert.match(html, /<nav><ol><li><a href="#c1">Rain &amp; radio/);
  assert.match(html, /<title>Storm &lt;on&gt; Quay Street<\/title>/);
  for (let i = 0; i < 14; i++) if (i !== 3) assert.equal(html.split(`Line ${i}<`).length, 2, `line ${i} once`);
  assert.match(html, /<em>She laughs\.<\/em>/);
  assert.ok(!html.includes("2026-11-05"), "no times");
  assert.ok(html.indexOf("Line 8<") > html.indexOf("Since then</h2>"));
  // With no chapters it is one piece: no headings, no contents
  const plain = X.toStoryHtml(ctx, lines, new Map(), []);
  assert.ok(!plain.includes("<h2>") && !plain.includes("<nav>") && plain.includes("Line 13<"));
});

test("the story as Markdown: the same chapters and lines", () => {
  const md = X.toStoryMarkdown(ctx, X.transcript(ctx, { pictures: true, clips: true }), new Map(), chapters);
  assert.match(md, /^# Storm &lt;on> Quay Street/);
  assert.deepEqual(md.match(/^## .+$/gm), ["## Rain & radio", "## Since then"]);
  assert.match(md, /\*\*June\*\* \(by text\): Line 5/);
  assert.ok(!md.includes("2026-11-05"));
});
