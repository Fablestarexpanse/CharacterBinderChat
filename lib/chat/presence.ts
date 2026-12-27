import { getJson } from "@/lib/api/client";
import { useFableStore } from "@/lib/store";
import { isGroupChat } from "./attendance";
import type { Chat, Message } from "@/lib/types";

/** Texts, calls and whispers already say who they were for. Only what was said in the room can be corrected. */
export const canCorrect = (m: Message) => !m.error && !m.imageJobId && !m.callEvent && (m.channel ?? "scene") === "scene";

/** Who had a line, in the group's own order. Unrecorded means everyone. */
export const whoHad = (chat: Chat, m: Message): string[] =>
  (chat.memberIds ?? []).filter((id) => !m.attendance || m.characterId === id || m.attendance.memberIds.includes(id));

/** Neighbouring lines the same people had, as one stretch. */
export function stretches(chat: Chat): Array<{ who: string[]; lines: Message[] }> {
  const out: Array<{ who: string[]; lines: Message[] }> = [];
  for (const m of chat.messages.filter((x) => canCorrect(x) && x.content.trim())) {
    const who = whoHad(chat, m), last = out.at(-1);
    if (last && last.who.join() === who.join()) last.lines.push(m); else out.push({ who, lines: [m] });
  }
  return out;
}

/**
 * Say who was there for these lines. Memory first: if that fails nothing has
 * changed, and pressing it again does the whole job. Whoever speaks a line
 * cannot be taken off it. Returns how many memories changed hands.
 */
export async function correctAttendance(chatId: string, messageIds: string[], memberIds: string[]): Promise<number> {
  const { chats, activePersonaId, isGenerating, isExtracting, bumpExtraction } = useFableStore.getState();
  const chat = chats.find((c) => c.id === chatId);
  if (!chat || !isGroupChat(chat)) return 0;
  if (isGenerating || isExtracting) throw new Error("A reply or its memory is still being written. Try again in a moment.");
  const picked = new Set(messageIds);
  const lines = chat.messages.filter((m) => picked.has(m.id) && canCorrect(m)).map((m) => ({
    id: m.id, was: m.attendance?.memberIds ?? null,
    now: chat.memberIds!.filter((id) => memberIds.includes(id) || id === m.characterId),
  })).filter((l) => l.now.join() !== (l.was ?? []).join());
  if (!lines.length) return 0;
  const { memories } = await getJson<{ memories: number }>("/api/drawer/presence", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chatId, lines }),
  });
  const now = new Map(lines.map((l) => [l.id, l.now]));
  useFableStore.setState((s) => ({ chats: s.chats.map((c) => c.id !== chatId ? c : { ...c, messages: c.messages.map((m) =>
    now.has(m.id) ? { ...m, attendance: { personaId: m.attendance ? m.attendance.personaId : activePersonaId, memberIds: now.get(m.id)! } } : m) }) }));
  bumpExtraction();
  return memories;
}
