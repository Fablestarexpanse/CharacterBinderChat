import { replyChannel } from "./channel";
import type { Chat, Character, Message } from "@/lib/types";

export function isGroupChat(chat: Chat): boolean {
  return (chat.memberIds?.length ?? 0) >= 2;
}

/**
 * Present (non-absent) member ids of a group chat, [] for 1:1. Pass `characters`
 * where a speaker is being chosen: a deleted member cannot speak, and round-robin
 * would otherwise land on them every time and refuse to continue.
 */
export function presentMemberIds(chat: Chat, characters?: Array<{ id: string }>): string[] {
  if (!chat.memberIds || chat.memberIds.length < 2) return [];
  const absent = new Set(chat.absentIds ?? []);
  return chat.memberIds.filter((id) => !absent.has(id) && (!characters || characters.some((c) => c.id === id)));
}

/** Did this character see or hear a line? Direct chats and lines from before rosters were kept: yes. */
export function heard(m: Message, characterId: string | undefined): boolean {
  return !m.attendance || m.characterId === characterId || (!!characterId && m.attendance.memberIds.includes(characterId));
}

/**
 * The chat as one character knows it. Anything built for a character (history,
 * lore keywords, the recall query, the channel) starts from this, never from
 * `chat.messages`, which is your own view.
 */
export function visibleTo(chat: Chat, characterId: string | undefined): Message[] {
  return isGroupChat(chat) ? chat.messages.filter((m) => heard(m, characterId)) : chat.messages;
}

// ── Texts and calls to one person in a group ──
// A phone line reaches one person, wherever they are. It carries that person as
// its whole roster, so everything above and all of memory treats it as theirs.

/** Spread into addMessage: only this character gets the line. */
export const privateTo = (characterId: string): Pick<Message, "attendance"> =>
  ({ attendance: { memberIds: [characterId], personaId: null } });

/** Who the last thing you said went to, when that was a text or a call to one person. */
export function privateLine(chat: Chat): string | undefined {
  if (!isGroupChat(chat)) return undefined;
  const last = chat.messages.findLast((m) => m.role === "user" && !m.error && !m.imageJobId);
  if (!last?.channel || last.channel === "scene" || (last.callEvent && last.callEvent.kind !== "started")) return undefined;
  const to = last.attendance?.memberIds.length === 1 ? last.attendance.memberIds[0] : undefined;
  // You can text someone who has left the room, not whisper to them
  return last.channel === "whisper" && to && chat.absentIds?.includes(to) ? undefined : to;
}

/** A text, call or whispered line that reached one person, not the room. */
export const isPrivateLine = (m: Message): boolean =>
  !!m.channel && m.channel !== "scene" && m.attendance?.memberIds.length === 1;

/**
 * How a character answers now. `apart`: on the phone (or in whispers) with you alone, because that
 * is where your last line went. Once you have spoken in the room again, an older
 * private text no longer decides, or they would go on texting from across the table.
 */
export function replyMode(chat: Chat, characterId: string | undefined) {
  const apart = !!characterId && privateLine(chat) === characterId;
  const seen = visibleTo(chat, characterId);
  return { apart, channel: replyChannel(apart || !isGroupChat(chat) ? seen : seen.filter((m) => !isPrivateLine(m))) };
}

/**
 * Who your next text goes to in a group: the person picked, else whoever you were
 * already texting. undefined means everyone in the scene.
 */
export function textAudience(chat: Chat, picked?: string): string[] | undefined {
  const to = isGroupChat(chat) ? picked ?? privateLine(chat) : undefined;
  return to ? [to] : undefined;
}

/**
 * Whispers sent just before a reply that was said aloud. That reply's memory
 * window stops at them (another audience), so they are read on their own.
 */
export function whispersBefore(chat: Chat, replyId: string): Message[] {
  const at = chat.messages.findIndex((m) => m.id === replyId);
  if (at < 1 || chat.messages[at].channel === "whisper") return [];
  const start = chat.messages.slice(0, at).findLastIndex((m) => m.role === "assistant") + 1;
  // Two in a row to one person are read together, from the second
  return chat.messages.slice(start, at).filter((m, i, all) => m.role === "user" && m.channel === "whisper" && !m.error &&
    !(all[i + 1]?.channel === "whisper" && all[i + 1].characterId === m.characterId));
}

/** Who was in the scene when a line was added. A private text says otherwise (privateTo). */
export function groupAttendance(chat: Chat, characters: Character[], personaId: string | null) {
  return isGroupChat(chat) ? { memberIds: presentMemberIds(chat, characters), personaId } : undefined;
}

/** A task has one witness list. Never assign it to a different scene or unknown legacy lines. */
export function settledWindow(chat: Chat, messageId: string) {
  const end = chat.messages.findIndex(m => m.id === messageId);
  const reply = chat.messages[end];
  if (!reply || (reply.role !== "assistant" && reply.channel !== "whisper") || reply.error || reply.imageJobId) return null;
  const roster = reply.attendance;
  if (isGroupChat(chat) && !roster) return null;
  // Count the cadence across the chat, but compare audiences only within the
  // bounded tail. A roster change is a boundary even if people later return.
  let exchanges = 0;
  let inScene = true;
  const messages: Message[] = [];
  for (let i = end; i >= 0; i--) {
    const m = chat.messages[i];
    if (m.error || m.imageJobId) continue;
    if (m.role === "assistant") exchanges++;
    if (!inScene || messages.length === 16) continue;
    if (roster && !sameAttendance(roster, m.attendance)) {
      inScene = false;
      continue;
    }
    messages.push(m);
  }
  return { roster, exchanges, messages: messages.reverse() };
}

function sameAttendance(a: NonNullable<Message["attendance"]>, b: Message["attendance"]): boolean {
  return !!b && a.personaId === b.personaId && a.memberIds.length === b.memberIds.length &&
    a.memberIds.every((id, i) => id === b.memberIds[i]);
}
