// ─── Linked chats: memory across chats, read and never copied ────────────────
// Memory belongs to a chat. A chat may name other chats (`chat.linkedChatIds`,
// chosen by hand in the inspector) and a character who is in both is then shown a
// few of that chat's facts and scenes, under a heading that says they are from
// another conversation. Nothing is written anywhere: unlinking removes it at once,
// and undo, branches and Clear chat in either chat stay correct. Pure and client-safe.

import type { Chat } from "@/lib/types";

type C = Pick<Chat, "id" | "name" | "characterId" | "memberIds" | "linkedChatIds">;

/** How many linked chats one reply reads, and how much of each */
// Measured with tests/memory-eval/linked.mjs: scenes carry most of it, and past 8 facts little more arrives
export const LINKS = { chats: 3, facts: 8, scenes: 2 };

/** Is this character in that chat? */
export const inChat = (chat: Pick<Chat, "characterId" | "memberIds">, characterId: string): boolean =>
  chat.memberIds?.length ? chat.memberIds.includes(characterId) : chat.characterId === characterId;

/** Everyone in a chat */
const cast = (chat: Pick<Chat, "characterId" | "memberIds">): string[] => (chat.memberIds?.length ? chat.memberIds : chat.characterId ? [chat.characterId] : []);

/** Chats that could be linked to this one: any other chat that shares somebody with it */
export const linkable = <T extends C>(chat: C, chats: T[]): T[] =>
  chats.filter((c) => c.id !== chat.id && cast(chat).some((id) => inChat(c, id)));

/** The linked chats this character reads from: still there, and they are in them. */
export function linkedFor<T extends C>(chat: C, chats: T[], characterId: string | undefined): T[] {
  if (!characterId) return [];
  return (chat.linkedChatIds ?? []).map((id) => chats.find((c) => c.id === id))
    .filter((c): c is T => !!c && c.id !== chat.id && inChat(c, characterId)).slice(0, LINKS.chats);
}

/** Take a deleted chat out of every list that names it. Same array back when nothing named it. */
export function withoutLinksTo<T extends C>(chats: T[], goneId: string): T[] {
  if (!chats.some((c) => c.linkedChatIds?.includes(goneId))) return chats;
  return chats.map((c) => {
    if (!c.linkedChatIds?.includes(goneId)) return c;
    const left = c.linkedChatIds.filter((id) => id !== goneId);
    return { ...c, linkedChatIds: left.length ? left : undefined };
  });
}

export interface Elsewhere { name: string; facts: string[]; scenes: string[] }

/** The block a character reads. "" when the linked chats hold nothing for them. */
export function elsewhereBlock(from: Elsewhere[]): string {
  const parts = from.filter((e) => e.facts.length + e.scenes.length > 0).map((e) =>
    `From "${e.name.replace(/"/g, "'")}":\n${[...e.scenes, ...e.facts].map((l) => `  - ${l}`).join("\n")}`);
  return parts.length
    ? `[From Your Other Conversations]\nThese happened at other times, in other conversations, not in this scene. You remember them; bring them up only when they fit, and never as something that is happening now:\n${parts.join("\n")}`
    : "";
}
