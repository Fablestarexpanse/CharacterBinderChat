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

/** A scene roster records attendance only. It cannot establish private text recipients. */
export function groupAttendance(chat: Chat, characters: Character[], personaId: string | null) {
  return isGroupChat(chat) ? { memberIds: presentMemberIds(chat, characters), personaId } : undefined;
}

/** A task has one witness list. Never assign it to a different scene or unknown legacy lines. */
export function settledWindow(chat: Chat, messageId: string) {
  const end = chat.messages.findIndex(m => m.id === messageId);
  const reply = chat.messages[end];
  if (!reply || reply.role !== "assistant" || reply.error || reply.imageJobId) return null;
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
