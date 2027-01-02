// ─── Core Data Models ────────────────────────────────────────────────────────

import type { CardArtOptions } from "@/lib/cards/cardArt";
import type { CharacterVoice } from "@/lib/media/voice";
import type { ProviderType } from "@/lib/llm/callers";

import type { ImageLook } from "@/lib/media/imageLook";
import type { CharacterContact } from "@/lib/media/contact";

export type MessageRole = "user" | "assistant" | "system";

export interface Character {
  id: string;
  name: string;
  avatar?: string;
  description: string;
  personality?: string;
  scenario?: string;
  firstMessage?: string;
  tags: string[];
  // ─── Card fields ─────────────────────────────────────────────────────────
  // The rest of the Tavern Card V2 spec, so an imported card survives a round
  // trip instead of being flattened to the fields the editor happened to have.
  /** Sample exchanges, in the card's `<START>` / {{char}}: / {{user}}: format */
  exampleDialogue?: string;
  /** The card's own instructions to the model */
  systemPrompt?: string;
  /** Reminder placed after the history; here, near the end of the system prompt */
  postHistoryInstructions?: string;
  /** Other opening messages the user can pick from when starting a chat */
  alternateGreetings?: string[];
  creator?: string;
  creatorNotes?: string;
  characterVersion?: string;
  /** Platform-specific data the card carried, kept verbatim so export gives it back */
  cardExtensions?: Record<string, unknown>;
  /** The lorebook that belongs to this character. Embedded in their exported card,
   *  and auto-created from the `character_book` an imported card carries. */
  /** How image models should draw them: tags, avoid-tags, LoRA, fixed seed (lib/media/imageLook.ts) */
  image?: ImageLook;
  /** Reference pictures (asset URLs, primary first) sent to workflows with image inputs */
  referenceImages?: string[];
  /** How they sound: a voice sample uploaded on their profile, or a demo voice (lib/media/voice.ts). Not a card field */
  voice?: CharacterVoice;
  /** What they may do on their own (lib/media/contact.ts); all off unless set */
  contact?: CharacterContact;
  /** Their card face for Export as a card: the art ComfyUI drew (an asset URL) and the
   *  options it was drawn with (lib/cards/cardArt.ts). A row field, not a card field */
  cardFace?: { art?: string; options: CardArtOptions };
  lorebookId?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * A saved scene setup: standing scenario text plus an opening message.
 * Picked in the chat builder to override the character sheet's own
 * scenario/first message — one character, many stories.
 */
/**
 * A saved first message: an opening line that greets you when a chat starts,
 * kept so it can open any chat with any character (Library → First messages).
 * `{{char}}` and `{{user}}` are filled in when it is used.
 */
export interface Opener {
  id: string;
  name: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface Scenario {
  id: string;
  name: string;
  /** Standing story context injected into the prompt ("Current scenario: …") */
  scenario: string;
  /** Opening assistant message; falls back to the character's own when empty */
  firstMessage?: string;
  /** Banner picture behind the scenario's header (asset URL; best at 770 × 110). Not a card field, so not exported */
  banner?: string;
  createdAt: string;
  updatedAt: string;
}

/** The user's identity in the roleplay — like a Character, but for the player */
export interface Persona {
  id: string;
  name: string;
  avatar?: string;
  /** Who the user is in the story — appearance, role, backstory */
  description: string;
  /** How image models should draw you (lib/media/imageLook.ts) */
  image?: ImageLook;
  /** Reference pictures of you (asset URLs, primary first) */
  referenceImages?: string[];
  /** How you sound when your lines are read aloud (lib/media/voice.ts) */
  voice?: CharacterVoice;
  createdAt: string;
  updatedAt: string;
}

/** How a message was sent in the story: in person (the default) or by phone */
/** In person (the default), a phone text, spoken on a phone call, or whispered to one person in a group */
export type MessageChannel = "scene" | "text" | "call" | "whisper";

/** A line in the chat that records a phone call rather than saying something */
export interface CallEvent {
  kind: "started" | "ended" | "missed" | "declined";
  /** How long it lasted ("ended" only) */
  seconds?: number;
}

/** A photo, clip or voice note carried by a message, stored as an asset once it is ready */
export interface Attachment {
  id: string;
  kind: "image" | "video" | "audio";
  /** "removed" keeps it (with an Undo) but nothing is shown or told to the model */
  status: "pending" | "ready" | "failed" | "removed";
  /** Asset URL (/api/assets/<hash>) once ready */
  url?: string;
  error?: string;
  /** What it shows, in words: the prompt it was made from (and what the model is told was sent) */
  prompt?: string;
  negativePrompt?: string;
  workflow?: string;
  seed?: number;
  /** The image job while it is being made */
  jobId?: string;
  /** Waiting for you to approve (or change) the prompt before anything is generated */
  awaitingReview?: boolean;
  /** A picture you sent (rather than one the character made); `prompt` is then what it shows, as read by the picture reader */
  fromUser?: boolean;
  /** A clip: the still it animates (asset URL) */
  from?: string;
  /** A voice note: the fact that remembers it, so recording it again with other words replaces that fact */
  factId?: number;
  /** Earlier takes (asset URLs, newest first) kept when it was redone */
  previous?: Array<{ url: string; prompt?: string }>;
}

export interface Message {
  id: string;
  chatId: string;
  role: MessageRole;
  content: string;
  characterId?: string;
  /** Group attendance when this line entered the scene. Missing on legacy and direct messages. */
  attendance?: { memberIds: string[]; personaId: string | null };
  /** Omitted for in-person messages, so older chats read unchanged */
  channel?: MessageChannel;
  /** This message records a phone call starting, ending or being missed (its content is empty) */
  callEvent?: CallEvent;
  /** This line starts or ends something happening in the world (lib/chat/worldEvents.ts); its content says so in words */
  worldEvent?: import("@/lib/chat/worldEvents").WorldEventMark;
  /** Written by the narrator (lib/chat/narrator.ts): a line of yours whose content is "[Narrator: …]" */
  narrator?: true;
  /** Sent by the character on their own: what prompted it (shown under the message) */
  outreach?: { trigger: string; reason: string };
  attachments?: Attachment[];
  imageJobId?: string;
  timestamp: string;
  tokens?: number;
  /** Memory injected into the prompt that produced this reply (assistant only) */
  memoryTrace?: MemoryTrace;
  /** User feedback on this reply (thumbs up/down in the hover actions) */
  rating?: "up" | "down";
  /** This reply spoken in its writer's voice: an audio asset, and the words + voice it was made from (lib/chat/speech.ts) */
  speech?: { url: string; key: string };
  /** A Comic-it page card: what stretch it covers, the script it was drawn from, and the page kept as an asset */
  comic?: ComicPageInfo;
  /** Image cards only: collapsed to a one-line summary to declutter the chat */
  collapsed?: boolean;
  /** True when this is a provider-failure notice, not real dialogue — such
   *  messages are excluded from prompts, extraction, and cadence counts */
  error?: boolean;
  /** Why this reply ends before the model was done ("it reached Max tokens"), when it does */
  cutOff?: string;
}

/** What memory shaped a given assistant reply — for the "why did you say
 *  that?" inspector. Recorded at generation time from the exact injected
 *  prompt sections. */
export interface MemoryTrace {
  facts:          string[];
  episodes:       string[];
  insights:       string[];
  sharedLanguage: string[];
  lore:           string[];
  storyTime?:     string | null;
  /** Traces written before the field was renamed from `bits`. Read-only. */
  bits?:          string[];
}

/** Comic-it on a page card (lib/chat/comic.ts) */
export interface ComicPageInfo {
  title: string;
  panels: number;
  /** First and last message the page covers */
  fromId: string;
  upToId: string;
  /** What the pages before this one told (sent again when the page is redone) */
  recapBefore: string;
  /** What this page told, for the page after it */
  recap: string;
  /** The panel script (lib/media/comicPage.ts ComicScript), kept so the page can be re-drawn */
  script: unknown;
  /** The finished page, stored as an asset so it outlives ComfyUI's output folder */
  page?: string;
}

/** Comic-it on a chat: where the last page ended, and what stays the same from page to page */
export interface ChatComicState {
  upTo: string;
  recap: string;
  /** Who "you" were on the first page (a chat does not otherwise record its persona) */
  personaId?: string;
  /** People the cast does not include who keep turning up, with the look they were given */
  extras?: Array<{ name: string; look: string }>;
}

export interface Chat {
  id: string;
  name: string;
  /** 1:1 chats: the character. Group chats: the primary member (first). */
  characterId?: string;
  /** Group chats only: all character members, in join order. Absent for 1:1. */
  memberIds?: string[];
  /** Group chats: members currently OUT of the scene. Absent members don't
   *  speak and don't witness facts extracted while they're away. */
  absentIds?: string[];
  modelId?: string;
  providerId?: ProviderId;
  /** Group chats: members who answer with a model of their own, by character id (lib/chat/speakerModel.ts) */
  memberModels?: Record<string, { providerId: ProviderId; modelId: string }>;
  /** A picture shown behind this chat's lines: an asset URL (never inline). Display only, no model sees it. */
  background?: string;
  /** Characters who keep a journal in this chat, and what they wrote (lib/chat/journal.ts). A key present is the switch. */
  journal?: Record<string, Array<{ day: string; text: string }>>;
  messages: Message[];
  createdAt: string;
  updatedAt: string;
  /** Set on a chat made with "Branch from here": where it forked from. The
   *  source may since have been deleted, so this is a label, not a reference
   *  anything depends on. */
  branchOf?: {
    chatId: string; chatName: string; messageId: string;
    /** Stats and core memory were copied from live values, not a snapshot of that moment */
    approximateMemory?: boolean;
  };
  contextUsed?: number;
  contextMax?: number;
  /** Speak each new reply in its writer's voice as it finishes (lib/chat/speech.ts) */
  readAloud?: boolean;
  /** Groups: a line said to more than one person may get a second reply (off unless set) */
  chimeIn?: boolean;
  /** Brought in from a file (lib/import/chatFile.ts). `readUpTo`: the last reply memory has read (readChatIntoMemory) */
  imported?: { from: "sillytavern" | "fablechat"; readUpTo?: string };
  /** Other chats a character here also reads memory from, chosen by hand (lib/chat/linkedChats.ts). Read, never copied. */
  linkedChatIds?: string[];
  /** Put away: hidden from Chats and Recent Chats until you show archived chats. Nothing is deleted */
  archived?: boolean;
  /** Comic-it: the last message the previous comic page covered, and what that page told (lib/chat/comic.ts) */
  comic?: ChatComicState;
  /** This chat's own picture settings (workflow, size, steps…), over Image Studio's. Unset = Image Studio's */
  imageSettings?: Partial<ImageGenerationSettings>;
  /** Which preset applies. Unset falls back to the store's defaultPresetId,
   *  resolved at read time so old chats pick up the default too. */
  presetId?: string;
  /** Per-chat overrides layered on top of the preset. Field name kept from the
   *  old ChatSettings so persisted chats round-trip without a migration. */
  settings?: Partial<GenerationParams>;
  /** Which lorebooks (worlds) apply to this chat. Undefined = all books
   *  (legacy behavior); [] = none; otherwise only the listed books inject. */
  lorebookIds?: string[];
  /** Scenario override chosen in the chat builder — snapshot taken at chat
   *  creation, replaces the character sheet's own scenario in the prompt. */
  scenarioText?: string;
}

export interface LoreEntry {
  id: string;
  lorebookId: string;
  key: string;
  value: string;
  enabled: boolean;
  tokens?: number;
  priority?: number;
  /** Always inject, regardless of keywords — used for scenarios / standing context */
  constant?: boolean;
  // ─── Card-format fields ──────────────────────────────────────────────────
  /** With `selective`, the entry fires only if one of these ALSO matches */
  secondaryKeys?: string[];
  selective?: boolean;
  caseSensitive?: boolean;
  /** Where the source tool placed it. Kept so export gives it back; the prompt
   *  currently injects all lore as one block, so it does not move the text. */
  position?: "before_char" | "after_char";
  /** The entry's memo / name in the source tool */
  comment?: string;
  /** The card's insertion order, when it is not the same as `priority`. Kept for export, like `position` */
  insertionOrder?: number;
  /** What other tools keep on the entry (chance, depth…). Kept for export */
  extensions?: Record<string, unknown>;
}

/** How other tools scan a book. FableChat does not use these; they go back out on export. */
export interface LorebookSettings {
  scan_depth?: number;
  token_budget?: number;
  recursive_scanning?: boolean;
  extensions?: Record<string, unknown>;
}

export interface Lorebook {
  id: string;
  name: string;
  description?: string;
  /** Banner picture behind the book's header (asset URL; best at 770 × 110). Not a card field, so not exported */
  banner?: string;
  settings?: LorebookSettings;
  entries: LoreEntry[];
  createdAt: string;
}

// ─── Image Generation ─────────────────────────────────────────────────────────

export type ImageJobStatus = "queued" | "generating" | "complete" | "failed";

export type AspectRatio = "1:1" | "16:9" | "9:16" | "4:3" | "3:4" | "2:1" | "custom";

export interface LoraEntry {
  name: string;
  weight: number;
}

export interface ImageGenerationSettings {
  provider: "comfyui";
  workflow: string;
  prompt: string;
  negativePrompt: string;
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  steps: number;
  cfg: number;
  sampler: string;
  /** -1 means "randomise at queue time" — see lib/providers/comfyui.ts */
  seed: number;
  batchCount: number;
  /** Injected as `<lora:name:weight>` into the workflow's loraSyntaxNode */
  loras: LoraEntry[];
  /** Pictures (asset URLs) for the workflow's reference-image inputs, primary first */
  referenceImages?: string[];
  /** Video workflows: frames to make (H3 runs at 24 fps and snaps up to its own grid) */
  videoLength?: number;
}

export interface ImageJob {
  id: string;
  chatId?: string;
  prompt: string;
  status: ImageJobStatus;
  settings: ImageGenerationSettings;
  outputUrls: string[];
  promptId?: string; // ComfyUI prompt ID
  /** A clip rather than a still: kept out of Image Studio's recent pictures */
  kind?: "video";
  /** Output index → the asset URL a copy was kept as (portrait, reference), so "what uses this render?" can match it */
  keptAs?: Record<number, string>;
  createdAt: string;
  completedAt?: string;
  error?: string;
}

// Workflow templates are described by GET /api/workflows, read from the JSON
// on disk — there was a WorkflowTemplate interface here that nothing ever used.

// ─── Provider Types ───────────────────────────────────────────────────────────

/** Every backend the app talks to. ComfyUI is an image backend and stays
 *  outside ProviderType, which is the union callLLM branches on. */
export type ProviderId = ProviderType | "comfyui";

export interface ModelInfo {
  id: string;
  name: string;
  contextLength?: number;
  parameters?: string;
  providerId: ProviderId;
  /** OpenRouter only: sampler params this model's providers actually honour.
   *  Drives which advanced controls are worth showing. */
  supportedParameters?: string[];
}

export interface ProviderSettings {
  /** utilityModel: local Ollama model for background tasks that must run
   *  uncensored regardless of the chat's (possibly cloud) model — currently
   *  the /image scene-director step. */
  ollama: { baseUrl: string; enabled: boolean; utilityModel?: string };
  lmstudio: { baseUrl: string; enabled: boolean };
  /** defaultModel: the OpenRouter model new chats start on (Settings → Chat models); unset = the first model listed */
  openrouter: { apiKey: string; enabled: boolean; defaultModel?: string };
  comfyui: { baseUrl: string; enabled: boolean };
  /** The model that reads pictures you send (one that can see images); absent until you choose one */
  vision?: { provider: ProviderType; model: string };
  /** The model that writes characters in the editor; absent = the memory model on this computer */
  writer?: { provider: ProviderType; model: string };
}

export interface ProviderStatus {
  id: ProviderId;
  name: string;
  connected: boolean;
  checking: boolean;
  error?: string;
  /** Short label shown in the sidebar — e.g. "llama3.2" or "3 models" */
  modelLabel?: string;
}

// ─── Memory-task request ──────────────────────────────────────────────────────
// One body shape POSTed by runExtraction() in lib/chat/generation.ts to
// /api/drawer/extract, /api/drawer/episode and /api/chat/core-memory/refresh.
// Declaring it once is what keeps the field names from drifting apart across
// the three.
//
// Deliberately carries NO generation params and no preset/global prompt text:
// these routes run format:"json" on backend defaults, and a roleplay
// temperature or instruction would break structured output.

export interface MemorySource {
  messageId: string;
  exchanges: number;
  lines: Array<[id: string, characterId: string | null, channel: MessageChannel]>;
  personaId?: string | null;
}

/**
 * Shared input for turn settlement and standalone memory routes. Settlement
 * additionally checks source references against saved chat messages.
 */
export interface MemoryTaskRequest {
  chatId:          string;
  characterId:     string;
  /** Falls back to characterId in every route that reads it. */
  characterName?:  string;
  personaName?:    string;
  /** Recent turns. In groups each carries its speaker's display name, so the
   *  extractor never attributes one character's line to another. */
  messages:        Array<{ role: MessageRole; content: string; speaker?: string }>;
  /** Drift anchor for the persona rewrite — character sheet text only */
  characterAnchor?: string;
  /** Group chats: everyone present in the scene (characters + player).
   *  Extracted facts are stamped known_to with these ids, so absent members
   *  never "remember" what happened without them. */
  participants?:   Array<{ id: string; name: string }>;
  providerType:    ProviderType;
  providerBaseUrl: string;
  modelId:         string;
  apiKey?:         string;
  /** /api/drawer/episode only */
  mode?:           "episode" | "reflect" | "journal";
  /** mode "journal": the local day the lines are from, YYYY-MM-DD */
  day?:            string;
  /** Run on the background model (lib/server/backgroundModel.ts) instead of the
   *  provider above, which is then only a fallback the user may allow */
  background?:     { ollamaBaseUrl?: string; utilityModel?: string };
}

// ─── Generation Parameters ───────────────────────────────────────────────────
// Provider-neutral sampler knobs. Every backend spells these differently (see
// PARAM_MAP in lib/providers/params.ts) and supports a different subset, so
// nothing here is sent verbatim — the mapping layer translates and drops.

export interface GenerationParams {
  temperature: number;
  maxTokens: number;
  /** History budget in tokens. Client-side everywhere; also Ollama's num_ctx. */
  contextSize: number;
  topP: number;
  topK: number;
  repetitionPenalty: number;
  frequencyPenalty: number;
  presencePenalty: number;
  /** Let a model that can, think before it replies. Off unless chosen: a two-line reply took Muse 45 s, not 7 */
  thinking?: boolean;
}

/** The number knobs */
export type ParamKey = Exclude<keyof GenerationParams, "thinking">;

/** Standing instructions that apply to every chat, set once in Presets. */
export interface PromptInstructions {
  /** Injected just below the character identity line of every system prompt */
  globalPrompt?: string;
  /** Forces the reply to begin with this text */
  prefill?: string;
  /** Max 10. Added as an instruction — not enforceable at the API level. */
  forbiddenWords?: string[];
}

/** A named, reusable bundle of parameters and standing prompts. */
export interface Preset {
  id: string;
  name: string;
  /** Sparse: only what the user actually set. Unset keys fall through to
   *  DEFAULT_GENERATION_PARAMS and are not sent at all beyond the core three. */
  params: Partial<GenerationParams>;
  /** Sent only while this preset is active, below the global prompt */
  customPrompt?: string;
  /** Override the global prefill / forbidden words when set */
  prefill?: string;
  forbiddenWords?: string[];
  createdAt: string;
  updatedAt: string;
}

/** What generation.ts consumes after global → preset → chat merging. */
export interface ResolvedGeneration {
  params: Partial<GenerationParams>;
  globalPrompt?: string;
  customPrompt?: string;
  prefill: string;
  forbiddenWords: string[];
  presetId: string | null;
}

// ─── Unified Chat Provider Interface ─────────────────────────────────────────

export interface ChatProvider {
  id: ProviderId;
  name: string;
  checkConnection(): Promise<boolean>;
  listModels(): Promise<ModelInfo[]>;
  streamChat(
    messages: Array<{ role: MessageRole; content: string }>,
    modelId: string,
    params?: Partial<GenerationParams>,
    signal?: AbortSignal
  ): AsyncIterable<string>;
}

// ─── Durable app state ───────────────────────────────────────────────────────

/**
 * The whole durable app state: what `GET /api/state` returns, what
 * `PUT /api/state` accepts, what the store persists and hydrates, and what
 * FableStore reads and replaces.
 *
 * It was enumerated by hand in five modules, so adding a collection meant
 * finding all five — and the SQLite end typed its rows `unknown[]`, which
 * removed the last place a miss would have shown up. One declaration makes a
 * forgotten collection a type error instead.
 */
export interface PersistedAppState {
  characters:         Character[];
  chats:              Chat[];
  personas:           Persona[];
  lorebooks:          Lorebook[];
  scenarios:          Scenario[];
  openers:            Opener[];
  presets:            Preset[];
  /** null clears the selection; the collections above are always present. */
  defaultPresetId:    string | null;
  globalInstructions: PromptInstructions;
}
