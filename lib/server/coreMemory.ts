// ─── Core Memory as it is now (Drawer 2 → Drawer 1) ──────────────────────────
// Server-side only — the directory says so; it reaches SQLite directly.
// All operations are scoped by chatId — each chat is its own story.
//
// Feelings and open promises live in Drawer 2; the core memory document only
// shows them. Whoever reads a document for a character goes through liveCore, or
// they get the copy made at that character's own last reply: a promise the room
// heard since, or feelings that have faded since, would be missing.

import { getStore } from "@/lib/db";
import { knows } from "@/lib/db/audience";
import { bandOf } from "@/lib/chat/promptBuilder";
import type { CommitmentStatus, CoreMemory } from "@/lib/db/models";

/** Drawer 2 stats live on −100..100; Core Memory uses 0..100 with 50 as neutral. trust +42 → 71. */
const toCore = (value: number) => Math.round((value + 100) / 2);

/** The document with this character's feelings toward you and the open promises they know of, read now. */
export function liveCore(chatId: string, characterId: string, data: CoreMemory): CoreMemory {
  const store = getStore();

  // Direction is character -> player: relationship_with_user means how *this
  // character* feels about the user.
  const rel = { ...data.relationship_with_user };
  for (const [name, row] of Object.entries(store.queryStats(chatId, characterId, "player"))) {
    if (row) (rel as Record<string, number>)[name] = toCore(row.value);
  }

  // The rupture note keeps a wound present in the prompt even after the
  // numbers start to recover — otherwise the character forgives the moment
  // the stats do.
  const relationship_note = store.isRecentlyRuptured(chatId, characterId, "player")
    ? "Something between you was recently damaged. It has not fully healed — warmth returns slowly, and it colours how you respond."
    : null;

  const active = store.listAllCommitments(chatId, "active").filter((c) => knows(c.knownTo, characterId));
  const mine   = active.filter((c) => c.promisorId === characterId);
  const theirs = active.filter((c) => c.promisorId !== characterId);
  // Everyone else renders by display name, not raw entity id
  const label = (id: string): string =>
    store.getEntity(chatId, id)?.name ?? (id === "player" ? "the user" : id);
  // Turn about, newest first: listed one side after the other, a character with five
  // promises of their own never saw one of yours. All of them: the prompt picks its seven by
  // what is being talked about, and an old promise cut here could not come up when named.
  const active_commitments = active.flatMap((_, i) => [
    ...mine.slice(i, i + 1).map((c) => `You promised: ${c.description}`),
    ...theirs.slice(i, i + 1).map((c) => `${label(c.promisorId)} promised: ${c.description}`),
  ]);

  return { ...data, relationship_with_user: rel, relationship_note, active_commitments };
}

/**
 * Store what liveCore says, for the snapshot a branch starts from. Same version on
 * purpose: counted as an edit, marking a promise would throw away a turn being read.
 * The newest 20 promises will do here: a snapshot is kept per reply, and no prompt reads this list.
 */
export function syncToCore(chatId: string, characterId: string): void {
  const store = getStore();
  const existing = store.getCoreMemory(chatId, characterId);
  if (!existing) return;
  const now = liveCore(chatId, characterId, existing.data);
  store.setCoreMemory(chatId, { ...now, active_commitments: now.active_commitments.slice(0, 20), characterId, version: existing.version });
}

/**
 * How a character feels about others in the story ("Elias: trust low"), strongest
 * first. Their own feelings only. You have a line of your own, above. A reply is told
 * only those that matter to the scene (feelingsToShow).
 */
export function feelingsToward(chatId: string, characterId: string): string[] {
  const store = getStore();
  const people = new Map<string, { size: number; parts: string[] }>();
  for (const s of store.listStats(chatId, characterId)) {
    const band = bandOf(toCore(s.value));
    if (s.targetId === "player" || s.targetId === characterId || band === "neutral") continue;
    const p = people.get(s.targetId) ?? { size: 0, parts: [] };
    p.size = Math.max(p.size, Math.abs(s.value));
    p.parts.push(`${s.statName} ${band}`);
    people.set(s.targetId, p);
  }
  return [...people].sort((a, b) => b[1].size - a[1].size)
    .flatMap(([id, p]) => { const e = store.getEntity(chatId, id); return e ? [`${e.name}: ${p.parts.join(", ")}`] : []; });
}

/** Your word on one promise. */
export function setPromiseStatus(chatId: string, id: number, status: CommitmentStatus): boolean {
  const store = getStore();
  if (!store.listAllCommitments(chatId).some((c) => c.id === id)) return false;
  store.updateCommitmentStatus(chatId, id, status);
  for (const e of store.listEntities(chatId)) syncToCore(chatId, e.id);
  return true;
}
