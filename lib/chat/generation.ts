// ─── Generation ───────────────────────────────────────────────────────────────
// Shared client-side generation pipeline, extracted from ChatInput so the
// header (Regenerate) and message rows can trigger it too. One generation at
// a time; isGenerating lives in the store so every component sees it, while
// the AbortController stays module-local (not serialisable).

import { JOURNAL, dayOf, journalDue, linesOfDay } from "./journal";
import { modelFor } from "./speakerModel";
import { cleanChannelReply, dropOwnName, hasHistoryContent, historyContent, justPickedUp, memoryContent } from "@/lib/chat/channel";
import { clientPromptTemplate } from "@/lib/chat/promptOverrides";
import { contactSettings, startPhoto, takePhotoMarkers } from "@/lib/chat/photos";
import { clockPhrase, dropTimeMark, gapMarks, gapSince } from "@/lib/chat/timeGap";
import { mayOfferPhotos, mayOfferVoiceNotes } from "@/lib/media/contact";
import { startVoiceNote, takeVoiceNote } from "@/lib/chat/voiceNotes";
import { renderTemplate } from "@/lib/prompts/render";
import { useFableStore } from "@/lib/store";
import { getJson } from "@/lib/api/client";
import { createChatProvider, resolveRouteCredentials } from "@/lib/providers/factory";
import { buildPromptParts, estimateTokens, feelingsToShow, withNotes, wornOut, type SystemPromptInput } from "./promptBuilder";
import { matchLoreEntries, booksForChat } from "./lorebook";
import { resolveGeneration } from "./settings";
import { contextSizeFor, fitHistoryToBudget, replyRoom } from "./tokenBudget";
import { RECALL, recallLines, recalledBlock } from "./recall";
import { DICE, hasRolled } from "./dice";
import { useGameSettings } from "@/lib/store/gameSettings";
import { WORLD, worldNow } from "./worldEvents";
import { linkedFor } from "./linkedChats";
import { cleanNarration, narratorLine, sceneLines, transcript } from "./narrator";
import { expandMacros } from "@/lib/cards/tavern";
import { DEFAULT_GENERATION_PARAMS } from "@/lib/providers/params";
import { LMStudioProvider } from "@/lib/providers/lmstudio";
import { OpenRouterProvider } from "@/lib/providers/openrouter";
import { CutShort, THOUGHT_ONLY, withoutThinking } from "@/lib/providers/streamError";
import { recordSentPrompt } from "./sentPrompts";
import { heard, isGroupChat, isPrivateLine, presentMemberIds, privateLine, privateTo, replyMode, settledWindow, visibleTo, whispersBefore } from "./attendance";
import { notThere } from "@/lib/db/audience";
import { createGate } from "./extractionGate";
import { speakerIsMissing } from "./references";
import { alsoSpokenTo, carriesOnWith, spokenTo } from "./speaker";
import { useUiStore } from "@/lib/store/ui";
import { hoursText } from "@/lib/outreach/rules";
import { useMemorySettings } from "@/lib/store/memorySettings";
import { readAloudIfOn, voiceReady } from "@/lib/chat/speech";
import type { Chat, Character, Message, MessageRole, MemoryTaskRequest, MemorySource } from "@/lib/types";
import type { CoreMemoryGetResponse } from "@/lib/api/dto";

let abortController: AbortController | null = null;

// How many extractions are in flight. A turn can start one while the previous
// is still running (long histories, a slow local model), and a plain boolean
// meant the first to finish cleared the spinner for both.
let extractionsInFlight = 0;

/** Stop was pressed since the last line was sent: no second reply either. */
let stopped = false;

export function stopGeneration(): void {
  stopped = true;
  abortController?.abort();
}

// ─── Core Memory fetcher ──────────────────────────────────────────────────────

/** What the route returns when there is nothing to return. */
const EMPTY_REPLY = "The model sent back an empty reply.";

const NO_MEMORY: CoreMemoryGetResponse = {
  coreMemory: null, version: 0, updatedAt: 0,
  knownFacts: [], episodes: [], insights: [], sharedLanguage: [], feelings: [],
};

/**
 * What memory is searched for: the last few lines, oldest first, in at most `max` characters
 * (it travels in the address). The newest line gets its room first. A line too long for what
 * is left keeps its beginning and its end, where people put what they are asking.
 */
export function searchText(lines: string[], max = 600): string {
  const kept: string[] = [];
  let room = max;
  for (const line of lines.toReversed()) {
    const chars = [...line.trim()]; // whole characters: half an emoji cannot be put in an address
    if (!chars.length) continue;
    if (room < 20) break;
    const half = Math.floor((room - 3) / 2);
    const text = chars.length <= room ? chars : [...chars.slice(0, half), " … ", ...chars.slice(-half)];
    kept.unshift(text.join(""));
    room -= text.length + 1;
  }
  return kept.join(" ");
}

async function fetchCoreMemory(
  chatId:        string,
  characterId:   string,
  characterName: string,
  context = "",
  linked: string[] = []
): Promise<CoreMemoryGetResponse> {
  try {
    // Context lets retrieval rank facts by relevance to what's being discussed.
    const ctxParam = context ? `&context=${encodeURIComponent(context)}` : "";
    const data = await getJson<CoreMemoryGetResponse>(
      `/api/chat/core-memory?chatId=${encodeURIComponent(chatId)}&characterId=${encodeURIComponent(characterId)}&name=${encodeURIComponent(characterName)}${ctxParam}${linked.length ? `&linked=${linked.map(encodeURIComponent).join(",")}` : ""}`
    );
    // The ?? [] guards stay: this is JSON off the wire that nothing validates.
    return {
      ...data,
      knownFacts: data.knownFacts ?? [],
      episodes:   data.episodes ?? [],
      insights:   data.insights ?? [],
      sharedLanguage: data.sharedLanguage ?? [],
      feelings:   data.feelings ?? [],
    };
  } catch (e) {
    return degraded(e instanceof Error ? e.message : String(e));
  }
}

/**
 * Generate without memory rather than not at all — but say so.
 *
 * Silently returning empties made a broken memory API look exactly like a
 * brand-new character: the reply comes back fluent, remembering nothing, and
 * nothing anywhere says why. The inspector already surfaces
 * `lastExtractionError`, so the failure lands where a user would look.
 */
function degraded(reason: string): CoreMemoryGetResponse {
  console.warn("[core-memory] fetch failed, generating without memory:", reason);
  useFableStore.getState().setLastExtractionError(`memory could not be loaded — ${reason}`);
  return NO_MEMORY;
}

// ─── Group helpers ────────────────────────────────────────────────────────────

export { presentMemberIds } from "./attendance";

/**
 * Who speaks next in a group when the user didn't choose: whoever the last user
 * line is spoken to, else whoever it carries on with, else the next in turn
 * (rules in speaker.ts).
 */
