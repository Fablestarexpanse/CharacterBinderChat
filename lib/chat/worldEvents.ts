// ─── World events: things that happen, and then stop ─────────────────────────
// A storm, a market day, a power cut. Code starts one, says so in the story, and
// after its length says once that it is over: a model left to itself keeps a
// storm raging for ever, or forgets it by the next line.
//
// An event is two ordinary lines of yours in the chat, "[Now: …]" and
// "[Over now: …]", each marked with `worldEvent`. Because they are real lines,
// history, memory, export, branch and undo all carry them with nothing new
// stored; what is going on now is worked out from the lines every time. Pure
// and client-safe. Off unless switched on (Settings → Game).

import type { Message } from "@/lib/types";

/** The trial's switch for the reminders in the prompt (tests/memory-eval/events.mjs) */
export const WORLD = { note: true };

export interface WorldEventMark { id: string; phase: "start" | "end"; text: string; /** lines of yours it lasts; none: until ended by hand */ lasts?: number }
export interface EventChoice { text: string; lasts?: number }

type Line = Pick<Message, "role" | "content" | "worldEvent" | "error" | "narrator">;

export const nowLine = (text: string) => `[Now: ${text}]`;
export const overLine = (text: string) => `[Over now: ${text}]`;
export const HOW_TO_EVENT = "Write an event as /event a storm rolls in for 6, and /event end to stop it.";

const MAX_LASTS = 200;
const clean = (s: string) => s.replace(/[[\]\n\r]+/g, " ").replace(/\s{2,}/g, " ").trim().replace(/[.\s]+$/, "");

/** "/event a storm rolls in for 6" starts one, "/event end" ends what is going on. null: not an event line. */
export function parseEventCommand(input: string): { start: EventChoice } | { end: true } | { error: string } | null {
  const m = /^\s*\/event\b([\s\S]*)$/i.exec(input);
  if (!m) return null;
  const rest = m[1].trim();
  if (/^(end|over|stop)\.?$/i.test(rest)) return { end: true };
  const timed = /^([\s\S]*?)\s+for\s+(\d{1,4})(?:\s+(?:lines?|turns?|exchanges?))?\.?$/i.exec(rest);
  const text = clean(timed ? timed[1] : rest), lasts = timed ? Number(timed[2]) : undefined;
  if (!text || text.length > 300 || (lasts !== undefined && (lasts < 1 || lasts > MAX_LASTS))) return { error: HOW_TO_EVENT };
  return { start: { text, ...(lasts ? { lasts } : {}) } };
}

/** The list in Settings: one event a line, "a storm rolls in | 6". Lines that cannot be read are left out. */
export function parseEventList(text: string): EventChoice[] {
  return text.split(/\r?\n/).map((row) => {
    const [what, n] = row.split("|"), lasts = Number((n ?? "").trim());
    const t = clean(what ?? "");
    return t && t.length <= 300 ? { text: t, ...(Number.isInteger(lasts) && lasts >= 1 && lasts <= MAX_LASTS ? { lasts } : {}) } : null;
  }).filter((e): e is EventChoice => !!e).slice(0, 50);
}

export interface WorldNow {
  /** Going on: `since` counts your lines since it began (0: it has only just begun) */
  active: Array<WorldEventMark & { since: number }>;
  /** Ended within your last two lines */
  over: Array<{ id: string; text: string }>;
}

/** What is going on, read from the lines. `messages` must be what this reader saw. */
export function worldNow(messages: Line[]): WorldNow {
  const open = new Map<string, WorldEventMark & { since: number }>(), ended: Array<{ id: string; text: string; ago: number }> = [];
  for (const m of messages) {
    if (m.error) continue;
    const e = m.worldEvent;
    if (e?.phase === "start") open.set(e.id, { ...e, since: 0 });
    else if (e?.phase === "end") { open.delete(e.id); ended.push({ id: e.id, text: e.text, ago: 0 }); }
    else if (m.role === "user" && !m.narrator) { for (const a of open.values()) a.since++; for (const x of ended) x.ago++; }
  }
  return { active: [...open.values()], over: ended.filter((x) => x.ago <= 2).map(({ id, text }) => ({ id, text })) };
}

/** Events that have run their length and are to be ended before your next line goes in */
export const dueToEnd = (messages: Line[]) => worldNow(messages).active.filter((e) => e.lasts !== undefined && e.since >= e.lasts);

/**
 * Does something start by itself on this line? Only when nothing is going on, and
 * not the event that ended last. About one in `every` lines; `rand` is passed in.
 */
export function pickEvent(messages: Line[], choices: EventChoice[], every: number, rand: () => number): EventChoice | null {
  if (!choices.length || !(every >= 1) || worldNow(messages).active.length) return null;
  if (rand() >= 1 / every) return null;
  const last = messages.findLast((m) => m.worldEvent)?.worldEvent?.text;
  const fresh = choices.filter((c) => c.text !== last), from = fresh.length ? fresh : choices;
  return from[Math.min(from.length - 1, Math.floor(rand() * from.length))];
}

const newId = () => `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** The line that starts an event, and the line that ends one: add them as lines of yours */
export const startOf = (e: EventChoice): Pick<Message, "role" | "content" | "worldEvent"> =>
  ({ role: "user", content: nowLine(e.text), worldEvent: { id: newId(), phase: "start", text: e.text, ...(e.lasts ? { lasts: e.lasts } : {}) } });
export const endOf = (e: { id: string; text: string }): Pick<Message, "role" | "content" | "worldEvent"> =>
  ({ role: "user", content: overLine(e.text), worldEvent: { id: e.id, phase: "end", text: e.text } });
