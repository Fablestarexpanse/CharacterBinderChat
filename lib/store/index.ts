import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { cachedChats, cacheStorage } from "./cacheStorage";
import { createCastSlice,      type CastSlice }      from "./slices/cast";
import { createLibrarySlice,   type LibrarySlice }   from "./slices/library";
import { createChatsSlice,     type ChatsSlice }     from "./slices/chats";
import { createLoreSlice,      type LoreSlice }      from "./slices/lore";
import { createMediaSlice,     type MediaSlice }     from "./slices/media";
import { createProvidersSlice, type ProvidersSlice } from "./slices/providers";
import { createMemorySlice,    type MemorySlice }    from "./slices/memory";

// Re-exported so callers keep importing it from "@/lib/store"
export { DEFAULT_UTILITY_MODEL } from "./defaults";

// ─── Sidebar Navigation ───────────────────────────────────────────────────────

export type SidebarSection =
  | "guide"
  | "characters"
  | "chats"
  | "archive"
  | "groups"
  | "lorebooks"
  | "scenarios"
  | "openers"
  | "presets"
  | "image-studio"
  | "gallery"
  | "workflows"
  | "settings";

// ─── Inspector Panel ──────────────────────────────────────────────────────────

export type InspectorTab = "character" | "memory" | "graph" | "lore" | "image-studio" | "core-memory";

// ─── Store Shape ──────────────────────────────────────────────────────────────
// One store, composed from slices under ./slices. The file held every concern
// at once — 1015 lines, sixteen of them — so the split is by section, not by
// new abstraction: `useFableStore` and the import path are unchanged, and any
// slice's actions still see the whole store through `get()`.

export type FableStore =
  & CastSlice
  & LibrarySlice
  & ChatsSlice
  & LoreSlice
  & MediaSlice
  & ProvidersSlice
  & MemorySlice;

// Set by SecretsSync once the server holds the current key. Module-level rather
// than store state: it must not itself be persisted or synced.
let serverHoldsSecrets = false;
export const markSecretsOnServer = (v: boolean) => { serverHoldsSecrets = v; };

// ─── Store Implementation ─────────────────────────────────────────────────────

export const useFableStore = create<FableStore>()(
  persist(
    (...a) => ({
      ...createCastSlice(...a),
      ...createLibrarySlice(...a),
      ...createChatsSlice(...a),
      ...createLoreSlice(...a),
      ...createMediaSlice(...a),
      ...createProvidersSlice(...a),
      ...createMemorySlice(...a),
    }),
    {
      name: "fablechat-store",
      // Never throws when the browser's storage is full (see ./cacheStorage.ts)
      storage: createJSONStorage(() => cacheStorage(window.localStorage, (): boolean => {
        const s = useFableStore.getState();
        return s.syncReady && !s.lastSyncError;
      })),
      // A same-browser cache of the whole domain, not just settings: SQLite is
      // the durable copy, but StateSync only hydrates once /api/state answers,
      // and rendering an empty app until then reads as data loss. Transient UI
      // state lives in ./ui.ts and is deliberately absent.
      partialize: (state) => ({
        // The OpenRouter key lives encrypted on the server (see SecretsSync).
        // It is blanked here only once the server has confirmed it holds it —
        // before that, localStorage is the only copy and must keep it.
        providerSettings: serverHoldsSecrets
          ? { ...state.providerSettings, openrouter: { ...state.providerSettings.openrouter, apiKey: "" } }
          : state.providerSettings,
        characters: state.characters,
        chats: cachedChats(state.chats),
        personas: state.personas,
        activePersonaId: state.activePersonaId,
        customModels: state.customModels,
        lorebooks: state.lorebooks,
        scenarios: state.scenarios,
        openers: state.openers,
        presets: state.presets,
        defaultPresetId: state.defaultPresetId,
        globalInstructions: state.globalInstructions,
        imageJobs: state.imageJobs,
      }),
      // The polling loop that drives queued/generating jobs dies with the
      // page, so anything still in-flight after a reload can never finish —
      // mark it failed instead of spinning forever.
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        state.imageJobs = state.imageJobs.map((j) =>
          j.status === "queued" || j.status === "generating"
            ? { ...j, status: "failed" as const, error: "Interrupted by page reload" }
            : j
        );
      },
    }
  )
);