function pickSpeaker(chat: Chat, characters: Character[], present: string[]): string {
  const at = chat.messages.findLastIndex((m) => m.role === "user" && !m.error);
  const line = chat.messages[at]?.content ?? "";
  const spoke = (m: Message) => m.role === "assistant" && !!m.characterId && present.includes(m.characterId);
  const from = present.indexOf(chat.messages.findLast(spoke)?.characterId ?? "");
  const order = present.map((_, i) => present[(Math.max(from, 0) + i) % present.length]); // last speaker first
  const people = present.map((id) => ({ id, name: characters.find((c) => c.id === id)?.name ?? "" }));

  const to = spokenTo(line, people, order);
  if (to) return to;
  // Once somebody has answered the line, it no longer holds the floor for anyone
  if (!chat.messages.slice(at + 1).some(spoke)) {
    const aloud = chat.messages.slice(0, Math.max(at, 0))
      .filter((m) => spoke(m) && !m.error && !m.imageJobId && !isPrivateLine(m) && hasHistoryContent(m))
      .map((m) => ({ who: m.characterId!, text: m.content }));
    const on = carriesOnWith(line, aloud);
    if (on) return on;
  }
  return present[(from + 1) % present.length];
}

/** Who would answer next, for a prompt preview. Same rule generation uses. */
export function nextSpeakerId(chat: Chat, characters: Character[], requested?: string): string | undefined {
  if (!isGroupChat(chat)) return chat.characterId;
  // Your last line was a text or call to one person: they answer it, in the room or not
  const reached = privateLine(chat);
  if (reached && (!requested || requested === reached) && chat.memberIds?.includes(reached) &&
      characters.some((c) => c.id === reached)) return reached;
  const present = presentMemberIds(chat, characters);
  if (requested && present.includes(requested)) return requested;
  return present.length <= 1 ? present[0] : pickSpeaker(chat, characters, present);
}

// ─── Prompt assembly ──────────────────────────────────────────────────────────
// Everything between "the chat as it stands" and "the exact messages the model
// receives". Lives apart from generateAssistantReply so Peek Prompt can run the
// SAME path for a live preview — a preview built by separate code would drift
// from what is really sent, which defeats its purpose.

export interface AssembledPrompt {
  /** What goes to the provider: who they are, the fitted history, and the notes in front of the newest line. */
  history:     Array<{ role: MessageRole; content: string }>;
  /** Who they are and the notes, in one piece, to look through */
  systemPrompt: string;
  params:      ReturnType<typeof resolveGeneration>["params"];
  fit:         ReturnType<typeof fitHistoryToBudget>;
  prefill:     string;
  providerId:  string;
  modelId:     string;
  speakerName: string | null;
  coreMemory:  CoreMemoryGetResponse["coreMemory"];
  knownFacts:  CoreMemoryGetResponse["knownFacts"];
  episodes:    CoreMemoryGetResponse["episodes"];
  insights:    CoreMemoryGetResponse["insights"];
  sharedLanguage: CoreMemoryGetResponse["sharedLanguage"];
  lore:        ReturnType<typeof matchLoreEntries>;
  /** Old lines shown again, word for word (lib/chat/recall.ts) */
  recalled:    string[];
}

/** A message the character sends on their own (lib/outreach/runner.ts decides when) */
export interface OutreachRequest { trigger: string; reason: string; silence: string; userNote?: string; /** A call they made and you answered (default: a text) */ channel?: "text" | "call" }

