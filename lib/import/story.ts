// ─── Starting an imported story ──────────────────────────────────────────────
// After an archive's cards are in the Library (lib/import/archive.ts), its story.json
// (lib/cards/story.ts) is turned into a chat ready to play. Importing the same story
// again opens the chat it made the first time, as long as nothing was said in it yet.

import { useFableStore } from "@/lib/store";
import { useUiStore } from "@/lib/store/ui";
import { resolveStory, type StoryManifest } from "@/lib/cards/story";
import type { Message } from "@/lib/types";

export function startStory(m: StoryManifest): string {
  const store = useFableStore.getState();
  const r = resolveStory(m, store);
  if (r.missing.length) return `The story "${m.name}" was not started: ${r.missing.join(", ")} could not be found in your Library by name (or the name is there twice).`;
  const sameCast = (ids: string[] | undefined, lead: string | undefined) => (r.castIds.length > 1 ? ids?.join() === r.castIds.join() : !ids?.length && lead === r.castIds[0]);
  const untouched = store.chats.find((c) => c.name === m.name && sameCast(c.memberIds, c.characterId) && !c.messages.some((x) => x.role === "user"));
  let id = untouched?.id;
  if (!id) {
    const lorebookIds = r.lorebookIds.length ? r.lorebookIds : undefined;
    if (r.castIds.length === 1) {
      id = store.createChatFromBuilder({ characterId: r.castIds[0], ...(r.personaId ? { personaId: r.personaId } : {}), lorebookIds, scenarioText: m.scenario, firstMessage: m.opening?.text, name: m.name });
    } else {
      if (r.personaId) store.setActivePersona(r.personaId);
      id = store.createGroupChat(r.castIds) ?? undefined;
      if (!id) return `The story "${m.name}" was not started: its group could not be made.`;
      const chatId = id, by = m.opening && r.castIds[m.cast.indexOf(m.opening.by)];
      const personaId = useFableStore.getState().activePersonaId;
      useFableStore.setState((s) => ({ chats: s.chats.map((c) => {
        if (c.id !== chatId) return c;
        const opening: Message[] = by && m.opening ? [{ id: `msg-${Date.now()}-first`, chatId, role: "assistant", content: m.opening.text, characterId: by,
          attendance: { memberIds: r.castIds, personaId }, timestamp: new Date().toISOString() }] : c.messages;
        return { ...c, name: m.name, messages: opening, ...(lorebookIds ? { lorebookIds } : {}), ...(m.scenario ? { scenarioText: m.scenario } : {}), ...(m.secondReply ? { chimeIn: true } : {}) };
      }) }));
    }
  }
  useFableStore.getState().setActiveChatId(id);
  useUiStore.getState().setActiveSection("chats");
  return untouched ? `The story "${m.name}" is already here: its chat is open.` : `The story "${m.name}" is ready: its chat is open.`;
}
