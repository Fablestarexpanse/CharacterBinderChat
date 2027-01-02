// ─── A character's journal ───────────────────────────────────────────────────
// Off unless switched on for a character in a chat (the inspector's Memory tab).
// Once a day of play at most, they write a few lines about that day, from the lines
// they were there for and nothing else (the editable memory.journal prompt on the
// background model, through /api/drawer/episode with mode "journal"). An entry is
// never written again or changed by a model: a new day adds a new one. It is kept
// (the model answers { happened: [...], felt }, and code writes the entry from those:
// asked for a paragraph, a small model wrote four sentences of feeling and no events)
// as a memory card only they know (tag "journal"), so it is offered to their prompt
// like a scene, and on the chat (chat.journal) so you can read it. Pure.

import type { Message } from "@/lib/types";

export interface JournalEntry { /** Local day, YYYY-MM-DD */ day: string; text: string }

export const JOURNAL = {
  /** A day with fewer lines than this is not written about */
  min: 6,
  /** The most lines of one day the writer is shown, the newest ones */
  lines: 60,
  /** The longest entry kept */
  chars: 700,
  /** The most sentences kept */
  sentences: 4,
  /** An entry with more of its four-word runs taken from the lines than this is a transcript, not a journal: it is asked for once more, then refused */
  copied: 0.3,
};

const pad = (n: number) => String(n).padStart(2, "0");
/** The local day a moment falls on, YYYY-MM-DD; "" when it cannot be read */
export function dayOf(when: string | Date): string {
  const d = typeof when === "string" ? new Date(when) : when;
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** What was said that day: words only, no failed replies, pictures or call marks */
export const linesOfDay = (messages: Message[], day: string): Message[] =>
  messages.filter((m) => !m.error && !m.imageJobId && !m.callEvent && m.role !== "system" && m.content.trim() && dayOf(m.timestamp) === day);

/**
 * The day to write about now: the newest day before today with enough lines and no
 * entry yet. Today is never due by itself (it is not over); ask for it by name.
 */
export function journalDue(messages: Message[], now: Date, written: string[], min = JOURNAL.min): string | null {
  const today = dayOf(now);
  const days = [...new Set(messages.map((m) => dayOf(m.timestamp)))].filter((d) => d && d < today).sort().reverse();
  for (const day of days) {
    if (written.includes(day)) return null;            // everything older was already passed over or written
    if (linesOfDay(messages, day).length >= min) return day;
  }
  return null;
}

/** What the model wrote, as an entry: one paragraph, no wrapping quotes or heading, cut at a sentence */
export function cleanEntry(raw: string): string {
  let t = raw.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^\s*(dear (diary|journal)[,.:]?|journal( entry)?[:.]?|\*\*[^*]+\*\*:?)\s*/i, "")
    .replace(/\s+/g, " ").trim().replace(/^["“]+|["”]+$/g, "").trim();
  const sentences = t.match(/[^.!?]+[.!?]+["”']?(\s+|$)/g);
  if (sentences && sentences.length > JOURNAL.sentences) t = sentences.slice(0, JOURNAL.sentences).join("").trim();
  if (t.length > JOURNAL.chars) {
    t = t.slice(0, JOURNAL.chars);
    const end = Math.max(t.lastIndexOf(". "), t.lastIndexOf("! "), t.lastIndexOf("? "));
    t = end > 200 ? t.slice(0, end + 1) : t;
  }
  return t;
}

/** The first sentence of a piece of model output, cleaned; "" when it is not text */
const oneSentence = (v: unknown) => { const t = typeof v === "string" ? cleanEntry(v) : ""; return (t.match(/^[^.!?]+[.!?]+["”']?/)?.[0] ?? t).trim().replace(/([^.!?"”'])$/, "$1."); };

/** The entry, from what the model said happened (three things at most, a sentence each) and one sentence of feeling */
export function entryFrom(happened: unknown, felt: unknown): string {
  const events = (Array.isArray(happened) ? happened : []).map(oneSentence).filter((s) => s.length > 8).slice(0, 3);
  if (!events.length) return "";                       // feeling alone is not a day
  const feeling = oneSentence(felt);
  // A model that put the feeling among the events too says it once
  const twice = feeling && events.some((e) => e.toLowerCase().includes(feeling.toLowerCase().replace(/[.!?]+$/, "")));
  return cleanEntry([...events, twice ? "" : feeling].filter(Boolean).join(" "));
}

const runs = (text: string, n = 4) => { const w = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []; return w.slice(0, Math.max(0, w.length - n + 1)).map((_, i) => w.slice(i, i + n).join(" ")); };
/** How much of an entry is the lines again, word for word: the share of its four-word runs found in them (0 to 1) */
export function copiedShare(entry: string, lines: string[]): number {
  const mine = runs(entry), theirs = new Set(lines.flatMap((l) => runs(l)));
  return mine.length ? mine.filter((r) => theirs.has(r)).length / mine.length : 0;
}

/** The card's title, which is also how a second entry for the same day is refused */
export const journalTitle = (day: string) => `Journal, ${day}`;
