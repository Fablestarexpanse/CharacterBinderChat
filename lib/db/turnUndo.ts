// ─── Taking one memory turn back ──────────────────────────────────────────────
// Each settled turn keeps a journal of the rows it touched, as they were before
// and after it. Taking the turn back puts the "before" rows in place, but only
// where the row still says what the turn left there: anything changed by hand
// since is the user's word and stays. Stats are numbers that keep moving, so a
// changed one loses only this turn's share.
//
// Turns come back newest first (FableStore.undoLastTurn). Reversing an older one
// would mean replaying everything after it.

import type { Database as DB } from "better-sqlite3";

type Row = Record<string, string | number | null>;
type Table = "facts" | "commitments" | "memory_cards" | "entities" | "relationship_stats" | "core_memory";
export interface TurnChange { t: Table; before: Row | null; after: Row }

// `cols` is everything restored (never the embedding, which no turn rewrites).
// `own` is what counts as the row's meaning when asking whether a hand changed it.
const SHAPE: Record<Table, { key: string[]; cols: string[]; own: string[] }> = {
  facts: {
    key: ["id"],
    cols: ["subject_id", "predicate", "object_id", "object_literal", "t_valid_start", "t_valid_end", "t_ingested",
      "confidence", "importance", "known_to", "told_by", "pinned", "locked", "superseded_by"],
    own: ["subject_id", "predicate", "object_id", "object_literal", "pinned", "locked", "superseded_by"],
  },
  commitments: {
    key: ["id"],
    cols: ["promisor_id", "promisee_id", "description", "status", "created_at", "resolved_at", "known_to"],
    own: ["promisor_id", "promisee_id", "description", "status"],
  },
  memory_cards: {
    key: ["id"],
    cols: ["title", "content", "tags", "entity_ids", "importance", "known_to", "created_at", "updated_at"],
    own: ["title", "content", "tags"],
  },
  entities: { key: ["id"], cols: ["type", "name", "description", "created_at", "known_to"], own: ["type", "name", "description"] },
  relationship_stats: {
    key: ["observer_id", "target_id", "stat_name"],
    cols: ["value", "decay_rate", "rupture_recovery", "last_updated"],
    own: ["value", "rupture_recovery"],
  },
  core_memory: { key: ["character_id"], cols: ["data", "version", "updated_at"], own: ["data"] },
};
const NAMES = Object.keys(SHAPE) as Table[];

type Image = Map<Table, Map<string, Row>>;
const same = (a: Row, b: Row, cols: string[]) => cols.every((c) => a[c] === b[c]);

/** Every memory row of a chat, keyed. Taken before and after a turn is applied. */
export function memoryImage(db: DB, chatId: string): Image {
  return new Map(NAMES.map((t) => {
    const { key, cols } = SHAPE[t];
    const rows = db.prepare(`SELECT ${[...key, ...cols].join(", ")} FROM ${t} WHERE chat_id = ?`).all(chatId) as Row[];
    return [t, new Map(rows.map((r) => [JSON.stringify(key.map((k) => r[k])), r]))];
  }));
}

export function turnChanges(was: Image, is: Image): TurnChange[] {
  return NAMES.flatMap((t) => [...is.get(t)!].flatMap(([key, after]) => {
    const before = was.get(t)!.get(key) ?? null;
    return before && same(before, after, SHAPE[t].cols) ? [] : [{ t, before, after }];
  }));
}

/** Remove the live copies, made after `factId`, of the facts `factId` replaced. For when those are about to be revived. */
export function dropCopiesOfClosed(db: DB, chatId: string, factId: number): void {
  db.prepare(`DELETE FROM facts WHERE id IN (SELECT c.id FROM facts o JOIN facts c ON c.chat_id = o.chat_id AND c.id > @id
      AND c.superseded_by IS NULL AND c.subject_id = o.subject_id AND c.predicate = o.predicate AND c.object_id IS o.object_id
      AND c.object_literal IS o.object_literal AND c.known_to != '[]'
      AND (o.known_to = '[]' OR NOT EXISTS (SELECT 1 FROM json_each(c.known_to) k
        WHERE k.value != 'player' AND k.value NOT IN (SELECT value FROM json_each(o.known_to))))
    WHERE o.chat_id = @chat AND o.superseded_by = @id)`).run({ id: factId, chat: chatId });
}

