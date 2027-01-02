// ─── A model for each character ──────────────────────────────────────────────
// In a group a member may answer with a model of their own (chat.memberModels,
// chosen in the inspector's Character tab), so two characters do not sound alike.
// Everything that sends a character's reply reads the model through modelFor;
// memory, the narrator and pictures stay on the chat's model. Pure.

import type { Chat, ProviderId } from "@/lib/types";

export interface SpeakerModel { providerId: ProviderId; modelId: string }

/** The chat's own model: what a member with none of their own answers with */
export const chatModel = (chat: Pick<Chat, "providerId" | "modelId">): SpeakerModel =>
  ({ providerId: chat.providerId ?? "ollama", modelId: chat.modelId ?? "llama3.2:latest" });

/** The model this character answers with in this chat */
export function modelFor(chat: Pick<Chat, "providerId" | "modelId" | "memberModels">, characterId: string | undefined): SpeakerModel {
  const own = characterId ? chat.memberModels?.[characterId] : undefined;
  return own?.modelId ? own : chatModel(chat);
}

const isLocal = (m: SpeakerModel) => m.providerId !== "openrouter";

/**
 * The different models on this computer the chat's members answer with. More than
 * one means each change of speaker may make Ollama or LM Studio unload one model
 * to load the other, which takes as long as loading it the first time.
 */
export function localModelsOf(chat: Pick<Chat, "providerId" | "modelId" | "memberModels" | "memberIds" | "characterId">): string[] {
  const ids = chat.memberIds?.length ? chat.memberIds : chat.characterId ? [chat.characterId] : [];
  return [...new Set(ids.map((id) => modelFor(chat, id)).filter(isLocal).map((m) => m.modelId))];
}

/** memberModels with one member's choice set or (null) taken away; undefined when nobody has one left */
export function withMemberModel(models: Chat["memberModels"], characterId: string, model: SpeakerModel | null): Chat["memberModels"] {
  const next = { ...(models ?? {}) };
  if (model) next[characterId] = { providerId: model.providerId, modelId: model.modelId }; else delete next[characterId];
  return Object.keys(next).length ? next : undefined;
}