export async function assemblePrompt(chatId: string, speakerCharId: string | undefined, outreach?: OutreachRequest): Promise<AssembledPrompt | null> {
  const store = useFableStore.getState();
  const chat = store.chats.find((c) => c.id === chatId);
  if (!chat) return null;
  const present = presentMemberIds(chat, store.characters);
  const isGroup = isGroupChat(chat);
  const character = store.characters.find((c) => c.id === speakerCharId);
  // A group member may answer with a model of their own (lib/chat/speakerModel.ts)
  const { providerId, modelId } = modelFor(chat, speakerCharId);

  // Only what this character saw or heard. Taken before any window below is cut,
  // so a scene they missed reaches neither the prompt nor what is searched for it.
  const seen = visibleTo(chat, character?.id);

  // ── Fetch Core Memory (Drawer 1) + Drawer 2 known facts ────────────────
  // The last few turns act as the relevance signal for fact retrieval
  const recentLines = seen.slice(-3).map((m) => m.content);
  const recentText = recentLines.join(" ");
  // Chats linked to this one that this character is also in: read there, never copied here
  const links = linkedFor(chat, store.chats, character?.id);
  const { coreMemory, knownFacts, episodes, insights, sharedLanguage, feelings, elsewhere: fromLinks } = character
    ? await fetchCoreMemory(chatId, character.id, character.name, searchText(recentLines), links.map((c) => c.id))
    : NO_MEMORY;
  const elsewhere = links.map((c) => ({ name: c.name, ...(fromLinks?.find((e) => e.chatId === c.id) ?? { facts: [], scenes: [] }) }));

  // ── Build message history within the model's token budget ──────────────
  const persona = store.personas.find((p) => p.id === store.activePersonaId) ?? null;
  // Preset + global instructions + per-chat overrides, collapsed once.
  // NOTE: none of this may be forwarded to the extraction routes — they run
  // format:"json" on backend defaults, and a roleplay temperature or a
  // jailbreak prompt would break structured extraction.
  const resolved = resolveGeneration(chat, store);
  // Lorebook entries fire on keywords in the recent turns — a wider window
  // than fact retrieval so lore doesn't flicker out one exchange after its
  // subject was raised.
  const loreScanText = seen.slice(-6).map((m) => m.content).join("\n");
  const lore = matchLoreEntries(booksForChat(store.lorebooks, chat), loreScanText);
  // A chat-builder scenario snapshot overrides the character sheet's own
  const promptCharacter = character && chat.scenarioText
    ? { ...character, scenario: chat.scenarioText }
    : character;
  const { contextSize, maxTokens } = resolved.params;
  const known = providerId === "openrouter" && !contextSize
    ? await new OpenRouterProvider(store.providerSettings.openrouter.apiKey).contextLength(modelId)
    : providerId === "lmstudio" ? await new LMStudioProvider(store.providerSettings.lmstudio.baseUrl).contextLength(modelId) : undefined;
  const window = contextSizeFor(providerId, modelId, contextSize, known);
  const reserve = replyRoom(maxTokens ?? DEFAULT_GENERATION_PARAMS.maxTokens, window, resolved.params.thinking);
  // Texts and calls by the real clock (Settings → Contact): the time is read here, in code
  const contact = await contactSettings();
  const timed = contact.enabled && contact.realTime && !!character
    && (outreach ? outreach.channel ?? "text" : replyMode(chat, character.id).channel) !== "scene";
  const timeNow = Date.now();
  const said = seen.filter((m) => hasHistoryContent(m) && !m.imageJobId && !m.error);
  const marks = timed ? gapMarks(said) : new Map<string, string>();
  const build = (less: Partial<SystemPromptInput>) => buildPromptParts({
    character: promptCharacter,
    // The story clock was written from older lines: on the phone the real one stands in its place
    coreMemory: timed && coreMemory ? { ...coreMemory, story_time: clockPhrase(timeNow) } : coreMemory,
    recent: recentText, persona,
    knownFacts, episodes, insights, lore, sharedLanguage, elsewhere,
    feelings: feelingsToShow(feelings, present.filter((id) => id !== character?.id)
      .map((id) => store.characters.find((c) => c.id === id)?.name ?? ""), recentText),
    globalPrompt:   resolved.globalPrompt,
    customPrompt:   resolved.customPrompt,
    forbiddenWords: resolved.forbiddenWords,
    ...less,
  });
  // Half of what is left after the reply is the conversation's. In a small window memory took
  // it all, and a character could not see their own last line. The least needed goes first.
  const parts = [{}, { episodes: [], insights: [], elsewhere: [] }, { episodes: [], insights: [], elsewhere: [], sharedLanguage: [], knownFacts: knownFacts.slice(0, 10) }].map(build)
    .find((p, i) => i === 2 || estimateTokens(p.card) + estimateTokens(p.now) <= (window - reserve) / 2)!;
  let notes = parts.now;

  // ── Group scene block ───────────────────────────────────────────────────
  // The speaker needs to know who else is in the room, and that other
  // characters' lines in the history are not theirs to continue.
  // Photos: only for a character you allowed, while Contact & media is on.
  // Otherwise the model is never told it could send one.
  if (character && mayOfferPhotos(await contactSettings(), character)) {
    notes += "\n\n" + renderTemplate(await clientPromptTemplate("chat.photo-offer"), {
      character_name: character.name, user_label: persona?.name ?? "User",
    });
  }
  // Voice notes: the same two switches, a voice to say them in, and voice set up
  if (character && mayOfferVoiceNotes(await contactSettings(), character) && await voiceReady()) {
    notes += "\n\n" + renderTemplate(await clientPromptTemplate("chat.voice-note-offer"), {
      character_name: character.name, user_label: persona?.name ?? "User",
    });
  }

  // Answering a text, or talking on a call: say so, in the user's editable words (Settings → Prompts)
  const { apart, channel } = replyMode(chat, character?.id);
  const way = outreach ? outreach.channel ?? "text" : channel;
  if (way !== "scene" && character) {
    const how = { text: "chat.text-message", call: "chat.phone-call", whisper: "chat.whisper" } as const;
    notes += "\n\n" + renderTemplate(await clientPromptTemplate(how[way]), {
      character_name: character.name, user_label: persona?.name ?? "User",
    });
    // You rang and nothing has been said on the call yet: the history ends with their own last
    // line, and told nothing more a model says that line again down the phone.
    if (way === "call" && !outreach && justPickedUp(chat)) {
      notes += "\n\n" + renderTemplate(await clientPromptTemplate("chat.call-pickup"), {
        character_name: character.name, user_label: persona?.name ?? "User",
      });
    }
  }

  if (isGroup && character) {
    const othersHere = present
      .filter((id) => id !== character.id)
      .map((id) => store.characters.find((c) => c.id === id))
      .filter((c): c is Character => !!c);
    const away = (chat.absentIds ?? [])
      .map((id) => store.characters.find((c) => c.id === id)?.name)
      .filter(Boolean);
    notes +=
      // On the phone with you alone, they are not in the room with the others
      (apart ? `\n\n[Scene]\nThis is between ${character.name} and ${persona?.name ?? "User"} alone. Nobody else can see or hear it.` +
        (way === "whisper" ? ` Also in the room, out of earshot: ${othersHere.map((c) => c.name).join(", ") || "nobody"}.` : "") :
      `\n\n[Scene]\nThis is a group scene. Also present:\n` +
      othersHere.map((c) => `  - ${c.name}: ${expandMacros(c.description, { char: c.name, user: persona?.name ?? "User" }).slice(0, 160)}`).join("\n") +
      (away.length ? `\nNot currently present (do not have them act): ${away.join(", ")}` : "") +
      // Without this a whispered secret is said across the table two times in five
      (seen.some(isPrivateLine) && othersHere.length ? `\nEveryone here hears what ${character.name} says now. What passed only between ${character.name} and ${persona?.name ?? "User"} is still a secret from ${othersHere.map((c) => c.name).join(" and ")}: naming it, or hinting at it, gives it away.` : "")) +
      `\nA line or memory marked as "(… was not there)" is something that person did not hear. As far as ${character.name} knows, ` +
      `they still don't know it, unless a later line tells them. Unmarked lines were said in front of everyone here.` +
      `\nOther characters' lines appear in the conversation prefixed with their name. ` +
      `Speak and act ONLY as ${character.name} — never write dialogue or actions for anyone else.`;
  }

  // A roll made by the app (lib/chat/dice.ts) is final: models otherwise let a confident line succeed
  if (DICE.note && useGameSettings.getState().diceNote && character && hasRolled(seen.findLast((m) => m.role === "user" && !m.error)?.content ?? "")) {
    notes += "\n\n" + renderTemplate(await clientPromptTemplate("chat.dice"), { character_name: character.name, user_label: persona?.name ?? "User" });
  }

  // World events (lib/chat/worldEvents.ts): read from the lines this character saw
  const world = WORLD.note && character ? worldNow(seen) : { active: [], over: [] };
  if (world.active.length) {
    notes += "\n\n" + renderTemplate(await clientPromptTemplate("chat.event-now"), { character_name: character!.name,
      events: world.active.map((e) => `- ${e.text} (${e.since === 0 ? "it has just begun" : "still going on"})`).join("\n") });
  }
  if (world.over.length) {
    notes += "\n\n" + renderTemplate(await clientPromptTemplate("chat.event-over"), { character_name: character!.name, events: world.over.map((e) => `- ${e.text}`).join("\n") });
  }

  if (timed && character) {
    const gap = outreach ? gapSince(said, timeNow) : marks.get(said.at(-1)?.id ?? "") ?? null;
    notes += "\n\n" + renderTemplate(await clientPromptTemplate("chat.time-passed"), {
      character_name: character.name, user_label: persona?.name ?? "User", now: clockPhrase(timeNow),
      gap: gap ? ` The message before this one was a while ago: this is ${gap}. Both of them lived through the time in between, so do not carry on as if it were the same moment.` : "",
    });
  }
  const worn = wornOut(seen.filter((m) => m.role === "assistant" && !m.error && (!m.characterId || m.characterId === character?.id)).map((m) => m.content));
  if (worn.length) {
    notes += "\n\nLines you have already used more than once. Do not say or do them again, in these words or close to them:\n" + worn.map((w) => `  - ${w}`).join("\n");
  }

  // Failure notices (m.error) are UI artifacts, not dialogue — sending them
  // back to the model taught it to roleplay error messages.
  // In groups, only the speaker's own lines are assistant turns; everyone
  // else (player and other characters) arrives as named user turns.
  const speakerLabel = (m: { role: string; characterId?: string }) =>
    m.role === "user"
      ? persona?.name ?? "User"
      : store.characters.find((c) => c.id === m.characterId)?.name ?? "Narrator";
  // Texts are marked "(by text)" and attachments described ("[sent a photo: …]"),
  // so the model knows how each line arrived and what was shown.
  const fullHistory: Array<{ role: MessageRole; content: string }> = said
    .map((m) => {
      const mark = marks.get(m.id);
      const plain = mark ? `[${mark}] ${historyContent(m)}` : historyContent(m);
      if (!isGroup) return { role: m.role as MessageRole, content: plain };
      // Say so when nobody else saw it, or they bring it up in front of the others
      const content = isPrivateLine(m) ? plain.replace(/\((by text|on the phone|whispered)\)/, "($1, only between you two)") : plain;
      const own = m.role === "assistant" && m.characterId === character?.id;
      const missed = isPrivateLine(m) ? "" : notThere((chat.memberIds ?? []).filter((id) => !heard(m, id))
        .map((id) => store.characters.find((c) => c.id === id)?.name).filter((n): n is string => !!n));
      return own
        ? { role: "assistant" as MessageRole, content }
        : { role: "user" as MessageRole, content: m.narrator || m.worldEvent ? content : `${speakerLabel(m)}:${missed} ${content}` };
    });
  // Someone asked to speak right after a scene they missed would answer an old
  // line as if it had just been said. A private text is not mentioned at all.
  const latest = chat.messages.findLast((m) => hasHistoryContent(m) && !m.imageJobId && !m.error && !isPrivateLine(m));
  if (isGroup && character && !apart && latest && !heard(latest, character.id)) {
    fullHistory.push({ role: "user", content: renderTemplate(await clientPromptTemplate("chat.missed-scene"), {
      character_name: character.name, user_label: persona?.name ?? "User",
    }) });
  }
  // ── Prefill ─────────────────────────────────────────────────────────────
  // A trailing assistant turn is how every backend here expresses "continue
  // from this" — the reply comes back as the continuation, not a fresh turn.
  // It goes in BEFORE the fit so it counts against the budget, and the fit's
  // "newest is always kept" rule then protects it from being trimmed.
  // Reaching out: the last turn says why they are writing now (editable: Settings → Prompts)
  if (outreach && character) {
    fullHistory.push({ role: "user", content: renderTemplate(await clientPromptTemplate(outreach.channel === "call" ? "chat.call-outreach" : "chat.outreach"), {
      character_name: character.name, user_label: persona?.name ?? "User",
      silence: outreach.silence, reason: outreach.reason,
      user_note: outreach.userNote ? ` (they said: ${outreach.userNote})` : "",
    }) });
  }
  const prefill = expandMacros(resolved.prefill, { char: character?.name ?? "Assistant", user: persona?.name ?? "User" });
  if (prefill) fullHistory.push({ role: "assistant", content: prefill });

  let systemPrompt = [parts.card, notes].filter(Boolean).join("\n\n");
  let fit = fitHistoryToBudget(systemPrompt, fullHistory, window, reserve, prefill ? 2 : 1);
  // Story recall: the old lines the newest ones are about, in the words used then.
  // Only lines this character heard (fullHistory is built from `seen`) that have left the window.
  let recalled: string[] = [];
  if (RECALL.on && fit.dropped > 0) {
    const old = fullHistory.slice(0, fit.dropped).map((m) => {
      const named = isGroup && m.role === "user" ? m.content.match(/^([^:\n]{1,80}): ([\s\S]*)$/) : null;
      return named ? { who: named[1], text: named[2] }
        : { who: m.role === "user" ? persona?.name ?? "User" : character?.name ?? "Narrator", text: m.content };
    });
    const found = recallLines(old, recentLines, RECALL);
    const block = recalledBlock(found);
    if (block) {
      recalled = found.map((l) => `${l.who}: ${l.text}`);
      notes += "\n\n" + block;
      systemPrompt = [parts.card, notes].filter(Boolean).join("\n\n");
      fit = fitHistoryToBudget(systemPrompt, fullHistory, window, reserve, prefill ? 2 : 1);
    }
  }
  if (fit.dropped > 0) {
    console.info(`[chat] context window: dropped ${fit.dropped} oldest message(s) to fit`);
  }
  const history: Array<{ role: MessageRole; content: string }> = [
    // With no line of yours to carry the notes, they stay up here
    { role: "system", content: fit.messages.some((m) => m.role === "user") ? parts.card : systemPrompt },
    ...withNotes(fit.messages, notes, character?.name ?? "you"),
  ];

  return {
    history, systemPrompt, params: { ...resolved.params, contextSize: fit.contextMax }, fit, prefill, providerId, modelId,
    speakerName: character?.name ?? null,
    coreMemory, knownFacts, episodes, insights, sharedLanguage, lore, recalled,
  };
}

