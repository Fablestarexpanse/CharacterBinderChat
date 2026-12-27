"use client";

import { useState } from "react";
import { Users } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { correctAttendance, stretches } from "@/lib/chat/presence";
import { useFableStore } from "@/lib/store";

/** Who was there, stretch by stretch, and a way to put it right. Mounted only while open. */
export function PresenceDialog({ chatId, onClose }: { chatId: string; onClose: () => void }) {
  const chat = useFableStore((s) => s.chats.find((c) => c.id === chatId));
  const characters = useFableStore((s) => s.characters);
  const personas = useFableStore((s) => s.personas);
  const activePersonaId = useFableStore((s) => s.activePersonaId);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [from, setFrom] = useState<string | null>(null);
  const [who, setWho] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  if (!chat) return null;

  const members = (chat.memberIds ?? []).flatMap((id) => characters.find((c) => c.id === id) ?? []);
  const parts = stretches(chat);
  const all = parts.flatMap((p) => p.lines);
  const you = personas.find((p) => p.id === activePersonaId)?.name ?? "You";
  const names = (ids: string[]) => ids.length === members.length ? "Everyone"
    : members.filter((m) => ids.includes(m.id)).map((m) => m.name).join(", ") || "Nobody else";

  const pick = (ids: string[], present: string[]) => { setPicked(new Set(ids)); setWho(present); setSaid(null); };
  const pickLine = (id: string, present: string[], shift: boolean) => {
    const a = all.findIndex((m) => m.id === from), b = all.findIndex((m) => m.id === id);
    if (shift && a >= 0) { pick(all.slice(Math.min(a, b), Math.max(a, b) + 1).map((m) => m.id), who); return; }
    setFrom(id);
    if (picked.has(id)) setPicked(new Set([...picked].filter((x) => x !== id)));
    else if (picked.size) setPicked(new Set([...picked, id]));
    else pick([id], present);
  };
  const save = async () => {
    setBusy(true);
    try {
      const n = await correctAttendance(chatId, [...picked], who);
      setSaid({ text: `Saved. ${n ? `${n} saved ${n === 1 ? "memory" : "memories"} changed with it.` : "No saved memories needed changing."}` });
      setPicked(new Set());
    } catch (e) {
      setSaid({ text: `Not saved: ${e instanceof Error ? e.message : String(e)}`, bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl p-5">
        <DialogTitle className="flex items-center gap-2"><Users className="h-4 w-4 text-[var(--purple-fg)]" />Who was there</DialogTitle>
        <p className="mt-1 text-xs text-[var(--muted-fg)]">
          Pick lines, then say who was in the room. Anyone left out no longer knows what was said, or what was remembered from it.
          Shift-click picks everything in between. Texts, calls and whispers are not listed.
        </p>
        <div className="mt-3 flex-1 overflow-y-auto space-y-3 pr-1">
          {parts.length === 0 && <div className="text-xs text-[var(--muted-fg)]">Nothing has been said yet.</div>}
          {parts.map((p) => (
            <section key={p.lines[0].id}>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-1">
                <span className="text-xs font-semibold text-[var(--foreground)]">{names(p.who)}
                  <span className="font-normal text-[var(--muted-fg)]"> · {p.lines.length} {p.lines.length === 1 ? "line" : "lines"}</span></span>
                <Button variant="ghost" size="sm" className="h-6 text-[11px]" onClick={() => pick(p.lines.map((m) => m.id), p.who)}>Pick all</Button>
              </div>
              {p.lines.map((m) => (
                <button key={m.id} aria-pressed={picked.has(m.id)} onClick={(e) => pickLine(m.id, p.who, e.shiftKey)}
                  className={`block w-full truncate rounded px-2 py-1 text-left text-xs cursor-pointer select-none ${
                    picked.has(m.id) ? "bg-[var(--purple-light)] text-[var(--purple-fg)]" : "text-[var(--foreground)] hover:bg-[var(--muted)]"}`}>
                  <span className="font-medium">{m.role === "user" ? you : characters.find((c) => c.id === m.characterId)?.name ?? "Narrator"}:</span> {m.content}
                </button>
              ))}
            </section>
          ))}
        </div>
        {said && <div role={said.bad ? "alert" : "status"} className={`mt-2 text-xs ${said.bad ? "text-red-600" : "text-[var(--muted-fg)]"}`}>{said.text}</div>}
        {picked.size > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-3">
            <span className="text-xs text-[var(--muted-fg)]">There for {picked.size === 1 ? "this line" : `these ${picked.size} lines`}:</span>
            {members.map((m) => {
              const here = who.includes(m.id);
              return (
                <button key={m.id} aria-pressed={here} onClick={() => setWho(here ? who.filter((x) => x !== m.id) : [...who, m.id])}
                  className={`flex items-center gap-1 rounded-full pl-0.5 pr-2 py-0.5 text-[11px] cursor-pointer ${here
                    ? "bg-[var(--purple-light)] text-[var(--purple-fg)] ring-1 ring-[var(--purple)]" : "bg-[var(--muted)] text-[var(--muted-fg)] line-through"}`}>
                  <Avatar name={m.name} src={m.avatar} size="xs" />{m.name}
                </button>
              );
            })}
            <Button variant="purple" size="sm" className="ml-auto" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button>
            <span className="basis-full text-[10px] text-[var(--muted-fg)]">Whoever says a line always counts as there for it.</span>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
