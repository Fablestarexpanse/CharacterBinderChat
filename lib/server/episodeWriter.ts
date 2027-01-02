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
import { episodePrompt, journalPrompt, reflectPrompt } from "@/lib/server/episodePrompts";
import { JOURNAL, copiedShare, entryFrom, journalTitle } from "@/lib/chat/journal";
import { retrieveFactsForPrompt } from "@/lib/server/retrieval";
import type { MemoryTaskRequest } from "@/lib/types";

export interface EpisodeResult {
  ok:    boolean;
  mode:  "episode" | "reflect" | "journal";
  /** mode "journal": the entry as kept */
  content?: string;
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

  // A journal entry: one day's lines in, plain text out, a card only the writer knows.
  // A day already written is refused before any model is asked: an entry is never redone.
  if (mode === "journal") {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(task.day ?? "") ? task.day! : "";
    if (!day) return { ok: false as const, mode, cards: [], error: "a journal entry needs its day" };
    const title = journalTitle(day);
    if (store.listMemoryCards(chatId).some((c) => c.tags.includes("journal") && c.title === title && knows(c.knownTo, characterId))) {
      return { ok: false as const, mode, cards: [], error: "that day is already written" };
    }
    const conversation = (messages ?? []).map((m) => `${m.speaker ?? (m.role === "user" ? userLabel : characterName)}: ${m.content}`).join("\n\n");
    const ask = journalPrompt(conversation, characterName ?? characterId, userLabel, task.characterAnchor ?? "", day, promptTemplate("memory.journal"));
    const said = (messages ?? []).map((m) => m.content);
    let content = "";
    // Small models hand the lines back as the entry. Once more with that said, then no entry: none is better than a transcript
    for (const again of ["", "\n\nYour last try repeated the lines word for word. Write it again as a memory in your own words, with no quoted speech."]) {
      const answer = parseLLMJson<{ happened?: unknown; felt?: unknown } | null>(await callLLM({ providerType, providerBaseUrl, modelId, apiKey }, ask + again), null);
      content = entryFrom(answer?.happened, answer?.felt);
      if (content.length >= 20 && copiedShare(content, said) <= JOURNAL.copied) break;
    }
    if (content.length >= 20 && copiedShare(content, said) > JOURNAL.copied) return { ok: false as const, mode, cards: [], error: "the entry only repeated the lines, so none was kept" };
    if (content.length < 20) return { ok: false as const, mode, cards: [], error: "no entry was written" };
    const vec = await embedText(content);
    return { ok: true as const, apply(): EpisodeResult {
      const id = store.insertMemoryCard(chatId, { title, content, tags: ["journal"], entityIds: [characterId], importance: 0.5, knownTo: [characterId] });
      if (vec) store.setCardEmbedding(chatId, id, vecToBuffer(vec));
      return { ok: true, mode, cards: [id], content };
    } };
  }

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