// ─── Generate a reply to the chat's current history ──────────────────────────

/**
 * Write the next reply. Resolves true when a reply was written, false when
 * nothing was (a reply already being written, stopped before the first word,
 * a failure), so callers like reaching out only announce what exists.
 */
export async function generateAssistantReply(chatId: string, speakerId?: string, outreach?: OutreachRequest): Promise<boolean> {
  const store = useFableStore.getState();
  if (store.isGenerating) return false;

  const chat = store.chats.find((c) => c.id === chatId);
  if (!chat) return false;
  const speakerCharId = nextSpeakerId(chat, store.characters, speakerId);
  if (isGroupChat(chat) && !speakerCharId) {
    store.addMessage(chatId, { chatId, role: "assistant", error: true, content: "No group member is present to reply." });
    return false;
  }
  const character  = store.characters.find((c) => c.id === speakerCharId);
  // A group member may answer with a model of their own (lib/chat/speakerModel.ts)
  const { providerId, modelId } = modelFor(chat, speakerCharId);

  // A chat whose character was deleted must say so. Carrying on would answer as a
  // generic assistant with no memory and no persona, with nothing to tell the person
  // why the character stopped being themselves.
  if (speakerIsMissing(speakerCharId, store.characters)) {
    store.addMessage(chatId, {
      chatId,
      role:    "assistant",
      content: "⚠️ This chat's character has been deleted, so there is no one to reply. " +
               "Restore them (if it was an agent, use Undo in the notice; otherwise from a backup), or start a new chat.",
      error:   true,
    });
    return false;
  }
  const provider   = createChatProvider(providerId, store.providerSettings);

  if (!provider) {
    store.addMessage(chatId, {
      chatId,
      role:    "assistant",
      content: "⚠️ No provider available. Check Settings — make sure your provider is running and any required API key is set.",
      error:   true,
    });
    return false;
  }

  // Claim the generation slot BEFORE the awaits below — checking the guard at
  // entry but setting it after fetchCoreMemory left a window where a second
  // trigger (Enter + Regenerate) started two concurrent streams.
  store.setIsGenerating(true);
  // Stop works from this moment, not only once the stream starts: hanging up a
  // call (or pressing Stop) while the prompt is still being put together must
  // cancel the reply rather than let it arrive after the fact.
  const controller = new AbortController();
  abortController = controller;
  let assistantMsgId: string | null = null;
  let accumulated = "";
  let raw = "";
  let cutOff: string | undefined;
  let failed = false;
  /** Did the model emit anything? Distinct from `accumulated` being non-empty,
   *  which a prefill alone would satisfy — saving a bare prefill as a reply
   *  would also schedule extraction on words the model never wrote. */
  let produced = false;

  try {
    const assembled = await assemblePrompt(chatId, speakerCharId, outreach);
    if (!assembled || controller.signal.aborted) return false;
    const { history, fit, prefill, coreMemory, knownFacts, episodes, insights, sharedLanguage, lore } = assembled;
    accumulated = prefill;
    store.setChatContext(chatId, fit.usedTokens, fit.contextMax);
    recordSentPrompt(chatId, assembled);

    // ── Create placeholder assistant message + stream into it ───────────────
    // Seeded with the prefill so the bubble reads correctly from the first
    // frame — the model continues it rather than repeating it.
    const now = useFableStore.getState().chats.find((c) => c.id === chatId) ?? chat;
    const heardNow = visibleTo(now, character?.id);
    const { apart, channel } = replyMode(now, character?.id);
    assistantMsgId = store.addMessage(chatId, {
      chatId,
      role:        "assistant",
      content:     prefill,
      characterId: character?.id,
      // Reaching out happens apart: a text, or a call they made; it says why
      ...(outreach ? { channel: outreach.channel ?? ("text" as const) } : channel !== "scene" ? { channel } : {}),
      ...(outreach ? { outreach: { trigger: outreach.trigger, reason: outreach.reason } } : {}),
      ...(apart && character ? privateTo(character.id) : {}),
    });
    // Provenance: record exactly which memory was injected into this reply's
    // prompt, so the message can answer "why did you say that?"
    store.setMessageMemoryTrace(chatId, assistantMsgId, {
      facts: knownFacts, episodes, insights, sharedLanguage, lore,
      storyTime: coreMemory?.story_time ?? null,
    });

    try {
      for await (const token of provider.streamChat(history, modelId, assembled.params, controller.signal)) {
        raw += token;
        // Thinking is never shown, spoken or remembered
        const said = withoutThinking(raw);
        if (!said) continue;
        produced = true;
        accumulated = prefill + said;
        store.updateMessageContent(chatId, assistantMsgId, accumulated);
      }
      if (!produced) throw new Error(raw.trim() ? THOUGHT_ONLY : EMPTY_REPLY);
    } catch (thrown) {
      const err = thrown instanceof CutShort && !produced && raw.trim() ? new Error(THOUGHT_ONLY) : thrown;
      // User pressed Stop — keep whatever was generated, no error message
      const aborted = controller.signal.aborted || (err instanceof Error && err.name === "AbortError");
      if (!aborted && produced) {
        // What was written stands; say why it ends there
        cutOff = err instanceof Error ? err.message : String(err);
      } else if (!aborted) {
        failed = true;
        const detail = err instanceof Error ? err.message : String(err);
        store.updateMessageContent(
          chatId,
          assistantMsgId,
          detail === THOUGHT_ONLY || detail === EMPTY_REPLY ? `⚠️ ${detail}` : `⚠️ **Response failed** — ${detail}\n\nMake sure **${providerId}** is running and the model \`${modelId}\` is available.`
        );
        store.markMessageError(chatId, assistantMsgId);
      }
    }

    if (!failed && produced) {
      // Only the generated part is new: fit.usedTokens already counted the
      // prefill, which was part of the history sent.
      store.setChatContext(
        chatId,
        fit.usedTokens + estimateTokens(accumulated.slice(prefill.length)) + 4,
        fit.contextMax
      );
      // A text or call reply must not open with the history's "(by text)" label or an echo of your message
      const written = accumulated;
      if (channel !== "scene" || outreach) {
        const lastUser = heardNow.findLast((m) => m.role === "user" && !m.error);
        accumulated = cleanChannelReply(dropTimeMark(accumulated), lastUser?.content ?? "");
      }
      if (character && isGroupChat(now)) accumulated = dropOwnName(accumulated, character.name);
      if (accumulated !== written) store.updateMessageContent(chatId, assistantMsgId, accumulated);
      if (cutOff) store.markCutOff(chatId, assistantMsgId, cutOff);
      // A "[photo: …]" from a character allowed to send photos becomes a photo
      // on this message. From anyone else it stays as text and nothing is made.
      if (character && mayOfferPhotos(await contactSettings(), character)) {
        const { text, photo } = takePhotoMarkers(accumulated);
        if (photo) {
          store.updateMessageContent(chatId, assistantMsgId, text);
          void startPhoto(chatId, assistantMsgId, character, photo);
        }
      }
      // A "[voice note: …]" likewise, from a character allowed to and able to
      if (character && mayOfferVoiceNotes(await contactSettings(), character) && await voiceReady()) {
        const said = useFableStore.getState().chats.find((c) => c.id === chatId)?.messages.find((m) => m.id === assistantMsgId)?.content ?? accumulated;
        const { text, words } = takeVoiceNote(said);
        if (words) {
          store.updateMessageContent(chatId, assistantMsgId, text);
          void startVoiceNote(chatId, assistantMsgId, character, words);
        }
      }
      // Extraction waits until the exchange settles — see schedulePending.
      schedulePendingExtraction(chatId, speakerCharId, assistantMsgId);
      // Read replies aloud: spoken once, as it finishes
      readAloudIfOn(chatId, assistantMsgId);
      if (character) void journalIfDue(chatId, character.id);
      return true;
    } else if (!failed && assistantMsgId) {
      // Stop pressed before the first token — drop the bubble. Checking
      // `produced` rather than the text means a bubble holding only the
      // prefill goes too, instead of being saved as if the model wrote it.
      store.removeMessage(chatId, assistantMsgId);
    }
    return false;
  } finally {
    if (abortController === controller) abortController = null;
    store.setIsGenerating(false);
  }
}

