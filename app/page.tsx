"use client";

import { useEffect } from "react";
import { useFableStore } from "@/lib/store";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { MobileBar, NavDrawer } from "@/components/sidebar/NavDrawer";
import { useNarrow } from "@/lib/hooks/useNarrow";
import { ChatArea } from "@/components/chat/ChatArea";
import { ChatsView } from "@/components/sections/ChatsView";
import { InspectorPanel } from "@/components/inspector/InspectorPanel";
import { SettingsView } from "@/components/sections/SettingsView";
import { LibraryView } from "@/components/sections/LibraryView";
import { LorebooksView } from "@/components/sections/LorebooksView";
import { ScenariosView } from "@/components/sections/ScenariosView";
import { OpenersView } from "@/components/sections/OpenersView";
import { ImageStudioView } from "@/components/sections/ImageStudioView";
import { GalleryView } from "@/components/sections/GalleryView";
import { WorkflowsView } from "@/components/sections/WorkflowsView";
import { PresetsView } from "@/components/sections/PresetsView";
import { GroupsView } from "@/components/sections/GroupsView";
import { GuideView } from "@/components/sections/GuideView";
import { firstVisit } from "@/lib/guide";
import { CharacterEditorDialog } from "@/components/characters/CharacterEditorDialog";
import { NewChatDialog } from "@/components/chat/NewChatDialog";
import { StateSync } from "@/components/StateSync";
import { SecretsSync } from "@/components/SecretsSync";
import { ProviderSettingsSync } from "@/components/ProviderSettingsSync";
import { RemoteChanges } from "@/components/RemoteChanges";
import { OutreachRunner } from "@/components/OutreachRunner";
import { CallScreen } from "@/components/phone/CallScreen";
import { DropImport } from "@/components/DropImport";
import { useHydrated } from "@/lib/hooks/useHydrated";
import { useUiStore } from "@/lib/store/ui";
import { sendJson } from "@/lib/api/client";

export default function Home() {
  const { activeChatId, syncReady, lastSyncError } = useFableStore();
  const { activeSection } = useUiStore();
  const narrow = useNarrow();
  // The persisted store rehydrates from localStorage before React's first
  // client render, so any returning user's state differs from the SSR HTML
  // (which only knows the seeds) — a guaranteed hydration mismatch. This is
  // a local-first app; skip SSR content entirely and render post-mount.
  const hydrated = useHydrated();

  // No open chat means we're browsing the list, which has nothing to inspect
  const showInspector = (activeSection === "chats" || activeSection === "archive") && !!activeChatId;

  // StateSync stays mounted at ONE position across the gate: it is what sets
  // syncReady, and returning it as a bare early return meant the root element
  // type changed the moment the flag flipped, remounting it and re-running the
  // whole hydrate-or-seed effect — a second GET /api/state and, on an empty
  // server, a second seed PUT.
  const ready = hydrated && syncReady;

  // The first time this browser opens FableChat it lands on the guide (lib/guide.ts)
  useEffect(() => {
    if (ready && firstVisit(window.localStorage)) useUiStore.getState().setActiveSection("guide");
  }, [ready]);

  // ── Lazy stat decay ────────────────────────────────────────────────────────
  // Once per session, apply Ebbinghaus decay. The server computes decay per-row
  // from each stat's own last_updated timestamp; this just decides whether a new
  // session began. It lives here rather than in ChatInput because Home is the
  // only mount point that is always alive — hosted in the composer, decay never
  // ran for a session that opened Settings or the Gallery and no chat.
  useEffect(() => {
    const LAST_SESSION_KEY = "fablechat:lastSessionAt";
    const now = Date.now();
    const lastStr = localStorage.getItem(LAST_SESSION_KEY);
    localStorage.setItem(LAST_SESSION_KEY, String(now));

    if (!lastStr) return; // first ever session — nothing to decay yet
    if (now - Number(lastStr) < 15 * 60 * 1000) return; // same sitting, skip

    // Fire-and-forget by design — nothing waits on decay — but through
    // sendJson so a rejected request is a warning rather than a success: the
    // bare fetch only caught network errors, so a 500 looked like it worked.
    sendJson("POST", "/api/drawer/stats/decay")
      .catch((e: Error) => console.warn("[decay]", e.message));
  }, []);

  return (
    <div className="flex h-dvh w-screen overflow-hidden">
      {/* Hydrates from SQLite on load, then mirrors edits back (debounced) */}
      <StateSync />
      {/* Keeps the OpenRouter key encrypted on the server, out of localStorage */}
      <SecretsSync />
      {/* Keeps the chat-model settings (addresses, default model…) on the server too */}
      <ProviderSettingsSync />
      {/* Characters you allowed to reach out (off unless Contact & media is on) */}
      <OutreachRunner />
      <CallScreen />
      {/* Says what an agent or another device changed, with Undo */}
      <RemoteChanges />
      {/* Fixed rather than in-flow: the root here is a flex row, so a block
          banner would become a flex child and squeeze the sidebar. */}
      {lastSyncError && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-50 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-600">
          Changes are not being saved — {lastSyncError}
        </div>
      )}
      {!ready ? null : <>
      {/* Below 768 px the sidebar is a drawer opened from a slim top bar */}
      {narrow ? <NavDrawer /> : <Sidebar />}

      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
      {narrow && <MobileBar />}
      <main className="flex flex-1 min-w-0 min-h-0 overflow-hidden">
        {activeSection === "chats" && (activeChatId ? <ChatArea /> : <ChatsView />)}
        {activeSection === "archive" && (activeChatId ? <ChatArea /> : <ChatsView archived />)}
        {activeSection === "guide" && <GuideView />}
        {activeSection === "characters" && <LibraryView />}
        {activeSection === "settings" && <SettingsView />}
        {activeSection === "groups" && <GroupsView />}
        {activeSection === "lorebooks" && <LorebooksView />}
        {activeSection === "scenarios" && <ScenariosView />}
        {activeSection === "openers" && <OpenersView />}
        {activeSection === "presets" && <PresetsView />}
        {activeSection === "image-studio" && <ImageStudioView />}
        {activeSection === "gallery" && <GalleryView />}
        {activeSection === "workflows" && <WorkflowsView />}

        {showInspector && <InspectorPanel />}
      </main>
      </div>

      {/* Global — openable from the Library and the inspector */}
      <CharacterEditorDialog />

      {/* New-chat builder — opened by the sidebar's New Chat button */}
      <NewChatDialog />

      {/* Window-wide drag-and-drop for CharacterBinder PNG / JSON cards */}
      <DropImport />
      </>}
    </div>
  );
}
