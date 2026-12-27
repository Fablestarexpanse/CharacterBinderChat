"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useFableStore } from "@/lib/store";
import { sendJson } from "@/lib/api/client";
import type { DrawerPromise } from "@/lib/api/dto";
import { useDrawerRead } from "@/lib/hooks/useDrawerRead";
import { formatAgeFromUnixSeconds } from "./utils";

const ENDED = { fulfilled: "kept", broken: "broken", forgotten: "dropped" } as const;
const CHOICES = [
  ["fulfilled", "Kept", "It was done"],
  ["broken", "Broken", "It will never be done"],
  ["forgotten", "Drop", "Not really a promise, or no longer matters"],
] as const;

/** Every promise the character knows of. The app misjudges some, so each can be put right here. */
export function PromisesView({ chatId, characterId, extractionVersion }: { chatId: string; characterId: string; extractionVersion: number }) {
  const bumpExtraction = useFableStore((s) => s.bumpExtraction);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const { data, error, loading } = useDrawerRead<{ promises: DrawerPromise[] }>(
    `${chatId}:${characterId}:${extractionVersion}`,
    `/api/drawer/promises?chatId=${encodeURIComponent(chatId)}&characterId=${encodeURIComponent(characterId)}`);
  const promises = data?.promises ?? [];
  const open = promises.filter((p) => p.status === "active");
  const ended = promises.filter((p) => p.status !== "active").sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0));

  const mark = async (id: number, status: DrawerPromise["status"]) => {
    setBusyId(id);
    setWriteError(null);
    try {
      await sendJson("PATCH", "/api/drawer/promises", { chatId, id, status });
      bumpExtraction();
    } catch (e) {
      setWriteError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const list = (items: DrawerPromise[]) => items.map((p) => (
    <div key={p.id} className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2.5 space-y-1.5">
      <p className="text-[11px] text-[var(--foreground)] leading-snug break-words">
        <span className="font-medium text-[var(--purple-fg)]">{p.promisor} promised</span> {p.description}
      </p>
      <div className="flex items-center gap-1 flex-wrap">
        {p.status !== "active" && <Badge variant="default">{ENDED[p.status]}</Badge>}
        <span className="text-[10px] text-[var(--muted-fg)] mr-auto">{formatAgeFromUnixSeconds(p.resolvedAt ?? p.createdAt)}</span>
        {p.status === "active"
          ? CHOICES.map(([status, label, title]) => (
            <Button key={status} variant="outline" size="sm" className="h-6 px-2 text-[10px]" title={title}
              disabled={busyId === p.id} onClick={() => mark(p.id, status)}>{label}</Button>
          ))
          : <Button variant="outline" size="sm" className="h-6 px-2 text-[10px]" title="Still to be done: put it back on the open list"
              disabled={busyId === p.id} onClick={() => mark(p.id, "active")}>Reopen</Button>}
      </div>
    </div>
  ));

  return (
    <div className="space-y-2">
      {(error || writeError) && <div role="alert" className="text-[10px] text-red-600 bg-red-50 rounded p-2">{writeError ?? error}</div>}
      {loading && <p className="text-[11px] text-[var(--muted-fg)]">Loading…</p>}
      {data && promises.length === 0 && (
        <p className="text-[11px] text-[var(--muted-fg)] italic">No promises yet. They are picked up from the story as it goes.</p>
      )}
      {open.length > 0 && <p className="text-[10px] text-[var(--muted-fg)]">{open.length} open</p>}
      {list(open)}
      {ended.length > 0 && <p className="text-[10px] text-[var(--muted-fg)] pt-1">{ended.length} settled</p>}
      {list(ended)}
    </div>
  );
}