/**
 * Have the narrator write what happens next (lib/chat/narrator.ts). It has its own short
 * prompt and no memory; its answer goes in as a line of yours marked `narrator`. True
 * when a line was added. `steer`: what you asked it to bring about.
 */
export async function narrate(chatId: string, steer = ""): Promise<boolean> {
  const store = useFableStore.getState();
  const chat = store.chats.find((c) => c.id === chatId);
  if (!chat || store.isGenerating) return false;
  const notify = (text: string) => { useUiStore.getState().pushRemoteNotices([{ text, historyId: null, kind: "lost" }]); return false; };
  const provider = createChatProvider(chat.providerId ?? "ollama", store.providerSettings);
  if (!provider) return notify("The narrator has no model to write with: check Settings, Chat models.");
  store.setIsGenerating(true);
  const controller = new AbortController();
  abortController = controller;
  try {
    const persona = store.personas.find((p) => p.id === store.activePersonaId)?.name ?? "User";
    const nameOf = (id?: string) => store.characters.find((c) => c.id === id)?.name;
    const castIds = isGroupChat(chat) ? presentMemberIds(chat, store.characters) : [chat.characterId];
    const cast = castIds.map(nameOf).filter((n): n is string => !!n);
    if (!cast.length) return notify("There is nobody in the scene for the narrator to write around.");
    const scenario = (chat.scenarioText ?? store.characters.find((c) => c.id === chat.characterId)?.scenario ?? "").trim();
    const going = worldNow(chat.messages).active.map((e) => e.text);
    const system = expandMacros(renderTemplate(await clientPromptTemplate("chat.narrator"), {
      user_label: persona, cast: cast.join(" and "),
      scenario: scenario ? `\nThe setting: ${scenario.slice(0, 1200)}\n` : "",
      happening: going.length ? `\nGoing on right now: ${going.join("; ")}.\n` : "",
      steer: steer ? `\nWhat happens now: ${steer}\n` : "",
    }), { char: cast[0], user: persona });
    const scene = transcript(sceneLines(chat).slice(-24), (m) => (m.role === "user" ? persona : nameOf(m.characterId) ?? cast[0]));
    let raw = "";
    for await (const token of provider.streamChat(
      [{ role: "system", content: system }, { role: "user", content: `${scene || "(The scene has not begun.)"}\n\nWrite the narrator's next lines.` }],
      chat.modelId ?? "llama3.2:latest", // Room for a model that thinks first (Muse does whatever it is told); cleanNarration cuts the length
      { ...resolveGeneration(chat, store).params, maxTokens: 900 }, controller.signal)) raw += token;
    if (controller.signal.aborted) return false;
    const text = cleanNarration(withoutThinking(raw));
    if (!text) return notify("The narrator wrote nothing usable. Try again, or say what should happen: /narrate the ferry arrives.");
    store.addMessage(chatId, { chatId, role: "user", content: narratorLine(text), narrator: true });
    return true;
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) return false;
    return notify(`The narrator could not write: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    if (abortController === controller) abortController = null;
    store.setIsGenerating(false);
  }
}

/**
 * Answer the line just sent. With "Second reply" on (`chat.chimeIn`), a line said
 * to more than one person in the room gets one more answer, never a third. Not
 * when you chose who replies, pressed Stop, or it was a text or a call.
 */
export async function replyToLine(chatId: string, speakerId?: string): Promise<void> {
  stopped = false;
  if (!(await generateAssistantReply(chatId, speakerId)) || speakerId || stopped) return;
  const { chats, characters } = useFableStore.getState();
  const chat = chats.find((c) => c.id === chatId);
  const second = chat && secondSpeakerId(chat, characters);
  if (second) await generateAssistantReply(chatId, second);
}

/** Who may add a second reply now: the chat's last two messages are your line and its first answer. */
export function secondSpeakerId(chat: Chat, characters: Character[]): string | undefined {
  const [line, reply] = chat.messages.slice(-2);
  if (!chat.chimeIn || !isGroupChat(chat) || line?.role !== "user" || (line.channel ?? "scene") !== "scene") return undefined;
  if (reply?.role !== "assistant" || reply.error || !reply.characterId) return undefined;
  const present = presentMemberIds(chat, characters);
  const from = present.indexOf(reply.characterId);
  const turn = present.map((_, i) => present[(from + 1 + i) % present.length]);
  const people = present.map((id) => ({ id, name: characters.find((c) => c.id === id)?.name ?? "" }));
  return alsoSpokenTo(line.content, people, turn, reply.characterId);
}

// ─── Regenerate the last reply ────────────────────────────────────────────────
// Drops the trailing assistant message (if any) and generates a fresh one
// from the remaining history. Also works as "retry" after a failed reply. When no
// new one comes (the model is down, or you pressed Stop first) the old one is put
// back and its memory is read again.

export async function regenerateLastReply(chatId: string): Promise<void> {
  const store = useFableStore.getState();
  if (store.isGenerating) return;

  const chat = store.chats.find((c) => c.id === chatId);
  if (!chat || chat.messages.length === 0) return;

  const last = chat.messages[chat.messages.length - 1];
  const notify = (text: string) => useUiStore.getState().pushRemoteNotices([{ text, historyId: null, kind: "lost" }]);
  if (last.callEvent) return notify("There is no reply to write again: the last thing here is a phone call.");
  stopped = false;
  let speaker: string | undefined;
  let outreach: OutreachRequest | undefined;
  const old = last.role === "assistant" && !last.imageJobId ? last : undefined;
  if (old) {
    speaker = last.characterId; // groups: regenerate as the same speaker
    // A discarded take must leave no trace in memory. Usually it is still
    // pending and simply dropped. If it already settled, take that back before
    // the new reply is written, or the new reply would remember the old one.
    const unread = cancelPendingExtraction(last.id);
    store.removeMessage(chatId, last.id);
    if (!unread && !last.error) {
      store.setIsGenerating(true); // no second press while this is awaited
      await forgetReply(chatId, last.id);
      store.setIsGenerating(false);
    }
    // Something they sent on their own is written again as that, not as a reply to your last line
    if (last.outreach) {
      const yours = chat.messages.findLast((m) => m.role === "user" && !m.error);
      outreach = {
        ...last.outreach, channel: last.channel === "call" ? "call" : "text",
        silence: yours ? hoursText(Date.parse(last.timestamp) - Date.parse(yours.timestamp)) : "a while",
      };
    }
  }
  if (!stopped && await generateAssistantReply(chatId, speaker, outreach)) return;
  if (!old || old.error) return;

  // Nothing new was written: take the failure notice (if any) down and put the old reply back
  const failure = useFableStore.getState().chats.find((c) => c.id === chatId)?.messages.at(-1);
  if (failure?.error && !chat.messages.some((m) => m.id === failure.id)) {
    store.removeMessage(chatId, failure.id);
    notify(`No new reply was written, so the old one is back. ${failure.content.replace(/\*\*|⚠️/g, "").replace(/\s+/g, " ").trim()}`);
  }
  store.restoreMessage(chatId, old, chat.messages.at(-2)?.id);
  schedulePendingExtraction(chatId, old.characterId, old.id);
}

/**
 * Clear chat: the lines go, and so does everything remembered from them. Without the
 * second half the first reply of the new story was written from all of the old memory,
 * and only the newest 20 turns were ever taken back.
 */
export async function clearChatAndMemory(chatId: string): Promise<void> {
  const { clearChat, setLastExtractionError, bumpExtraction } = useFableStore.getState();
  if (pending?.chatId === chatId) cancelPendingExtraction();
  clearChat(chatId);
  try {
    await getJson("/api/drawer/settle", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId }),
      signal: AbortSignal.timeout(15000),
    });
    setLastExtractionError(null);
    bumpExtraction();
  } catch (err) {
    setLastExtractionError(`the chat was cleared but its memory was not: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function forgetReply(chatId: string, messageId: string): Promise<void> {
  const { setLastExtractionError, bumpExtraction } = useFableStore.getState();
  try {
    await getJson("/api/drawer/settle", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId, messageId }),
      signal: AbortSignal.timeout(5000),
    });
    bumpExtraction();
  } catch (err) {
    // Not fatal: the next reply to settle notices the missing line and takes it back then
    setLastExtractionError(`memory of the discarded reply: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Read the newest exchange again after one of its lines was edited. The server
 * takes back what the old wording left. Nothing to do while that reply is still
 * pending (it is read as it stands when it settles), and an edit further back
 * leaves memory alone, since later turns were built on it.
 */
export function rereadAfterEdit(chatId: string, messageId: string): void {
  if (pending?.chatId === chatId) return;
  const lines = useFableStore.getState().chats.find((c) => c.id === chatId)?.messages ?? [];
  const at = lines.findIndex((m) => m.id === messageId);
  if (at === -1 || lines[at].error || lines[at].imageJobId) return;
  const replies = lines.slice(at).filter((m) => m.role === "assistant" && !m.error && !m.imageJobId);
  if (replies.length === 1) runExtraction(chatId, replies[0].characterId, replies[0].id, true);
}

// ─── Deferred extraction ──────────────────────────────────────────────────────
// Extraction used to fire the instant a reply finished, which meant every
// re-roll wrote ANOTHER round of facts, stat deltas and bond cards for a take
// the user then threw away (deltaStat accumulates, so three re-rolls moved the
// relationship three times). Now a finished reply is only *pending*: it
// extracts once the exchange settles — the user sends their next message, a
// different reply supersedes it, or the idle timer expires. Re-rolling or
// deleting the reply before then cancels it outright.

interface PendingExtraction {
  chatId:    string;
  speakerId?: string;
  messageId: string;
  timer:     ReturnType<typeof setTimeout>;
}

let pending: PendingExtraction | null = null;

/** Idle fallback so a conversation left mid-turn still records its memory. */
const SETTLE_IDLE_MS = 120_000;

function schedulePendingExtraction(chatId: string, speakerId: string | undefined, messageId: string): void {
  // A new reply means the previous one is settled — flush it first.
  flushPendingExtraction();
  pending = {
    chatId,
    speakerId,
    messageId,
    timer: setTimeout(() => flushPendingExtraction(), SETTLE_IDLE_MS),
  };
}

/** Run any pending extraction now (called when the user sends their next message). */
export function flushPendingExtraction(): void {
  if (!pending) return;
  const p = pending;
  pending = null;
  clearTimeout(p.timer);
  const chat = useFableStore.getState().chats.find((c) => c.id === p.chatId);
  for (const w of chat ? whispersBefore(chat, p.messageId) : []) runExtraction(p.chatId, w.characterId, w.id);
  runExtraction(p.chatId, p.speakerId, p.messageId);
}

/**
 * Drop a pending extraction. With a messageId, only cancels when that exact
 * reply is the one pending — so deleting an unrelated message can't silently
 * discard another turn's memory.
 */
function cancelPendingExtraction(messageId?: string): boolean {
  if (!pending) return false;
  if (messageId && pending.messageId !== messageId) return false;
  clearTimeout(pending.timer);
  pending = null;
  return true;
}

// ─── Journal (lib/chat/journal.ts) ───────────────────────────────────────────

const journalBusy = new Set<string>();

/**
 * Have a character write their journal entry for a day (default: today) from the lines
 * they were there for. Adds, never replaces. Returns why not, or null when written.
 */
export async function writeJournal(chatId: string, characterId: string, day = dayOf(new Date())): Promise<string | null> {
  const st = useFableStore.getState();
  const chat = st.chats.find((c) => c.id === chatId), character = st.characters.find((c) => c.id === characterId);
  if (!chat || !character) return "That chat or character is gone.";
  if (!chat.journal?.[characterId]) return "Their journal is switched off.";
  if (chat.journal[characterId].some((e) => e.day === day)) return "That day is already written.";
  const lines = linesOfDay(visibleTo(chat, characterId), day).slice(-JOURNAL.lines);
  if (!lines.length) return "Nothing was said that day.";
  const key = `${chatId}:${characterId}`;
  if (journalBusy.has(key)) return "An entry is being written.";
  journalBusy.add(key);
  try {
    const roster = isGroupChat(chat) ? { memberIds: presentMemberIds(chat, st.characters), personaId: st.activePersonaId } : undefined;
    const res = await fetch("/api/drawer/episode", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...memoryRequest(chat, character, lines, roster), mode: "journal", day }) });
    const body = await res.json().catch(() => null) as { ok?: boolean; content?: string; error?: string } | null;
    if (!body?.ok || !body.content) return body?.error ?? `The entry could not be written (${res.status}).`;
    useFableStore.getState().addJournalEntry(chatId, characterId, { day, text: body.content });
    return null;
  } catch (e) {
    return `The entry could not be written: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    journalBusy.delete(key);
  }
}

