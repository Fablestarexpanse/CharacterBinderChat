"use client";

import { useFableStore } from "@/lib/store";
import { useInspectedCharacter, noCharacterText } from "@/lib/hooks/useInspectedCharacter";
import { Brain } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { FactsView }         from "./memory/FactsView";
import { RelationshipsView } from "./memory/RelationshipsView";
import { PromisesView }      from "./memory/PromisesView";
import { EntitiesView }      from "./memory/EntitiesView";
import { saveBlob } from "@/lib/utils";
import { getJson } from "@/lib/api/client";
import { Section } from "./Section";
import { linkable } from "@/lib/chat/linkedChats";
import { readChatIntoMemory, stopReadingMemory, writeJournal } from "@/lib/chat/generation";
import { settledWindow } from "@/lib/chat/attendance";
import { useUiStore } from "@/lib/store/ui";

type MemorySubTab = "facts" | "relationships" | "promises" | "entities";

const MEMORY_SUB_TABS: { id: MemorySubTab; label: string }[] = [
  { id: "relationships", label: "Relationships" },
  { id: "facts",         label: "Facts" },
  { id: "promises",      label: "Promises" },
  { id: "entities",      label: "Entities" },
];

export function MemoryTab() {
  const { extractionVersion, isExtracting, lastExtractionError } = useFableStore();
  const { chat, character, deleted } = useInspectedCharacter();

  const [memorySubTab, setMemorySubTab] = useState<MemorySubTab>("relationships");
  const [exportError, setExportError] = useState<string | null>(null);

  if (!character) {
    return (
      <div className="p-4 text-center text-sm text-[var(--muted-fg)]">
        {noCharacterText(deleted)}
      </div>
    );
  }

  return (
    <div className="p-4 space-y-4">
      <ReadIntoMemory />
      <Journal />
      <LinkedChats />

      {/* Knowledge graph section */}
      <div>
        {/* Section header */}
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5">
            <Brain className="h-3 w-3 text-[var(--muted-fg)]" />
            <span className="text-[10px] font-semibold text-[var(--muted-fg)] uppercase tracking-wider">
              Knowledge Graph
            </span>
            {isExtracting && (
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--purple)] animate-pulse" />
            )}
          </div>
        </div>

        {/* Last extraction failure — otherwise a broken pipeline is invisible */}
        {lastExtractionError && (
          <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[10px] text-red-600">
            Last memory update failed — {lastExtractionError}
          </div>
        )}

        {/* Segmented control */}
        <div className="flex rounded-lg border border-[var(--border)] overflow-hidden mb-3 bg-[var(--muted)]">
          {MEMORY_SUB_TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setMemorySubTab(tab.id)}
              className={`flex-1 py-1 text-[10px] font-medium transition-colors ${
                memorySubTab === tab.id
                  ? "bg-[var(--card)] text-[var(--purple-fg)] shadow-sm"
                  : "text-[var(--muted-fg)] hover:text-[var(--foreground)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Sub-views — all scoped to this chat's memory */}
        {memorySubTab === "facts" && chat && (
          <FactsView
            chatId={chat.id}
            characterId={character.id}
            extractionVersion={extractionVersion}
            isExtracting={isExtracting}
          />
        )}
        {memorySubTab === "relationships" && chat && (
          <RelationshipsView
            chatId={chat.id}
            characterId={character.id}
            extractionVersion={extractionVersion}
          />
        )}
        {memorySubTab === "promises" && chat && (
          <PromisesView key={`${chat.id}:${character.id}`} chatId={chat.id} characterId={character.id} extractionVersion={extractionVersion} />
        )}
        {memorySubTab === "entities" && chat && (
          <EntitiesView
            chatId={chat.id}
            extractionVersion={extractionVersion}
          />
        )}
      </div>

      {/* Export the whole graph for this chat */}
      {chat && (
        <Button
          variant="outline"
          size="sm"
          className="w-full text-xs"
          onClick={() => {
            // Through getJson so a failed read throws instead of being saved:
            // the unguarded version wrote the 500's own {"ok":false,...} body
            // into the user's export file.
            getJson<unknown>(`/api/drawer/entities?chatId=${encodeURIComponent(chat.id)}`)
              .then((d) => saveBlob(
                new Blob([JSON.stringify(d, null, 2)], { type: "application/json" }),
                "fablestore-export.json"
              ))
              .catch((e: Error) => setExportError(e.message));
          }}
        >
          Export Graph JSON
        </Button>
      )}

      {exportError && (
        <p className="text-[10px] text-red-600">Export failed — {exportError}</p>
      )}
    </div>
  );
}

/** A character's journal in this chat (lib/chat/journal.ts): the switch, what they wrote, and "write today's now" */
function Journal() {
  const { chats, activeChatId, setJournal } = useFableStore();
  const { character } = useInspectedCharacter();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const chat = chats.find((c) => c.id === activeChatId);
  if (!chat || !character) return null;
  const entries = chat.journal?.[character.id];
  return (
    <Section title={`Journal${entries?.length ? ` (${entries.length})` : ""}`} defaultOpen={!!entries}>
      <label className="flex items-center gap-2 text-[11px] cursor-pointer">
        <input type="checkbox" className="h-3.5 w-3.5 accent-[var(--purple)]" checked={!!entries} aria-label={`${character.name} keeps a journal`}
          onChange={(e) => { setSaid(null); setJournal(chat.id, character.id, e.target.checked); }} />
        <span>{character.name} keeps a journal</span>
      </label>
      <div className="text-[10px] text-[var(--muted-fg)]">
        Once a day of talking at most, they write a few lines about that day from what was said, and remember it like a scene. An entry is never rewritten. It is written when you next talk on a later day, or now with the button.
      </div>
      {entries && (
        <>
          {[...entries].reverse().map((e) => (
            <div key={e.day} className="rounded-md border border-[var(--border)] px-2 py-1.5">
              <div className="text-[10px] font-semibold text-[var(--muted-fg)]">{e.day}</div>
              <p className="text-[11px] leading-snug">{e.text}</p>
            </div>
          ))}
          <Button variant="outline" size="sm" disabled={busy} onClick={async () => {
            setBusy(true); setSaid(null);
            const why = await writeJournal(chat.id, character.id);
            setSaid(why); setBusy(false);
          }}>{busy ? "Writing…" : "Write today's entry now"}</Button>
          {said && <div role="status" className="text-[10px] text-[var(--muted-fg)]">{said}</div>}
        </>
      )}
    </Section>
  );
}

/** Other chats this one reads memory from (lib/chat/linkedChats.ts). Shown only when there is one to link. */
function LinkedChats() {
  const { chats, activeChatId, setChatLinks } = useFableStore();
  const chat = chats.find((c) => c.id === activeChatId);
  if (!chat) return null;
  const others = linkable(chat, chats);
  if (!others.length) return null;
  const on = chat.linkedChatIds ?? [];
  return (
    <Section title={`Other conversations${on.length ? ` (${on.length} linked)` : ""}`} defaultOpen={on.length > 0}>
      <div className="text-[10px] text-[var(--muted-fg)]">
        Tick a chat and a character who is in both remembers a little of it here: a few facts and scenes, marked as another conversation. Nothing is copied, and unticking removes it at once. The first three ticked are read.
      </div>
      {others.map((c) => (
        <label key={c.id} className="flex items-center gap-2 text-[11px] cursor-pointer">
          <input type="checkbox" className="h-3.5 w-3.5 accent-[var(--purple)]" checked={on.includes(c.id)}
            onChange={(e) => setChatLinks(chat.id, e.target.checked ? [...on, c.id] : on.filter((id) => id !== c.id))} />
          <span className="truncate">{c.name}{c.archived ? " (archived)" : ""}</span>
        </label>
      ))}
    </Section>
  );
}

/** An imported chat has no memory until it is read (readChatIntoMemory). Shown until it has all been read. */
function ReadIntoMemory() {
  const { chats, activeChatId } = useFableStore();
  const state = useUiStore((s) => s.memoryReading);
  const chat = chats.find((c) => c.id === activeChatId);
  if (!chat?.imported) return null;
  const replies = chat.messages.filter((m) => settledWindow(chat, m.id));
  const done = replies.findIndex((m) => m.id === chat.imported!.readUpTo) + 1;
  const mine = state?.chatId === chat.id ? state : null, busy = !!state?.running;
  if (!replies.length || (done >= replies.length && !mine?.error)) return null;
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 space-y-2">
      <div className="text-[11px] font-semibold text-[var(--foreground)]">This chat was imported</div>
      <div className="text-[10px] text-[var(--muted-fg)]">
        Memory has read {done} of its {replies.length} replies. Reading goes through the chat from the start on your memory model, about as fast as playing it would have been, so a long chat takes a while. You can stop and carry on later; keep this tab open while it runs.
      </div>
      <div className="h-1.5 rounded bg-[var(--muted)] overflow-hidden"><div className="h-full bg-[var(--purple)]" style={{ width: `${(done / replies.length) * 100}%` }} /></div>
      {mine?.error && <div className="text-[10px] text-red-600">Stopped: {mine.error}</div>}
      {mine?.running
        ? <Button size="sm" variant="outline" className="w-full text-xs" onClick={stopReadingMemory}>Stop</Button>
        : <Button size="sm" className="w-full text-xs" disabled={busy} onClick={() => void readChatIntoMemory(chat.id)}>
            {done ? "Carry on reading into memory" : "Read this chat into memory"}
          </Button>}
    </div>
  );
}
