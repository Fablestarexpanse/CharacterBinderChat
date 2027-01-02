// ─── Chats and their messages, plus the one-at-a-time generation flag. ──────────

import { withMemberModel, type SpeakerModel } from "@/lib/chat/speakerModel";
import { withoutLinksTo } from "@/lib/chat/linkedChats";
import { isAssetUrl } from "@/lib/chat/assets";
import type { StateCreator } from "zustand";
import type { FableStore } from "../index";
import { groupAttendance } from "@/lib/chat/attendance";
import { expandMacros } from "@/lib/cards/tavern";
import type {
  Character, Chat, GenerationParams, MemoryTrace, Message, PersistedAppState, Persona, ProviderId, Attachment, ImageGenerationSettings, ChatComicState, ComicPageInfo,
} from "@/lib/types";

export interface ChatsSlice {
  // Chats
  chats: Chat[];
  activeChatId: string | null;
  setActiveChatId: (id: string | null) => void;
  /** Replace the local collections with the durable SQLite copy (on app load).
   *  Object-shaped: the positional list had grown past readability. */
  hydrateFromServer: (data: PersistedAppState) => void;
  /** Take in rows another writer changed (see lib/sync/remote.ts). Replaces whole collections. */
  applyRemoteCollections: (next: Partial<Pick<PersistedAppState, "characters" | "chats" | "personas" | "lorebooks" | "scenarios" | "openers" | "presets">>) => void;
  /** Adds a message and returns its generated ID */
  addMessage: (chatId: string, message: Omit<Message, "id" | "timestamp">) => string;
  /** Insert a message directly after another (per-message image generation) */
  insertMessageAfter: (chatId: string, afterMessageId: string, message: Omit<Message, "id" | "timestamp">) => string;
  /** Thumbs up/down on a reply; passing the current rating clears it */
  rateMessage: (chatId: string, messageId: string, rating: "up" | "down" | undefined) => void;
  /** Stream partial assistant content into an existing message */
  updateMessageContent: (chatId: string, messageId: string, content: string) => void;
  /** Record which memory shaped a reply (provenance for the memory inspector) */
  setMessageMemoryTrace: (chatId: string, messageId: string, trace: MemoryTrace) => void;
  /** Flag a message as a provider-failure notice (excluded from prompts) */
  markMessageError: (chatId: string, messageId: string) => void;
  /** Say on a reply why it ends early. Gone again once its words change */
  markCutOff: (chatId: string, messageId: string, why: string) => void;
  /** Keep a reply's spoken audio (an asset) with the words and voice it was made from */
  setMessageSpeech: (chatId: string, messageId: string, speech: { url: string; key: string }) => void;
  /** Read replies aloud in this chat as they finish */
  setChatReadAloud: (chatId: string, on: boolean) => void;
  /** Groups: let a second character answer a line said to more than one person */
  setChatChimeIn: (chatId: string, on: boolean) => void;
  /** The other chats this one reads memory from (lib/chat/linkedChats.ts) */
  setChatLinks: (chatId: string, ids: string[]) => void;
  /** Add a chat read from a file and open it */
  addImportedChat: (chat: Chat) => void;
  /** Memory has read an imported chat up to this reply */
  markMemoryRead: (chatId: string, messageId: string) => void;
  /** Change one attachment on a message (status, url, prompt…); adds it if new */
  setAttachment: (chatId: string, messageId: string, attachment: Attachment) => void;
  /** Drop an attachment; a message left with nothing at all is removed too */
  removeAttachment: (chatId: string, messageId: string, attachmentId: string) => void;
  /** Repoint an image-card message at a new job (retry / re-roll) */
  setMessageImageJob: (chatId: string, messageId: string, jobId: string) => void;
  /** Comic-it: replace a page card's comic info (and, when given, its text and image job) */
  setMessageComic: (chatId: string, messageId: string, patch: { comic: ComicPageInfo; content?: string; imageJobId?: string }) => void;
  /** Collapse / expand an image card in the transcript */
  toggleMessageCollapsed: (chatId: string, messageId: string) => void;
  /** Update which model / provider a chat uses */
  setChatModel: (chatId: string, modelId: string, providerId: ProviderId) => void;
  /** The picture behind a chat's lines (an asset URL), or null for none */
  setChatBackground: (chatId: string, url: string | null) => void;
  /** Switch a character's journal in this chat on or off (off forgets what you can read of it here, not their memory) */
  setJournal: (chatId: string, characterId: string, on: boolean) => void;
  addJournalEntry: (chatId: string, characterId: string, entry: { day: string; text: string }) => void;
  /** A group member's own model in this chat; null goes back to the chat's */
  setMemberModel: (chatId: string, characterId: string, model: SpeakerModel | null) => void;
  /** Choose which lorebooks (worlds) apply to a chat; undefined = all */
  setChatLorebooks: (chatId: string, lorebookIds: string[] | undefined) => void;
  /** Update the real token accounting shown by the header context meter */
  setChatContext: (chatId: string, contextUsed: number, contextMax: number) => void;
  /** Merge per-chat generation settings (temperature, maxTokens, topP…) */
  updateChatSettings: (chatId: string, settings: Partial<GenerationParams>) => void;
  /** Insert a fully built chat (a branch) and open it */
  addBranchedChat: (chat: Chat) => void;
  createChat: (characterId?: string) => string;
  /** Chat-builder create: character + persona + worlds + scenario override in one shot */
  createChatFromBuilder: (config: {
    characterId: string;
    personaId?: string | null;
    /** undefined = all worlds */
    lorebookIds?: string[];
    /** Overrides the character sheet's scenario text in the prompt */
    scenarioText?: string;
    /** Overrides the character's greeting */
    firstMessage?: string;
    name?: string;
  }) => string;
  /** Group chat with 2+ characters; returns null if fewer than 2 resolve */
  createGroupChat: (characterIds: string[]) => string | null;
  /** Toggle a group member in/out of the scene (absent = silent + unwitnessing) */
  toggleMemberPresence: (chatId: string, characterId: string) => void;
  deleteChat: (chatId: string) => void;
  /** Archive (hide) or bring back a chat; its messages and memory are kept */
  setChatArchived: (chatId: string, archived: boolean) => void;
  /** Comic-it: record where the last comic page ended (so the next one starts after it) */
  setChatComic: (chatId: string, comic: ChatComicState | undefined) => void;
  /** Change this chat's own picture settings; null goes back to Image Studio's */
  setChatImageSettings: (chatId: string, patch: Partial<ImageGenerationSettings> | null) => void;
  renameChat: (chatId: string, name: string) => void;
  /** Wipe messages (re-seeds the character's greeting if they have one) */
  clearChat: (chatId: string) => void;
  removeMessage: (chatId: string, messageId: string) => void;
  /** Put a removed message back as it was, after the message it followed (or first) */
  restoreMessage: (chatId: string, message: Message, afterId: string | undefined) => void;

