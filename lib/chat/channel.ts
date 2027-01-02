// ─── Text messages and attachments in the story ───────────────────────────────
// Client-safe and pure. A message is in person (the default) or a phone text;
// it may carry photos, clips or voice notes. These helpers decide how that
// reaches the model, so the prompt, Peek Prompt and extraction agree.

import type { Attachment, CallEvent, Message, MessageChannel } from "@/lib/types";

export const channelOf = (m: Pick<Message, "channel">): MessageChannel => m.channel ?? "scene";

/** A reply goes out the way the last thing you sent came in, or on the phone while a call is open. */
export function replyChannel(messages: Array<Pick<Message, "role" | "channel" | "error" | "callEvent">>): MessageChannel {
  let over = false; // reading back through a call that has ended
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.callEvent) {
      // Just picked up: nothing has been said yet, and what you sent before it was not on the phone
      if (m.callEvent.kind === "started" && !over) return "call";
      over = m.callEvent.kind !== "started";
    } else if (m.role === "user" && !m.error && !(over && channelOf(m) === "call")) return channelOf(m);
  }
  return "scene";
}

const KIND_WORD: Record<Attachment["kind"], string> = { image: "a photo", video: "a video", audio: "a voice note" };

/** What the model is told an attachment was ("sent a photo: by the river at dusk"). Pending/failed ones are left out. */
export function attachmentNote(a: Attachment): string | null {
  if (a.status !== "ready") return null;
  return `[sent ${KIND_WORD[a.kind]}${a.prompt ? `: ${a.prompt.slice(0, 200)}` : ""}]`;
}

/** How long a call lasted, the way a phone shows it: "0:42", "12:05" */
/** A call has started and nobody has said a word on it yet */
export function justPickedUp(chat: { messages: Message[] }): boolean {
  const start = chat.messages.findLastIndex((m) => m.callEvent?.kind === "started");
  return start >= 0 && !chat.messages.slice(start + 1).some((m) => m.channel === "call" && !m.callEvent && !m.error && m.content.trim());
}