/** After a reply: write about the last day that is over, when there is one without an entry */
async function journalIfDue(chatId: string, characterId: string): Promise<void> {
  const chat = useFableStore.getState().chats.find((c) => c.id === chatId);
  const mine = chat?.journal?.[characterId];
  if (!chat || !mine) return;
  const day = journalDue(visibleTo(chat, characterId), new Date(), mine.map((e) => e.day));
  if (day) await writeJournal(chatId, characterId, day);
}

// ─── Knowledge extraction (Drawer 2 + Core Memory refresh) ───────────────────

/** Per-chat skip bookkeeping for the extraction gate. */
const gates = new Map<string, ReturnType<typeof createGate>>();

/** What a memory job is sent: these lines, who said them, and who it is about. */
function memoryRequest(chat: Chat, character: Character, lines: Message[], roster?: Message["attendance"]): MemoryTaskRequest {
  const { characters, personas, activePersonaId, providerSettings } = useFableStore.getState();
  const persona = personas.find((p) => p.id === (roster ? roster.personaId : activePersonaId));
  const user = persona?.name ?? "User";
  // A single remaining group member still needs a restricted witness list.
  const participants = roster && [
    ...roster.memberIds.map((id) => ({ id, name: characters.find((c) => c.id === id)?.name ?? id })),
    { id: "player", name: user },
  ];
  return {
    // Keep speaker labels even when only one group member attended.
    messages: lines.map((m) => ({
      role: m.role,
      content: memoryContent(m),
      ...(participants
        ? { speaker: m.role === "user" ? user : participants.find((p) => p.id === m.characterId)?.name ?? character.name }
        : {}),
    })),
    chatId:        chat.id,
    characterId:   character.id,
    characterName: character.name,
    personaName:   persona?.name,
    // Drift anchor for the persona rewrite. Character sheet ONLY — never fold
    // in the global or preset prompt. Extraction runs format:"json" on backend
    // defaults, and a roleplay instruction here would poison the anchor and
    // break structured output. Same reason no generation params are sent.
    characterAnchor: expandMacros([character.description, character.personality].filter(Boolean).join(" "), { char: character.name, user }),
    participants,
    ...resolveRouteCredentials(chat.providerId, providerSettings),
    modelId: chat.modelId ?? "llama3.2:latest",
    // Memory runs on the local background model; the chat's model above is only
    // a fallback, used when allowed in Settings → Memory
    background: { ollamaBaseUrl: providerSettings.ollama.baseUrl, utilityModel: providerSettings.ollama.utilityModel },
  };
}

