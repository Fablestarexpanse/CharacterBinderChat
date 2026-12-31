// ─── Episode and reflection writing ───────────────────────────────────────────
// The pipeline behind POST /api/drawer/episode: build the prompt, call the
// model, decode the reply, write the cards and their embeddings. It lives here
// rather than in the route for the same reason extractMemory does — the route
// then only validates its envelope and maps a result onto a status, and the
// pipeline can be exercised without a server.

import { promptTemplate } from "@/lib/server/prompts";
import { getStore } from "@/lib/db";
import { covers, knows } from "@/lib/db/audience";
import { callLLM, parseLLMJson } from "@/lib/llm/callers";
import { embedText, vecToBuffer } from "@/lib/llm/embeddings";
import { episodePrompt, reflectPrompt } from "@/lib/server/episodePrompts";
import { retrieveFactsForPrompt } from "@/lib/server/retrieval";
import type { MemoryTaskRequest } from "@/lib/types";

export interface EpisodeResult {
  ok:    boolean;
  mode:  "episode" | "reflect";
  cards: number[];
  /** Set only when ok is false: the model replied but the reply was unusable. */
  error?: string;
}

/**
 * Write an episode card, or a reflection insight when `mode` is "reflect".
 *
 * A transport failure propagates: the caller distinguishes "the model was
 * unreachable" (502 via upstreamError) from "the model answered with something
 * we could not parse" (ok:false), and only the caller knows how to say so.
 */
export async function writeEpisode(task: MemoryTaskRequest): Promise<EpisodeResult> {
  const prepared = await prepareEpisode(task);
  return prepared.ok ? prepared.apply() : prepared;
}

export async function prepareEpisode(task: MemoryTaskRequest) {
  const {
    chatId, characterId, characterName, personaName, messages,
    providerType, providerBaseUrl, modelId, apiKey,
  } = task;
  const mode = task.mode ?? "episode";
  const store = getStore();
  const userLabel = personaName ?? "the user";
  // A scene belongs to whoever was in it, an understanding to the one who reached it
  const witnesses = (task.participants ?? []).map((p) => p.id);
  const knownTo = witnesses.length && mode === "reflect" ? [characterId, "player"] : witnesses;

  let prompt: string;
  if (mode === "reflect") {
    const facts = retrieveFactsForPrompt(store, chatId, characterId, { limit: 24 });
    const episodes = store.listMemoryCards(chatId)
      .filter((c) => c.tags.includes("episode") && knows(c.knownTo, characterId))
      .slice(0, 10)
      .map((c) => `${c.title}: ${c.content}`);
    prompt = reflectPrompt(facts, episodes, characterName ?? characterId, userLabel, promptTemplate("memory.reflection"));
  } else {
    const conversation = (messages ?? [])
      .slice(-16)
      .map((m) => `${m.speaker ?? (m.role === "user" ? userLabel : characterName)}: ${m.content}`)
      .join("\n\n");
    const entityIds = store.listEntities(chatId).filter((e) => covers(e.knownTo, witnesses.length ? witnesses : [characterId])).map((e) => e.id);
    prompt = episodePrompt(conversation, characterName ?? characterId, userLabel, entityIds, promptTemplate("memory.episode"));
  }

  const rawText = await callLLM({ providerType, providerBaseUrl, modelId, apiKey }, prompt);

  type Card = { title?: string; content?: string; importance?: number; entities?: string[] };
  const parsed = parseLLMJson<(Card & { insights?: Card[] }) | null>(rawText, null);
  const reflection = mode === "reflect";
  // Model output: any field can be any type
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  if (!parsed || (reflection ? !Array.isArray(parsed.insights) : !text(parsed.content))) {
    return { ok: false as const, mode, cards: [], error: reflection ? "unparseable reflection output" : "unparseable episode output" };
  }

  const cards: Array<{ title: string; content: string; tags: string[]; entityIds: string[]; importance: number; vec: Float32Array | null }> = [];
  for (const item of reflection ? parsed.insights ?? [] : [parsed]) {
    const content = text(item?.content), title = text(item?.title);
    if (!content) continue;
    const vec = await embedText(`${title} ${content}`);
    cards.push({
      title: title || (reflection ? "An understanding" : "A scene on the road"),
      content,
      tags: [reflection ? "reflection" : "episode"],
      entityIds: reflection ? [characterId, "player"] : Array.isArray(item.entities) ? item.entities.filter((e) => typeof e === "string") : [],
      importance: typeof item.importance === "number" ? item.importance : reflection ? 0.7 : 0.5,
      vec,
    });
  }
  return { ok: true as const, apply(): EpisodeResult {
    const known = new Set(store.listEntities(chatId).map(e => e.id));
    const ids = cards.map(({ vec, ...card }) => {
      if (!reflection) card.entityIds = card.entityIds.filter(id => known.has(id));
      const id = store.insertMemoryCard(chatId, { ...card, knownTo });
      if (vec) store.setCardEmbedding(chatId, id, vecToBuffer(vec));
      return id;
    });
    return { ok: true, mode, cards: ids };
  } };
}
