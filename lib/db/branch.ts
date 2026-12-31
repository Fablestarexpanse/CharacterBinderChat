// ─── Memory branching ─────────────────────────────────────────────────────────
// "Branch from here" for a chat: the new chat starts with the memory the old one
// had at that message, not the memory it has now. Without this a branch made
// ten exchanges back would remember things that have not happened in its story.
//
// What is point-in-time and how:
//   • facts, entities, cards and commitments are filtered by the snapshot's
//     marks: the highest row ids that existed then, which stay exact when two
//     turns land in one second. Older snapshots have no marks, so their
//     timestamps are used as the cutoff instead. A fact superseded only AFTER the cutoff is restored to
//     current, because in the branch the thing that replaced it never occurred.
//   • relationship stats and core memory are current-state only, so they come
//     from the memory_snapshots row saved when that message's extraction
//     finished. Branching from the latest message copies the live values, so
//     changes made by hand since are kept. Branches from before snapshots existed (or from a message whose
//     extraction never finished) fall back to the live values and are reported
//     as `approximate` so the UI can say so instead of implying exactness.
//     A branch from before anything was remembered starts fresh.
//   • receipts of the kept turns come along with their undo journal, so the
//     branch neither reads those lines again nor is stuck with the last of them.
//
// Memory is otherwise chat-scoped and never carries over implicitly — this, like
// transferMemory, is an explicit user action.

import type { Database as DB } from "better-sqlite3";
import { remapChanges, type TurnChange } from "./turnUndo";

const now = () => Math.floor(Date.now() / 1000);

interface SnapshotData {
  core:  Array<{ character_id: string; data: string; version: number; updated_at: number }>;
  stats: Array<{
    observer_id: string; target_id: string; stat_name: string; value: number;
    decay_rate: number; rupture_recovery: number; last_updated: number;
  }>;
  /** What existed at that moment. Absent on snapshots saved before marks were. */
  marks?: { fact: number; card: number; commitment: number; open: number[]; entities: string[];
    /** Entities only some characters had heard of. Rows gain readers in place, so this is kept too. */
    hidden?: Record<string, string> };
}

export function saveMemorySnapshot(db: DB, chatId: string, messageId: string): void {
  const top = (table: string) => db.prepare(`SELECT COALESCE(MAX(id), 0) FROM ${table} WHERE chat_id = ?`).pluck().get(chatId) as number;
  const data: SnapshotData = {
    core: db.prepare("SELECT character_id, data, version, updated_at FROM core_memory WHERE chat_id = ?")
      .all(chatId) as SnapshotData["core"],
    stats: db.prepare(
      `SELECT observer_id, target_id, stat_name, value, decay_rate, rupture_recovery, last_updated
         FROM relationship_stats WHERE chat_id = ?`
    ).all(chatId) as SnapshotData["stats"],
    marks: {
      fact: top("facts"), card: top("memory_cards"), commitment: top("commitments"),
      open: db.prepare("SELECT id FROM commitments WHERE chat_id = ? AND status = 'active'").pluck().all(chatId) as number[],
      entities: db.prepare("SELECT id FROM entities WHERE chat_id = ?").pluck().all(chatId) as string[],
      hidden: Object.fromEntries(db.prepare("SELECT id, known_to FROM entities WHERE chat_id = ? AND known_to <> '[]'")
        .raw().all(chatId) as Array<[string, string]>),
    },
  };
  db.prepare(
    "INSERT OR REPLACE INTO memory_snapshots (chat_id, message_id, created_at, data) VALUES (?, ?, ?, ?)"
  ).run(chatId, messageId, now(), JSON.stringify(data));
}

export interface BranchMemoryInput {
  fromChatId: string;
  toChatId:   string;
  /** Ids of the SOURCE messages kept in the branch, oldest first. */
  keptMessageIds: string[];
  /**
   * Unix seconds: memory ingested after this is left out. Used when no snapshot
   * covers the branch point. null means "the branch point is the latest message",
   * so everything counts.
   */
  fallbackCutoff: number | null;
  /** Source message id → the id its copy has in the new chat. */
  messageIdMap: Record<string, string>;
}

export interface BranchMemoryResult {
  entities: number; facts: number; stats: number; cards: number; commitments: number;
  /** True when stats/core memory are live values rather than a snapshot. */
  approximate: boolean;
}