/** The request behind the inspector's Refresh: the newest lines this character was there for, private ones between you two included. */
export function refreshRequest(chat: Chat, character: Character): MemoryTaskRequest {
  const lines = visibleTo(chat, character.id).filter((m) => !m.error && !m.imageJobId).slice(-16);
  const members = chat.memberIds ?? [];
  return memoryRequest(chat, character, lines, isGroupChat(chat)
    ? { memberIds: members, personaId: lines.findLast((m) => m.attendance)?.attendance?.personaId ?? useFableStore.getState().activePersonaId } : undefined);
}

/** How many replies one reading of an imported chat covers. 1 reads it exactly as live play does. */
export const READ = { every: 1 };
let reading: AbortController | null = null;
export const stopReadingMemory = (): void => reading?.abort();

/**
 * Read an imported chat into memory: the same settle request a live reply sends, for each
 * reply in order, oldest first. Where it got to is kept on the chat (`imported.readUpTo`),
 * so it can be stopped and carried on later. Progress is in the ui store (`memoryReading`).
 */
export async function readChatIntoMemory(chatId: string): Promise<void> {
  const ui = useUiStore.getState(), find = () => useFableStore.getState().chats.find((c) => c.id === chatId);
  const first = find();
  if (!first?.imported || reading) return;
  const replies = first.messages.filter((m) => settledWindow(first, m.id));
  const from = replies.findIndex((m) => m.id === first.imported!.readUpTo) + 1;
  // Every Nth reply, and always the last: a turn reads every line since the turn before it
  const todo = replies.slice(from).filter((_, i, a) => (i + 1) % READ.every === 0 || i === a.length - 1);
  const total = replies.length, at = (id: string) => replies.findIndex((m) => m.id === id) + 1;
  const controller = reading = new AbortController();
  const say = (done: number, running: boolean, error?: string) => ui.setMemoryReading({ chatId, done, total, running, ...(error ? { error } : {}) });
  say(from, true);
  extractionsInFlight++; useFableStore.getState().setIsExtracting(true);
  try {
    for (const reply of todo) {
      const chat = find(), batch = chat && settledWindow(chat, reply.id);
      const character = useFableStore.getState().characters.find((c) => c.id === (reply.characterId ?? chat?.characterId));
      if (!chat || !batch || !character) throw new Error("the chat or its character changed while it was being read.");
      const body = JSON.stringify({ ...memoryRequest(chat, character, batch.messages, batch.roster), source: {
        messageId: reply.id, exchanges: batch.exchanges, personaId: batch.roster?.personaId,
        lines: batch.messages.map((m) => [m.id, m.characterId ?? null, m.channel ?? "scene"]) } satisfies { source: MemorySource }["source"] });
      // A chat just imported may not have reached the server yet: the server waits a little, then we ask again
      for (let tries = 0; ; tries++) {
        try { await getJson("/api/drawer/settle", { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: controller.signal }); break; }
        catch (err) {
          if (controller.signal.aborted || tries >= 3 || !/not synced|Stale/i.test(String(err))) throw err;
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
      useFableStore.getState().markMemoryRead(chatId, reply.id);
      useFableStore.getState().bumpExtraction();
      say(at(reply.id), true);
    }
    say(total, false);
  } catch (err) {
    const done = at(find()?.imported?.readUpTo ?? "");
    say(done, false, controller.signal.aborted ? undefined : err instanceof Error ? err.message : String(err));
  } finally {
    reading = null;
    extractionsInFlight--;
    if (extractionsInFlight === 0) useFableStore.getState().setIsExtracting(false);
  }
}

function runExtraction(chatId: string, speakerId: string | undefined, messageId: string, edited = false): void {
  // Read current store state directly rather than a stale snapshot — the
  // assistant's completed reply is only present in the live store state.
  const {
    chats, characters,
    setIsExtracting, setLastExtractionError, bumpExtraction,
  } = useFableStore.getState();

  const chat      = chats.find((c) => c.id === chatId);
  const character = characters.find((c) => c.id === (speakerId ?? chat?.characterId));
  if (!chat || !character) return;
  const batch = settledWindow(chat, messageId);
  if (!batch) return;
  const { roster, messages: real, exchanges } = batch;

  // Apply the optional gate only to the exchange being settled. Never to an edit:
  // skipping it would leave the old wording remembered.
  if (!edited) {
    const lastAssistant = [...real].reverse().find((m) => m.role === "assistant");
    const lastUser = [...real].reverse().find((m) => m.role === "user");
    let gate = gates.get(chatId);
    if (!gate) { gate = createGate(); gates.set(chatId, gate); }
    if (!gate.shouldExtract(useMemorySettings.getState().extractionGate, lastUser?.content ?? "", lastAssistant?.content ?? "")) {
      console.info("[memory] extraction skipped: trivial exchange");
      return;
    }
  }

  extractionsInFlight++;
  setIsExtracting(true);

  const extractionBody = memoryRequest(chat, character, real, roster);

  const source: MemorySource = {
    messageId, exchanges, personaId: roster?.personaId,
    lines: real.map(m => [m.id, m.characterId ?? null, m.channel ?? "scene"]),
  };

  // An edit may not have reached debounced state sync yet. Cancel this request
  // immediately if its evidence changes locally. Later turns are independent.
  const controller = new AbortController();
  const unsubscribe = useFableStore.subscribe((next, prev) => {
    if (next.chats === prev.chats) return;
    const current = next.chats.find(c => c.id === chatId);
    const window = current && settledWindow(current, messageId);
    if (!window || window.exchanges !== exchanges || window.messages.length !== real.length ||
        window.messages.some((m, i) => m.id !== real[i].id || m.content !== real[i].content ||
          m.role !== real[i].role || m.characterId !== real[i].characterId || m.channel !== real[i].channel)) {
      controller.abort();
    }
  });

  void getJson("/api/drawer/settle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...extractionBody, source }),
    signal: controller.signal,
  }).then(() => {
    setLastExtractionError(null);
    bumpExtraction();
  }).catch((err: Error) => {
    if (!controller.signal.aborted) setLastExtractionError(`memory: ${err.message}`);
  }).finally(() => {
    unsubscribe();
    extractionsInFlight--;
    if (extractionsInFlight === 0) setIsExtracting(false);
  });
}