  // Generation (transient — one generation at a time)
  isGenerating: boolean;
  setIsGenerating: (v: boolean) => void;
}

/**
 * Replace one chat, leaving every other object identity alone. Eleven actions
 * differed only in the patch they applied; the ones with an extra bail-out
 * condition opt out by returning their argument unchanged.
 */
function patchChat(
  state: { chats: Chat[] },
  chatId: string,
  patch: (c: Chat) => Chat
): { chats: Chat[] } {
  return { chats: state.chats.map((c) => (c.id === chatId ? patch(c) : c)) };
}

/** The same, one level down: replace one message inside one chat. */
function patchMessage(
  state: { chats: Chat[] },
  chatId: string,
  messageId: string,
  patch: (m: Message) => Message
): { chats: Chat[] } {
  return patchChat(state, chatId, (c) => ({
    ...c,
    messages: c.messages.map((m) => (m.id === messageId ? patch(m) : m)),
  }));
}

/**
 * An opening message with its {{char}}/{{user}} placeholders filled in. Cards
 * are written with them, and a greeting that opens "*{{char}} smiles at {{user}}*"
 * is the first thing a new chat shows.
 */
function fillGreeting(
  state: { personas: Persona[]; activePersonaId: string | null },
  text: string, characterName: string, personaId?: string | null,
): string {
  const persona = state.personas.find((x) => x.id === (personaId ?? state.activePersonaId));
  return expandMacros(text, { char: characterName, user: persona?.name ?? "User" });
}

/** The model a new chat starts on: the default chosen in Settings → Chat models, if any */
export function defaultModelFor(state: FableStore): Pick<Chat, "providerId" | "modelId"> {
  const m = state.providerSettings.openrouter.defaultModel?.trim();
  return m ? { providerId: "openrouter", modelId: m } : {};
}