export function callLength(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** What the model is told a call line was. Who called is the line's role: yours if you called. */
export function callNote(e: CallEvent): string {
  switch (e.kind) {
    case "started": return "[phone call starts]";
    case "ended": return `[phone call ends${e.seconds ? ` after ${Math.max(1, Math.round(e.seconds / 60))} min` : ""}]`;
    case "missed": return "[missed phone call: no answer]";
    case "declined": return "[phone call declined]";
  }
}

/** A line as memory reads it: a picture you sent counts as what it shows. (Theirs is remembered as its own fact.) */
export function memoryContent(m: Pick<Message, "role" | "content" | "attachments">): string {
  const notes = m.role === "user" ? (m.attachments ?? []).map(attachmentNote).filter((n): n is string => !!n) : [];
  return notes.length ? [m.content, ...notes].filter(Boolean).join("\n") : m.content;
}

/** A message as the model reads it: marked when it was a text or said on a call, with its attachments described. */
export function historyContent(m: Pick<Message, "content" | "channel" | "attachments" | "callEvent">): string {
  const notes = (m.attachments ?? []).map(attachmentNote).filter((n): n is string => !!n);
  if (m.callEvent) return callNote(m.callEvent);
  const body = [m.content.trim(), ...notes].filter(Boolean).join("\n");
  if (!body) return body;
  const ch = channelOf(m);
  return ch === "text" ? `(by text) ${body}` : ch === "call" ? `(on the phone) ${body}` : ch === "whisper" ? `(whispered) ${body}` : body;
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{M}\p{N}']+/gu) ?? [];

/**
 * A text or phone reply as it should be kept. History marks those lines
 * "(by text) …", and models copy the habit: a reply that opens with the label,
 * or with the user's own message echoed back in brackets ("(thx for the song,
 * biscuit approves)"), loses the label and the echo. A bracketed opening that is
 * not mostly the user's words is the character's own aside and is kept.
 */
export function cleanChannelReply(reply: string, lastUser: string): string {
  let out = reply.replace(/^\s*\((by text|on the phone|whispered)[^()\n]*\)\s*/i, "");
  const m = /^\s*\(([^()\n]{3,})\)\s*(\n+|$)/.exec(out);
  if (m) {
    const echo = words(m[1]), mine = new Set(words(lastUser));
    const shared = echo.filter((w) => mine.has(w)).length;
    if (echo.length > 0 && shared / echo.length >= 0.6) out = out.slice(m[0].length);
  }
  return out.trim() ? out.replace(/^\s+/, "") : reply;
}

/** In a group the others' lines arrive as "Name: …", and models start their own the same way. */
export function dropOwnName(reply: string, name: string): string {
  const own = [name, name.split(/\s+/)[0]].find((n) => n && reply.trimStart().toLowerCase().startsWith(`${n.toLowerCase()}:`));
  return (own && reply.trimStart().slice(own.length + 1).trimStart()) || reply;
}

/** Whether a message has anything for the model at all (text, or an attachment that is ready). */
export const hasHistoryContent = (m: Pick<Message, "content" | "attachments" | "callEvent">) =>
  !!m.callEvent || m.content.trim().length > 0 || (m.attachments ?? []).some((a) => a.status === "ready");

// ── "I text Ronan 'thinking of you'" ─────────────────────────────────────────
// Written as a story line, a text is still a text: the message is turned into a
// phone text holding just the words sent, so it shows (and reaches the model)
// as one. Only a line that is clearly that: a texting verb, someone in the
// chat (or him/her/them), then the words in quotes or after a colon.

const VERB = String.raw`(?:texts?|texted|texting|txts?|messages?|messaged|send(?:s)?\s+(?:a\s+)?(?:text|message)\s+to|sends?\s+(?:a\s+)?(?:text|message)|sent\s+(?:a\s+)?(?:text|message)(?:\s+to)?)`;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The words of a text, if `input` is a line saying you text someone in the chat.
 * Returns who (an id from `people`, or null for him/her/them) and what was sent.
 */
export function parseTextIntent(input: string, people: Array<{ id: string; name: string }>): { to: string | null; text: string } | null {
  const line = input.trim();
  if (!line || line.length > 2000) return null;
  const names = people.filter((p) => p.name.trim()).map((p) => ({ id: p.id, re: esc(p.name.trim()), first: esc(p.name.trim().split(/\s+/)[0]) }));
  const who = [...names.flatMap((n) => [n.re, n.first]), "him", "her", "them"].join("|");
  // [narration] I text NAME [narration] "words"   or   … NAME: words   or   I send NAME a text: "words"
  const re = new RegExp(String.raw`^[*(_\s]*(?:[^"“”]*?\b)?(?:i\s+|we\s+)?(?:${VERB}\s+(?:to\s+)?(${who})|send\s+(${who})\s+(?:a\s+)?(?:text|message))\b([^"“”:]*?)[*)_\s]*(?::\s*["“]?|,?\s*(?:saying|that says|:)?\s*["“])([\s\S]+?)["”]?[*)_\s.]*$`, "i");
  const m = re.exec(line);
  if (!m) return null;
  const target = (m[1] ?? m[2] ?? "").toLowerCase();
  let text = m[4].trim();
  // A quoted text ends at its closing quote; anything after it is not part of the words
  const close = text.search(/["”]/);
  if (close >= 0) {
    // More story after the closing quote ("…and put my phone away"): leave the line as you wrote it rather than drop those words
    if (!/^[\s.!?,*)_]*$/.test(text.slice(close + 1))) return null;
    text = text.slice(0, close).trim();
  }
  if (!text) return null;
  const found = names.find((n) => new RegExp(`^(?:${n.re}|${n.first})$`, "i").test(target));
  return { to: found?.id ?? null, text };
}

// ── "[whisper June: meet me at the pier]" ────────────────────────────────────
// In a group, part of a line can be for one person. The marked words leave the
// line and become a message of their own that only that person has, so nothing
// that reads the chat has to know about marks inside a line.

export const hasWhisperMark = (input: string) => /\[\s*whisper/i.test(input);

/**
 * Split a line into what is whispered and what is said aloud. null: no mark in
 * it. A mark that cannot be followed is an error, never sent as written: that
 * would say the secret to everyone. One left open runs to the end of the line.
 */
export function parseWhispers(input: string, present: Array<{ id: string; name: string }>):
  { whispers: Array<{ to: string; text: string }>; aloud: string } | { error: string } | null {
  if (!hasWhisperMark(input)) return null;
  const whispers: Array<{ to: string; text: string }> = [];
  let error = "";
  const aloud = input.replace(/\[\s*whisper(?:s|ed|ing)?\b\s*(?:to\s+)?([^:[\]]*):([^\]]*)(?:\]|$)/gi, (_, who: string, said: string) => {
    const name = who.trim().toLowerCase(), text = said.trim();
    const full = present.filter((p) => p.name.trim().toLowerCase() === name);
    const found = full.length ? full : present.filter((p) => p.name.trim().split(/\s+/)[0].toLowerCase() === name);
    if (found.length !== 1) error ||= `${name ? `"${who.trim()}"` : "That whisper"} does not name one person in the scene (${present.map((p) => p.name).join(", ")}).`;
    else if (!text) error ||= `The whisper to ${found[0].name} is empty.`;
    else whispers.push({ to: found[0].id, text });
    return " ";
  });
  if (!error && hasWhisperMark(aloud)) error = "Write a whisper as [whisper Name: words].";
  if (error) return { error };
  return { whispers, aloud: aloud.replace(/[ \t]{2,}/g, " ").replace(/ +([.,!?])/g, "$1").replace(/ *\n */g, "\n").trim() };
}