export function branchMemory(db: DB, input: BranchMemoryInput): BranchMemoryResult {
  const { fromChatId, toChatId, keptMessageIds, fallbackCutoff, messageIdMap } = input;
  const result: BranchMemoryResult = { entities: 0, facts: 0, stats: 0, cards: 0, commitments: 0, approximate: false };

  // Latest snapshot among the kept messages. Not for the latest message: that is now
  const findSnap = db.prepare("SELECT created_at, data FROM memory_snapshots WHERE chat_id = ? AND message_id = ?");
  let snap: { created_at: number; data: SnapshotData } | null = null;
  for (let i = keptMessageIds.length - 1; fallbackCutoff !== null && i >= 0 && !snap; i--) {
    const row = findSnap.get(fromChatId, keptMessageIds[i]) as { created_at: number; data: string } | undefined;
    if (row) {
      try { snap = { created_at: row.created_at, data: JSON.parse(row.data) as SnapshotData }; }
      catch { /* unreadable snapshot: treat as absent */ }
    }
  }

  const cutoff = snap ? snap.created_at : fallbackCutoff;
  const limit = cutoff ?? Number.MAX_SAFE_INTEGER;
  const marks = snap?.data.marks;
  /** Rows of a table that existed at the branch point. */
  const existing = (table: string, dated: string, mark?: number) => db
    .prepare(`SELECT * FROM ${table} WHERE chat_id = ? AND ${mark === undefined ? dated : "id"} <= ? ORDER BY id`)
    .all(fromChatId, mark ?? limit) as Array<Record<string, unknown> & { id: number }>;

  const tx = db.transaction(() => {
    // ── Facts: ingested by the cutoff, supersession restored when the superseder is dropped
    const facts = existing("facts", "t_ingested", marks?.fact) as Array<Record<string, unknown> & { id: number; superseded_by: number | null; t_valid_end: number | null }>;
    const kept = new Set(facts.map((f) => f.id));
    // "Who was there" gives someone who missed a change their own copy of the old fact, written
    // now but true since then. It belongs in the branch when the change it is about does.
    if (cutoff !== null) {
      const copies = db.prepare(`SELECT DISTINCT c.* FROM facts o JOIN facts c ON c.chat_id = o.chat_id AND c.id > o.id AND c.known_to != '[]'
          AND c.subject_id = o.subject_id AND c.predicate = o.predicate AND c.object_id IS o.object_id
          AND c.object_literal IS o.object_literal AND c.t_valid_start = o.t_valid_start
        WHERE o.chat_id = ? AND o.superseded_by IS NOT NULL AND o.id = ? ORDER BY c.id`);
      for (const o of [...facts]) {
        if (o.superseded_by === null || !kept.has(o.superseded_by)) continue;
        for (const c of copies.all(fromChatId, o.id) as typeof facts) if (!kept.has(c.id)) { kept.add(c.id); facts.push(c); }
      }
    }

    // ── Entities: those by the cutoff, plus any a copied fact points at (FK)
    const needed = new Set<string>();
    for (const f of facts) {
      needed.add(f.subject_id as string);
      if (f.object_id) needed.add(f.object_id as string);
    }
    const commitments = existing("commitments", "created_at", marks?.commitment);
    const cards = existing("memory_cards", "created_at", marks?.card);
    for (const c of commitments) {
      needed.add(c.promisor_id as string);
      if (c.promisee_id) needed.add(c.promisee_id as string);
    }
    const entities = (db
      .prepare("SELECT * FROM entities WHERE chat_id = ? ORDER BY created_at")
      .all(fromChatId)) as Array<{ id: string; type: string; name: string; description: string; created_at: number; known_to: string }>;
    const insEntity = db.prepare(
      "INSERT INTO entities (chat_id, id, type, name, description, created_at, known_to) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    for (const e of entities) {
      if ((marks ? marks.entities.includes(e.id) : e.created_at <= limit) || needed.has(e.id)) {
        insEntity.run(toChatId, e.id, e.type, e.name, e.description, e.created_at,
          marks?.hidden?.[e.id] ?? e.known_to);
        result.entities++;
      }
    }

    // ── Facts, remapping ids so superseded_by points inside the copy
    const insFact = db.prepare(
      `INSERT INTO facts (chat_id, subject_id, predicate, object_id, object_literal,
         t_valid_start, t_valid_end, t_ingested, confidence, importance, known_to, told_by, embedding, pinned, locked, superseded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    );
    const idMap = new Map<number, number>();
    for (const f of facts) {
      // The fact was replaced only after the branch point: in this timeline it
      // is still true, so reopen it.
      const reopened = f.superseded_by !== null && !kept.has(f.superseded_by);
      const info = insFact.run(
        toChatId, f.subject_id, f.predicate, f.object_id, f.object_literal,
        f.t_valid_start, reopened ? null : f.t_valid_end, f.t_ingested, f.confidence, f.importance,
        f.known_to, f.told_by, f.embedding, f.pinned, f.locked,
      );
      idMap.set(f.id, info.lastInsertRowid as number);
      result.facts++;
    }
    const setSup = db.prepare("UPDATE facts SET superseded_by = ? WHERE id = ?");
    for (const f of facts) {
      if (f.superseded_by !== null && idMap.has(f.superseded_by)) {
        setSup.run(idMap.get(f.superseded_by)!, idMap.get(f.id)!);
      }
    }

    // ── Commitments: one resolved only after the cutoff was still open then
    const insCommit = db.prepare(
      `INSERT INTO commitments (chat_id, promisor_id, promisee_id, description, status, created_at, resolved_at, known_to)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const commitmentIds = new Map<number, number>();
    for (const c of commitments) {
      const lateResolved = c.resolved_at !== null &&
        (marks ? marks.open.includes(c.id) : (c.resolved_at as number) > limit);
      const info = insCommit.run(
        toChatId, c.promisor_id, c.promisee_id, c.description,
        lateResolved ? "active" : c.status, c.created_at, lateResolved ? null : c.resolved_at, c.known_to,
      );
      commitmentIds.set(c.id, info.lastInsertRowid as number);
      result.commitments++;
    }

    // ── Scene cards
    const insCard = db.prepare(
      `INSERT INTO memory_cards (chat_id, title, content, tags, entity_ids, importance, embedding, created_at, updated_at, known_to)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const cardIds = new Map<number, number>();
    for (const c of cards) {
      const info = insCard.run(toChatId, c.title, c.content, c.tags, c.entity_ids, c.importance, c.embedding, c.created_at, c.updated_at, c.known_to);
      cardIds.set(c.id, info.lastInsertRowid as number);
      result.cards++;
    }

    // ── Stats and core memory: snapshot if there is one, else live. When nothing
    // was remembered yet, only what already stood then: live values are the future
    const fresh = !snap && fallbackCutoff !== null && !facts.length && !commitments.length && !cards.length;
    const asOf = fresh ? limit : Number.MAX_SAFE_INTEGER;
    result.approximate = !snap && !fresh && fallbackCutoff !== null;
    const core = snap
      ? snap.data.core
      : db.prepare("SELECT character_id, data, version, updated_at FROM core_memory WHERE chat_id = ? AND updated_at <= ?")
          .all(fromChatId, asOf) as SnapshotData["core"];
    const stats = snap
      ? snap.data.stats
      : db.prepare(
          `SELECT observer_id, target_id, stat_name, value, decay_rate, rupture_recovery, last_updated
             FROM relationship_stats WHERE chat_id = ? AND last_updated <= ?`
        ).all(fromChatId, asOf) as SnapshotData["stats"];

    const insCore = db.prepare(
      "INSERT INTO core_memory (chat_id, character_id, data, version, updated_at) VALUES (?, ?, ?, ?, ?)"
    );
    for (const r of core) insCore.run(toChatId, r.character_id, r.data, r.version, r.updated_at);

    const insStat = db.prepare(
      `INSERT INTO relationship_stats
         (chat_id, observer_id, target_id, stat_name, value, decay_rate, rupture_recovery, last_updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const s of stats) {
      insStat.run(toChatId, s.observer_id, s.target_id, s.stat_name, s.value, s.decay_rate, s.rupture_recovery ?? 0, s.last_updated);
      result.stats++;
    }

    // The branch inherits the snapshots of the messages it kept, re-keyed to
    // their new ids, so branching the branch from an earlier point stays exact.
    // Marks are row ids, so they become the copies' ids.
    const mapped = (ids: Map<number, number>, top: number) =>
      [...ids].reduce((max, [from, to]) => (from <= top ? Math.max(max, to) : max), 0);
    const putSnap = db.prepare("INSERT OR REPLACE INTO memory_snapshots (chat_id, message_id, created_at, data) VALUES (?, ?, ?, ?)");
    for (const oldId of keptMessageIds) {
      const newId = messageIdMap[oldId];
      const row = newId && findSnap.get(fromChatId, oldId) as { created_at: number; data: string } | undefined;
      if (!row) continue;
      let text = row.data;
      try {
        const data = JSON.parse(text) as SnapshotData;
        const m = data.marks;
        if (m) {
          data.marks = { ...m, fact: mapped(idMap, m.fact), card: mapped(cardIds, m.card), commitment: mapped(commitmentIds, m.commitment),
            open: m.open.flatMap((id) => commitmentIds.get(id) ?? []) };
          text = JSON.stringify(data);
        }
      } catch { /* unreadable snapshot: copied as it is, and treated as absent */ }
      putSnap.run(toChatId, newId, row.created_at, text);
    }

    const putReceipt = db.prepare(
      "INSERT INTO memory_receipts (chat_id, message_id, revision, predecessor, lines, undo) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const r of db.prepare("SELECT * FROM memory_receipts WHERE chat_id = ? ORDER BY rowid").all(fromChatId) as Array<
      { message_id: string; revision: string; predecessor: string; lines: string | null; undo: string | null }>) {
      const newId = messageIdMap[r.message_id];
      if (!newId) continue;
      const lines = r.lines && (JSON.parse(r.lines) as string[]).map((id) => messageIdMap[id] ?? id);
      const undo = r.undo && remapChanges(JSON.parse(r.undo) as TurnChange[],
        { facts: idMap, commitments: commitmentIds, memory_cards: cardIds });
      putReceipt.run(toChatId, newId, r.revision, messageIdMap[r.predecessor] ?? r.predecessor,
        lines && JSON.stringify(lines), undo && JSON.stringify(undo));
    }
  });
  tx();
  return result;
}