export const createChatsSlice: StateCreator<FableStore, [], [], ChatsSlice> = (set, get) => ({
  chats: [],
  activeChatId: null,
  setActiveChatId: (id) => set({ activeChatId: id }),

  applyRemoteCollections: (next) =>
    set((s) => {
      const chats = next.chats ?? s.chats;
      const personas = next.personas ?? s.personas;
      return {
        ...next,
        // A chat or persona removed elsewhere must not stay "open" or "active"
        activeChatId: s.activeChatId && chats.some((c) => c.id === s.activeChatId) ? s.activeChatId : (next.chats ? null : s.activeChatId),
        activePersonaId: s.activePersonaId && !personas.some((p) => p.id === s.activePersonaId) ? null : s.activePersonaId,
      };
    }),

  hydrateFromServer: ({
    characters, chats, personas, lorebooks, scenarios, openers,
    presets, defaultPresetId, globalInstructions,
  }) => {
    set((s) => ({
      characters,
      chats,
      personas,
      // Server wins for lorebooks too: keeping the local copy when the
      // server list was empty resurrected deliberately-deleted books
      // (the localStorage seed re-pushed them after a cache clear).
      lorebooks,
      scenarios,
      openers,
      presets,
      defaultPresetId,
      globalInstructions,
      // null means "show the chat list". Only keep an active chat if it
      // still exists; don't invent one, or the app would always open into
      // an arbitrary conversation instead of letting you pick.
      activeChatId: s.activeChatId && chats.some((c) => c.id === s.activeChatId)
        ? s.activeChatId
        : null,
      activePersonaId: personas.some((p) => p.id === s.activePersonaId)
        ? s.activePersonaId
        : personas[0]?.id ?? null,
    }));
  },

  addMessage: (chatId, msg) => {
    const id = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const message: Message = {
      ...msg,
      id,
      timestamp: new Date().toISOString(),
    };
    set((state) => patchChat(state, chatId, (c) => {
      const attendance = groupAttendance(c, state.characters, state.activePersonaId);
      // A private text or call names its own reader. A direct chat has no roster at all
      if (attendance && message.attendance) attendance.memberIds = message.attendance.memberIds;
      if (attendance) message.attendance = attendance; else delete message.attendance;
      return { ...c, messages: [...c.messages, message], updatedAt: new Date().toISOString() };
    }));
    return id;
  },

  insertMessageAfter: (chatId, afterMessageId, msg) => {
    const id = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const message: Message = {
      ...msg,
      id,
      timestamp: new Date().toISOString(),
    };
    set((state) => patchChat(state, chatId, (c) => {
      const idx = c.messages.findIndex((m) => m.id === afterMessageId);
      const messages =
        idx === -1
          ? [...c.messages, message]
          : [...c.messages.slice(0, idx + 1), message, ...c.messages.slice(idx + 1)];
      return { ...c, messages, updatedAt: new Date().toISOString() };
    }));
    return id;
  },

  rateMessage: (chatId, messageId, rating) =>
    set((s) => patchMessage(s, chatId, messageId, (m) => {
      // Passing the current rating clears it, and clearing means removing the
      // key rather than storing undefined — the message is persisted as JSON.
      if (rating !== undefined) return { ...m, rating };
      const rest = { ...m };
      delete rest.rating;
      return rest;
    })),

  updateMessageContent: (chatId, messageId, content) =>
    set((s) => patchMessage(s, chatId, messageId, (m) => ({ ...m, content, ...(m.cutOff ? { cutOff: undefined } : {}) }))),

  setMessageMemoryTrace: (chatId, messageId, trace) => {
    set((state) => patchChat(state, chatId, (c) => {
      // Traces duplicate the injected memory strings per message; keep
      // them only on the most recent assistant replies or long chats
      // blow the localStorage quota and bloat every state sync.
      const KEEP_TRACES = 20;
      const assistantIds = c.messages
        .filter((m) => m.role === "assistant" && (m.memoryTrace || m.id === messageId))
        .map((m) => m.id);
      const dropBefore = new Set(assistantIds.slice(0, Math.max(0, assistantIds.length - KEEP_TRACES)));
      return {
        ...c,
        messages: c.messages.map((m) => {
          if (m.id === messageId) return { ...m, memoryTrace: trace };
          if (dropBefore.has(m.id) && m.memoryTrace) {
            const rest = { ...m };
            delete rest.memoryTrace;
            return rest;
          }
          return m;
        }),
      };
    }));
  },

  markMessageError: (chatId, messageId) =>
    set((s) => patchMessage(s, chatId, messageId, (m) => ({ ...m, error: true }))),
  markCutOff: (chatId, messageId, why) =>
    set((s) => patchMessage(s, chatId, messageId, (m) => ({ ...m, cutOff: why }))),
  setMessageSpeech: (chatId, messageId, speech) =>
    set((s) => patchMessage(s, chatId, messageId, (m) => ({ ...m, speech }))),
  setChatReadAloud: (chatId, on) =>
    set((state) => patchChat(state, chatId, (c) => ({ ...c, readAloud: on || undefined }))),
  setChatChimeIn: (chatId, on) =>
    set((state) => patchChat(state, chatId, (c) => ({ ...c, chimeIn: on || undefined }))),
  addImportedChat: (chat) => set((state) => ({ chats: [chat, ...state.chats], activeChatId: chat.id })),
  markMemoryRead: (chatId, messageId) =>
    set((state) => patchChat(state, chatId, (c) => (c.imported ? { ...c, imported: { ...c.imported, readUpTo: messageId } } : c))),
  setChatLinks: (chatId, ids) =>
    set((state) => patchChat(state, chatId, (c) => ({ ...c, linkedChatIds: ids.length ? ids : undefined }))),

  setAttachment: (chatId, messageId, attachment) =>
    set((s) => patchMessage(s, chatId, messageId, (m) => {
      const list = m.attachments ?? [];
      const at = list.findIndex((a) => a.id === attachment.id);
      return { ...m, attachments: at === -1 ? [...list, attachment] : list.map((a, i) => (i === at ? attachment : a)) };
    })),
  removeAttachment: (chatId, messageId, attachmentId) =>
    set((s) => {
      const msg = s.chats.find((c) => c.id === chatId)?.messages.find((m) => m.id === messageId);
      const left = (msg?.attachments ?? []).filter((a) => a.id !== attachmentId);
      if (msg && left.length === 0 && !msg.content.trim()) {
        return { chats: s.chats.map((c) => (c.id === chatId ? { ...c, messages: c.messages.filter((m) => m.id !== messageId), updatedAt: new Date().toISOString() } : c)) };
      }
      return patchMessage(s, chatId, messageId, (m) => ({ ...m, attachments: left.length ? left : undefined }));
    }),
  setMessageImageJob: (chatId, messageId, jobId) =>
    set((s) => patchMessage(s, chatId, messageId, (m) => ({ ...m, imageJobId: jobId }))),

  setMessageComic: (chatId, messageId, patch) =>
    set((s) => patchMessage(s, chatId, messageId, (m) => ({
      ...m, comic: patch.comic,
      ...(patch.content !== undefined ? { content: patch.content } : {}),
      ...(patch.imageJobId !== undefined ? { imageJobId: patch.imageJobId } : {}),
    }))),

  toggleMessageCollapsed: (chatId, messageId) =>
    set((s) => patchMessage(s, chatId, messageId, (m) => ({ ...m, collapsed: !m.collapsed }))),

  setChatLorebooks: (chatId, lorebookIds) => {
    set((state) => patchChat(state, chatId, (c) => {
      if (lorebookIds === undefined) {
        const rest = { ...c };
        delete rest.lorebookIds;
        return rest;
      }
      return { ...c, lorebookIds };
    }));
  },

  setChatModel: (chatId, modelId, providerId) => {
    set((state) => patchChat(state, chatId, (c) => ({ ...c, modelId, providerId })));
  },

  setChatBackground: (chatId, url) => {
    set((state) => patchChat(state, chatId, (c) => {
      const rest = { ...c };
      delete rest.background;
      // Only a picture the asset store holds: anything else would bloat the row or load from elsewhere
      return url && isAssetUrl(url) ? { ...rest, background: url } : rest;
    }));
  },

  setJournal: (chatId, characterId, on) => {
    set((state) => patchChat(state, chatId, (c) => {
      const journal = { ...(c.journal ?? {}) };
      if (on) journal[characterId] ??= []; else delete journal[characterId];
      const rest = { ...c };
      delete rest.journal;
      return Object.keys(journal).length ? { ...rest, journal } : rest;
    }));
  },

  addJournalEntry: (chatId, characterId, entry) => {
    set((state) => patchChat(state, chatId, (c) => {
      const mine = c.journal?.[characterId];
      // Off since it was asked for, or that day is there already: nothing is added or replaced
      if (!mine || mine.some((e) => e.day === entry.day)) return c;
      return { ...c, journal: { ...c.journal, [characterId]: [...mine, entry].sort((a, b) => a.day.localeCompare(b.day)) } };
    }));
  },

  setMemberModel: (chatId, characterId, model) => {
    set((state) => patchChat(state, chatId, (c) => {
      const { memberModels, ...rest } = c;
      const next = withMemberModel(memberModels, characterId, model);
      return next ? { ...rest, memberModels: next } : rest;
    }));
  },

  setChatContext: (chatId, contextUsed, contextMax) => {
    set((state) => patchChat(state, chatId, (c) => ({ ...c, contextUsed, contextMax })));
  },

  updateChatSettings: (chatId, settings) => {
    set((state) => patchChat(state, chatId, (c) => ({ ...c, settings: { ...c.settings, ...settings } })));
  },

  addBranchedChat: (chat) => set((state) => ({ chats: [chat, ...state.chats], activeChatId: chat.id })),

  createChat: (characterId) => {
    const id = `chat-${Date.now()}`;
    const character = get().characters.find((c) => c.id === characterId);

    // Seed with the character's greeting so the scene opens in-fiction
    const messages: Message[] = [];
    if (character?.firstMessage?.trim()) {
      messages.push({
        id:          `msg-${Date.now()}-first`,
        chatId:      id,
        role:        "assistant",
        content:     fillGreeting(get(), character.firstMessage, character.name),
        characterId: character.id,
        timestamp:   new Date().toISOString(),
      });
    }

    const newChat: Chat = {
      id,
      name: character ? `Chat with ${character.name}` : "New Chat",
      characterId,
      messages,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      contextUsed: 0,
      contextMax: 8192,
      // Your default model (Settings → Chat models), if you chose one
      ...defaultModelFor(get()),
    };
    set((state) => ({ chats: [newChat, ...state.chats], activeChatId: id }));
    return id;
  },

  createChatFromBuilder: ({ characterId, personaId, lorebookIds, scenarioText, firstMessage, name }) => {
    const id = `chat-${Date.now()}`;
    const character = get().characters.find((c) => c.id === characterId);

    // Scenario override wins; otherwise the character's own greeting
    const opening = (firstMessage ?? character?.firstMessage)?.trim();
    const messages: Message[] = opening
      ? [{
          id:          `msg-${Date.now()}-first`,
          chatId:      id,
          role:        "assistant",
          content:     fillGreeting(get(), opening, character?.name ?? "", personaId),
          characterId: character?.id,
          timestamp:   new Date().toISOString(),
        }]
      : [];

    const newChat: Chat = {
      id,
      name: name?.trim() || (character ? `Chat with ${character.name}` : "New Chat"),
      characterId,
      messages,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      contextUsed: 0,
      contextMax: 8192,
      // Your default model (Settings → Chat models), if you chose one
      ...defaultModelFor(get()),
      ...(lorebookIds !== undefined ? { lorebookIds } : {}),
      ...(scenarioText?.trim() ? { scenarioText: scenarioText.trim() } : {}),
    };
    set((state) => ({
      chats: [newChat, ...state.chats],
      activeChatId: id,
      ...(personaId !== undefined ? { activePersonaId: personaId } : {}),
    }));
    return id;
  },

  createGroupChat: (characterIds) => {
    const id = `chat-${Date.now()}`;
    const members = characterIds
      .map((cid) => get().characters.find((c) => c.id === cid))
      .filter((c): c is Character => !!c);
    if (members.length < 2) return null;

    // Open with the first member's greeting if they have one — the rest
    // join the scene through conversation.
    const messages: Message[] = [];
    if (members[0].firstMessage?.trim()) {
      messages.push({
        id:          `msg-${Date.now()}-first`,
        chatId:      id,
        role:        "assistant",
        content:     fillGreeting(get(), members[0].firstMessage, members[0].name),
        characterId: members[0].id,
        attendance: { memberIds: members.map(c => c.id), personaId: get().activePersonaId },
        timestamp:   new Date().toISOString(),
      });
    }

    const newChat: Chat = {
      id,
      name: members.map((c) => c.name).join(" & "),
      characterId: members[0].id,
      memberIds:   members.map((c) => c.id),
      absentIds:   [],
      messages,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      contextUsed: 0,
      contextMax: 8192,
      // Your default model (Settings → Chat models), if you chose one
      ...defaultModelFor(get()),
    };
    set((state) => ({ chats: [newChat, ...state.chats], activeChatId: id }));
    return id;
  },

  toggleMemberPresence: (chatId, characterId) => {
    set((state) => patchChat(state, chatId, (c) => {
      if (!c.memberIds?.includes(characterId)) return c;
      const absent = new Set(c.absentIds ?? []);
      if (absent.has(characterId)) absent.delete(characterId);
      else if (absent.size < c.memberIds.length - 1) absent.add(characterId); // never empty the scene
      return { ...c, absentIds: [...absent] };
    }));
  },

  setChatArchived: (chatId, archived) =>
    set((state) => patchChat(state, chatId, (c) => ({ ...c, archived: archived || undefined }))),

  setChatComic: (chatId, comic) =>
    set((state) => patchChat(state, chatId, (c) => ({ ...c, comic }))),

  setChatImageSettings: (chatId, patch) =>
    set((state) => patchChat(state, chatId, (c) => ({ ...c, imageSettings: patch === null ? undefined : { ...c.imageSettings, ...patch } }))),

  deleteChat: (chatId) => {
    set((state) => {
      // A link to a chat that is gone reads nothing: take it out of the lists that name it
      const chats = withoutLinksTo(state.chats.filter((c) => c.id !== chatId), chatId);
      return {
        chats,
        activeChatId:
          state.activeChatId === chatId ? chats[0]?.id ?? null : state.activeChatId,
      };
    });
  },

  renameChat: (chatId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((state) => patchChat(state, chatId, (c) => ({
      ...c, name: trimmed, updatedAt: new Date().toISOString(),
    })));
  },

  clearChat: (chatId) => {
    set((state) => patchChat(state, chatId, (c) => {
      const character = state.characters.find((ch) => ch.id === c.characterId);
      const messages: Message[] = character?.firstMessage?.trim()
        ? [{
            id:          `msg-${Date.now()}-first`,
            chatId,
            role:        "assistant",
            content:     fillGreeting(state, character.firstMessage, character.name),
            characterId: character.id,
            timestamp:   new Date().toISOString(),
          }]
        : [];
      // Memory is cleared with the lines (clearChatAndMemory), and a journal is memory: the switch stays, the entries go
      const journal = c.journal && Object.fromEntries(Object.keys(c.journal).map((id) => [id, []]));
      return { ...c, messages, contextUsed: 0, updatedAt: new Date().toISOString(), ...(journal ? { journal } : {}) };
    }));
  },

  removeMessage: (chatId, messageId) => {
    set((state) => patchChat(state, chatId, (c) => {
      const gone = c.messages.find((m) => m.id === messageId);
      const messages = c.messages.filter((m) => m.id !== messageId);
      // Deleting the latest comic page moves "where the last page ended" back to the
      // page before it (or the start), so that stretch can be made again
      if (gone?.comic && c.comic && c.comic.upTo === gone.comic.upToId) {
        const prev = [...messages].reverse().find((m) => m.comic);
        return {
          ...c, messages,
          comic: prev?.comic ? { ...c.comic, upTo: prev.comic.upToId, recap: prev.comic.recap } : (c.comic.extras?.length ? { upTo: "", recap: "", extras: c.comic.extras } : undefined),
        };
      }
      return { ...c, messages };
    }));
  },

  restoreMessage: (chatId, message, afterId) =>
    set((state) => patchChat(state, chatId, (c) => {
      if (c.messages.some((m) => m.id === message.id)) return c;
      const at = afterId ? c.messages.findIndex((m) => m.id === afterId) + 1 || c.messages.length : 0;
      return { ...c, messages: [...c.messages.slice(0, at), message, ...c.messages.slice(at)], updatedAt: new Date().toISOString() };
    })),

  isGenerating: false,
  setIsGenerating: (v) => set({ isGenerating: v }),
});
