// ─── Changes a reload would have lost ─────────────────────────────────────────
// The durable copy trails the tab by up to a few seconds, and on load it replaced
// the browser's own copy without a word: a line sent just before a refresh was gone.
// So the tab notes WHICH rows the server does not have yet (ids only; the rows
// themselves are in the localStorage cache), and the next load puts those back on
// top of what the server sent. Pure except for the two storage helpers.

import type { AppStatePatch, SyncedName } from "./stateDiff";
import type { Collections } from "./remote";

const KEY = "fablechat-unsaved";

export interface Unsaved {
  /** The database and revision the tab was on; ids mean nothing in another database */
  epoch: string | null;
  rev: number;
  upserts: Partial<Record<SyncedName, string[]>>;
  removals: Partial<Record<SyncedName, string[]>>;
  /** defaultPresetId / globalInstructions, when changed */
  singletons: string[];
}

export function noteUnsaved(epoch: string | null, rev: number, patch: AppStatePatch | null, singletons: string[]): void {
  try {
    if (!patch && singletons.length === 0) { localStorage.removeItem(KEY); return; }
    const upserts = Object.fromEntries(Object.entries(patch?.upserts ?? {}).map(([n, rows]) => [n, rows.map((r) => r.id)]));
    localStorage.setItem(KEY, JSON.stringify({ epoch, rev, upserts, removals: patch?.removals ?? {}, singletons } satisfies Unsaved));
  } catch { /* storage full or off: the save itself still goes out */ }
}

export function readUnsaved(): Unsaved | null {
  try {
    const u = JSON.parse(localStorage.getItem(KEY) ?? "null") as Unsaved | null;
    return u && typeof u.rev === "number" && u.upserts && u.removals && Array.isArray(u.singletons) ? u : null;
  } catch { return null; }
}

/**
 * The server's rows with the tab's unsaved ones laid back over them. `changed` holds
 * "collection:id" for rows the server changed after the tab last heard from it. Those
 * are kept, except a chat whose local copy is no older: the write that changed it may
 * have been this tab's own, on its way when the page closed.
 */
export function keepUnsaved(server: Collections, mine: Collections, unsaved: Unsaved, changed: Set<string>) {
  const next: Collections = {};
  const lost: Array<{ collection: SyncedName; id: string }> = [];
  const at = (r: unknown) => String((r as { updatedAt?: unknown }).updatedAt ?? "");

  for (const name of new Set([...Object.keys(unsaved.upserts), ...Object.keys(unsaved.removals)] as SyncedName[])) {
    const rows = [...(server[name] ?? [])];
    let touched = false;
    for (const id of unsaved.upserts[name] ?? []) {
      const local = mine[name]?.find((r) => r.id === id);
      const i = rows.findIndex((r) => r.id === id);
      if (!local || (i !== -1 && JSON.stringify(rows[i]) === JSON.stringify(local))) continue;
      const elsewhere = changed.has(`${name}:${id}`);
      // An older cached copy (another tab wrote it) never replaces a newer chat
      const stands = name === "chats" ? (i === -1 ? !elsewhere : at(local) >= at(rows[i])) : !elsewhere;
      if (!stands) { lost.push({ collection: name, id }); continue; }
      if (i !== -1) rows[i] = local; else if (name === "chats") rows.unshift(local); else rows.push(local);
      touched = true;
    }
    for (const id of unsaved.removals[name] ?? []) {
      const i = rows.findIndex((r) => r.id === id);
      if (i === -1 || changed.has(`${name}:${id}`) || mine[name]?.some((r) => r.id === id)) continue;
      rows.splice(i, 1);
      touched = true;
    }
    if (touched) next[name] = rows;
  }
  return { next, lost };
}