/** Reverse a turn's changes. Call inside a transaction. */
export function undoChanges(db: DB, chatId: string, changes: TurnChange[]): void {
  const where = (t: Table) => ["chat_id", ...SHAPE[t].key].map((k) => `${k} = ?`).join(" AND ");
  const at = (c: TurnChange) => [chatId, ...SHAPE[c.t].key.map((k) => c.after[k])];
  const write = (c: TurnChange, row: Row, cols = SHAPE[c.t].cols) =>
    db.prepare(`UPDATE ${c.t} SET ${cols.map((k) => `${k} = ?`).join(", ")} WHERE ${where(c.t)}`).run(...cols.map((k) => row[k]), ...at(c));
  const remove = (c: TurnChange) => db.prepare(`DELETE FROM ${c.t} WHERE ${where(c.t)}`).run(...at(c));

  const live = changes.flatMap((c) => {
    const row = db.prepare(`SELECT * FROM ${c.t} WHERE ${where(c.t)}`).get(...at(c)) as Row | undefined;
    return row ? [{ ...c, now: row, untouched: same(row, c.after, SHAPE[c.t].own) }] : [];
  });
  const keptFacts = new Set(live.filter((c) => c.t === "facts" && !c.before && !c.untouched).map((c) => c.after.id));

  // What a fact of this turn replaced is about to be true again for everyone who knew it, so
  // copies a later "Who was there" made for those who missed the change have no more to say
  for (const c of live) if (c.t === "facts" && !c.before && c.untouched) dropCopiesOfClosed(db, chatId, Number(c.after.id));

  // Rows the turn changed go back first, so nothing still points at a row it added
  for (const c of live) {
    if (c.t === "relationship_stats") {
      if (c.untouched) { if (c.before) write(c, c.before); else remove(c); }
      else {
        const value = Number(c.now.value) - (Number(c.after.value) - Number(c.before?.value ?? 0));
        // A wound this turn opened closes with it, however much of it has healed since
        const recovery = Number(c.now.rupture_recovery) - (Number(c.after.rupture_recovery) - Number(c.before?.rupture_recovery ?? 0));
        write(c, { value: Math.max(-100, Math.min(100, value)), rupture_recovery: Math.max(0, recovery) }, ["value", "rupture_recovery"]);
      }
    } else if (c.t === "core_memory") {
      undoCore(c, (row) => write(c, row), () => remove(c));
    } else if (c.before && c.untouched && !(c.t === "facts" && keptFacts.has(c.after.superseded_by))) {
      write(c, c.before);
    }
  }
  for (const c of live) {
    if (c.before || !c.untouched) continue;
    if (c.t === "facts") {
      // As deleteFact: whatever this fact replaced is true again
      db.prepare("UPDATE facts SET t_valid_end = NULL, superseded_by = NULL WHERE superseded_by = ? AND chat_id = ?").run(c.after.id, chatId);
      remove(c);
    } else if (c.t === "commitments" || c.t === "memory_cards") remove(c);
  }
  // Entities last, and only those nothing else has come to rely on
  const used = db.prepare(
    `SELECT EXISTS (SELECT 1 FROM facts WHERE chat_id = @chat AND (subject_id = @id OR object_id = @id))
         OR EXISTS (SELECT 1 FROM commitments WHERE chat_id = @chat AND (promisor_id = @id OR promisee_id = @id))
         OR EXISTS (SELECT 1 FROM relationship_stats WHERE chat_id = @chat AND (observer_id = @id OR target_id = @id))`
  ).pluck();
  for (const c of live) {
    if (c.t === "entities" && !c.before && c.untouched && !used.get({ chat: chatId, id: c.after.id })) remove(c);
  }
}

/** Core memory is one document, so it is put back field by field. */
function undoCore(c: TurnChange & { now: Row }, write: (row: Row) => void, remove: () => void): void {
  if (!c.before) { if (c.now.data === c.after.data) remove(); return; }
  let before: Record<string, unknown>, after: Record<string, unknown>, now: Record<string, unknown>;
  try { [before, after, now] = [c.before, c.after, c.now].map((r) => JSON.parse(String(r.data))); }
  catch { return; } // unreadable now: getCoreMemory already treats it as absent
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === "version" || key === "updatedAt" || JSON.stringify(now[key]) !== JSON.stringify(after[key])) continue;
    if (key in before) now[key] = before[key]; else delete now[key];
  }
  // The version only ever goes up: a rewrite in flight compares it to know it is stale
  const version = Number(c.now.version) + 1;
  write({ data: JSON.stringify({ ...now, version }), version, updated_at: Math.floor(Date.now() / 1000) });
}

/** The same journal for a branch, whose rows have ids of their own. */
export function remapChanges(changes: TurnChange[], ids: Partial<Record<Table, Map<number, number>>>): TurnChange[] {
  return changes.flatMap((c) => {
    const map = ids[c.t];
    if (!map) return [c];
    const id = map.get(Number(c.after.id));
    if (id === undefined) return [];
    const move = (r: Row): Row => ({ ...r, id,
      ...("superseded_by" in r ? { superseded_by: map.get(Number(r.superseded_by)) ?? null } : {}) });
    return [{ t: c.t, before: c.before && move(c.before), after: move(c.after) }];
  });
}
