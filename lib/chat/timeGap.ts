// ─── Time passes between texts ────────────────────────────────────────────────
// Pure and client-safe. A text or a call happens when it is sent, so the clock
// is the computer's, read in code: no model is asked how long it has been. Off
// unless switched on (Settings → Contact, `realTime`). Nothing is stored: the
// marks are worked out from the times the lines already carry, so history,
// branch, undo and export need nothing new.

import type { Message } from "@/lib/types";

export const GAP = { hours: 3 };

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const part = (h: number) => (h < 5 ? "night" : h < 12 ? "morning" : h < 17 ? "afternoon" : h < 22 ? "evening" : "night");
/** The small hours belong to the night before: 01:00 on Saturday is still Friday night */
const dayOf = (ms: number) => { const d = new Date(ms - 5 * 3_600_000); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };

/** "Friday evening", by this computer's clock */
export function clockPhrase(ms: number): string {
  return `${DAYS[dayOf(ms).getDay()]} ${part(new Date(ms).getHours())}`;
}

/** How much later `at` is than `prev`, as a story would say it; null when it is the same conversation */
export function gapPhrase(prev: number, at: number): string | null {
  if (!(at - prev >= GAP.hours * 3_600_000)) return null;
  const p = part(new Date(at).getHours());
  const days = Math.round((dayOf(at).getTime() - dayOf(prev).getTime()) / 86_400_000);
  if (days <= 0) return `later that ${p}`;
  if (days === 1) return `the next ${p}`;
  if (days < 14) return `${days} days later, ${p === "night" ? "at night" : `in the ${p}`}`;
  return `about ${Math.round(days / 7)} weeks later`;
}

type Timed = Pick<Message, "id" | "timestamp" | "channel" | "callEvent">;
const onPhone = (m: Timed) => !!m.callEvent || m.channel === "text" || m.channel === "call";

/** For each text or call line that came a good while after the line before it: how much later */
export function gapMarks(lines: Timed[]): Map<string, string> {
  const marks = new Map<string, string>();
  for (let i = 1; i < lines.length; i++) {
    if (!onPhone(lines[i])) continue;
    const phrase = gapPhrase(Date.parse(lines[i - 1].timestamp), Date.parse(lines[i].timestamp));
    if (phrase) marks.set(lines[i].id, phrase);
  }
  return marks;
}

/** How long it has been, now, since the last line (a character writing first after a silence) */
export function gapSince(lines: Timed[], now: number): string | null {
  const last = lines.at(-1);
  return last ? gapPhrase(Date.parse(last.timestamp), now) : null;
}

/** A reply that opens with a mark copied from the history loses it */
export const dropTimeMark = (reply: string) =>
  reply.replace(/^\s*\[(later that|the next|\d+ days later,|about \d+ weeks later)[^\]\n]{0,24}\]\s*/i, "") || reply;
