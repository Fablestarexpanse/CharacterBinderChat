// ─── Narrator: a voice that moves the scene, and is nobody in it ─────────────
// Characters answer you; none of them makes the ferry arrive. The narrator writes
// what happens in the world, when asked (/narrate), when an event you start begins,
// or every so many of your lines. It has no memory, no feelings and no body: it
// reads only what was said aloud in the scene, and what it writes goes into the
// chat as an ordinary line of yours, "[Narrator: …]", marked `narrator`, so history,
// memory, export, branch and undo carry it like any line. Pure and client-safe;
// the model call is `narrate` in generation.ts. Off unless switched on (Settings → Game).

import type { Chat, Message } from "@/lib/types";

type Line = Pick<Message, "role" | "content" | "narrator" | "worldEvent" | "error" | "channel" | "callEvent" | "imageJobId" | "comic" | "characterId">;

export const narratorLine = (text: string) => `[Narrator: ${text}]`;
/** The words of a narrator line without its brackets, for showing */
export const narratorText = (content: string) => content.replace(/^\[Narrator:\s*/, "").replace(/\]\s*$/, "");

/** "/narrate" asks for what happens next; "/narrate the ferry arrives" says what. null: not that command. */
export function parseNarrate(input: string): { steer: string } | null {
  const m = /^\s*\/narrat(?:e|or)\b([\s\S]*)$/i.exec(input);
  return m ? { steer: m[1].replace(/\s+/g, " ").trim().slice(0, 300) } : null;
}

/**
 * What the narrator reads: only what was said aloud in the scene. Texts, calls and
 * whispers are between two people, and the narrator must not give them away.
 */
export const sceneLines = (chat: Pick<Chat, "messages">): Message[] =>
  chat.messages.filter((m) => !m.error && !m.callEvent && !m.imageJobId && !m.comic && (m.channel ?? "scene") === "scene" && m.content.trim().length > 0);

/** The scene as a script, newest lines kept when it is too long */
export function transcript(lines: Line[], nameOf: (m: Line) => string, maxChars = 6000): string {
  const rows = lines.map((m) => (m.narrator || m.worldEvent ? m.content : `${nameOf(m)}: ${m.content}`).trim());
  let used = 0;
  const kept: string[] = [];
  for (let i = rows.length - 1; i >= 0 && used + rows[i].length <= maxChars; i--) { kept.unshift(rows[i]); used += rows[i].length + 2; }
  return kept.join("\n\n");
}

/**
 * Model output made fit to be a line: no label, no brackets of its own (they would
 * end the line early), cut at a sentence when long. null: nothing usable.
 */
export function cleanNarration(raw: string, max = 900): string | null {
  let t = raw.trim().replace(/^\[?\s*(?:the\s+)?narrator\s*[:\-]\s*/i, "").replace(/[[\]]/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{2,}/g, "\n").trim();
  if (t.length > max) {
    const cut = t.slice(0, max), stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf('." '), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    t = stop > max / 3 ? cut.slice(0, stop + 1) : cut.trimEnd() + "…";
  }
  return t.length >= 10 ? t : null;
}

/** Has the narrator been silent for `every` of your lines? 0 or less: it never speaks by itself. */
export function narratorDue(messages: Line[], every: number): boolean {
  if (!(every >= 1)) return false;
  let mine = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.narrator) break;
    if (m.role === "user" && !m.worldEvent && !m.error) mine++;
  }
  return mine >= every;
}
