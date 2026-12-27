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
