// ─── FableStore (TypeScript) ──────────────────────────────────────────────────
// TypeScript port of fable_drawer2/db.py using better-sqlite3.
// All operations are synchronous (better-sqlite3 is sync-first).

import Database, { type Database as DB } from "better-sqlite3";
import fs from "fs";
import path from "path";
import { CREATE_TABLES_SQL } from "./schema";
import {
  rowToEntity, rowToFact, rowToStat, rowToMemoryCard, rowToCommitment,
} from "./rows";
import { isSingleValued, normPredicate, objectKey, predicateFamily } from "./predicates";
import { covers, knows, overlaps, union, without, notThere } from "./audience";
import { bufferToVec, cosine } from "@/lib/llm/embeddings";
import { contentWords, jaccard, normalizeText } from "@/lib/text/overlap";
import type { PersistedAppState } from "@/lib/types";
import { saveHistory, getHistory, getHistoryGroup, deleteHistory, recordEvent } from "./appHistory";
import {
  getAppState, replaceAppState, patchAppState, countAfterPatch, currentRev, getChangesSince, getEpoch,
  type AppStatePatchInput,
} from "./appState";
import { listMemorySources, transferMemory } from "./transfer";
import { dropCopiesOfClosed, memoryImage, turnChanges, undoChanges, type TurnChange } from "./turnUndo";
import { correctPresence, type PresenceChange } from "./presence";
import type { ChapterRows } from "@/lib/chat/chapters";
import { saveMemorySnapshot, branchMemory, type BranchMemoryInput } from "./branch";
import type {
  DbEntity,
  DbFact,
  DbRelationshipStat,
  DbMemoryCard,
  DbCommitment,
  DbCoreMemory,
  CoreMemory,
  EntityType,
  StatName,
  CommitmentStatus,
  CharacterSummaryData,
} from "./models";
import { DEFAULT_DECAY_RATES } from "./models";
import { migrateToChatScoped } from "./migrate";
import { writeBackup } from "./backup";
import { putAsset, getAsset, gcAssets, referencedAssets, decodeDataUrl, assetUrl } from "./assets";

const APP_TABLES: Record<string, string> = {
  characters: "app_characters", chats: "app_chats", personas: "app_personas",
  lorebooks: "app_lorebooks", scenarios: "app_scenarios", openers: "app_openers", presets: "app_presets",
};

function now(): number {
  return Math.floor(Date.now() / 1000);
}

// ─── FableStore ───────────────────────────────────────────────────────────────

/** What one settled turn read: `revision` is a digest of `lines`. Null lines: settled before these were kept. */
export interface MemoryTurn { messageId: string; revision: string; lines: string[] | null }

/** How many of a chat's newest memory turns can still be taken back. */
const UNDO_TURNS = 20;

export class FableStore {
  private db: DB;

  constructor(dbPath: string) {
    const dir = path.dirname(dbPath);
    if (dir && dir !== "." && !fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    migrateToChatScoped(this.db, () => this._initSchema());
    this._initSchema();
    this._ensureColumns();
  }

  /** Write a shareable snapshot of the whole database (memory included) to `dest`. */
  backupTo(dest: string): Promise<void> {
    return writeBackup(this.db, dest);
  }

  /** Release the file handle. Used when a dev hot reload replaces this class. */
  close(): void {
    this.db.close();
  }

  // The upgrade path for databases created before a column existed. Every
  // column here is also in CREATE_TABLES_SQL, which describes the real shape
  // of a fresh table; CREATE TABLE IF NOT EXISTS never alters an existing one,
  // so both are needed and they must agree.
  private _ensureColumns(): void {
    const addCol = (table: string, col: string, ddl: string) => {
      const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      if (cols.length > 0 && !cols.some((c) => c.name === col)) {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
      }
    };
    // Importance: how much a memory matters to the story — the retrieval sort
    // key. Distinct from confidence (how sure the extractor is): "her sister is
    // Elen" and "the bridge toll went up" can both be confidence 0.95 while
    // differing enormously in importance.
    addCol("facts",        "importance", "importance REAL NOT NULL DEFAULT 0.5");
    addCol("memory_cards", "importance", "importance REAL NOT NULL DEFAULT 0.5");
    // Rupture recovery: a countdown set when a stat takes a large negative hit.
    // While positive, positive deltas on that stat are dampened — the
    // validation soak showed trust re-crossing its pre-betrayal peak within 15
    // exchanges because nothing made the character hold the wound.
    addCol("relationship_stats", "rupture_recovery", "rupture_recovery INTEGER NOT NULL DEFAULT 0");
    // Embeddings for semantic retrieval (Phase C) — nullable, lexical fallback
    addCol("facts",        "embedding", "embedding BLOB");
    addCol("memory_cards", "embedding", "embedding BLOB");
    // User curation of facts: pin = always in the prompt, lock = automatic
    // extraction cannot supersede it
    addCol("facts", "pinned", "pinned INTEGER NOT NULL DEFAULT 0");
    addCol("facts", "locked", "locked INTEGER NOT NULL DEFAULT 0");
    // Who a memory belongs to in a group. Older rows stay known to everyone
    for (const t of ["entities", "memory_cards", "commitments"]) addCol(t, "known_to", "known_to TEXT NOT NULL DEFAULT '[]'");
    addCol("facts", "told_by", "told_by TEXT NOT NULL DEFAULT '{}'");
    // What a settled turn read and changed, so it can be taken back
    addCol("memory_receipts", "lines", "lines TEXT");
    addCol("memory_receipts", "undo",  "undo TEXT");
    // Revision that last wrote each app row (see app_tombstones in the schema)
    for (const t of ["app_characters", "app_chats", "app_personas", "app_lorebooks", "app_scenarios", "app_openers", "app_presets"]) {
      addCol(t, "rev", "rev INTEGER NOT NULL DEFAULT 0");
    }
  }

  private _initSchema(): void {
    // Execute each statement separately (better-sqlite3 doesn't support multi-statement exec).
    // Strip comment lines before filtering so that SQL blocks preceded by -- comments
    // are not accidentally dropped.
    const statements = CREATE_TABLES_SQL
      .split(";")
      .map((chunk) =>
        chunk
          .split("\n")
          .filter((line) => !line.trim().startsWith("--"))
          .join("\n")
          .trim()
      )
      .filter((s) => s.length > 0);
    for (const sql of statements) {
      try {
        this.db.exec(sql + ";");
      } catch (err) {
        // "already exists" is expected on re-init; anything else is a real
        // schema failure that must not be swallowed silently.
        const msg = err instanceof Error ? err.message : String(err);
        if (!/already exists/i.test(msg)) {
          console.error("[FableStore] schema statement failed:", msg, "\nSQL:", sql.slice(0, 120));
          throw err;
        }
      }
    }
  }

  // ── Entities ──────────────────────────────────────────────────────────────
  // All memory operations are scoped by chatId: each chat is its own story.

  /** INSERT OR REPLACE — overwrites the name and description of an existing row. */
  insertEntity(chatId: string, entity: Omit<DbEntity, "createdAt" | "knownTo"> & { createdAt?: number; knownTo?: string[] }): void {
    const createdAt = entity.createdAt ?? now();
    this.db
      .prepare(
        `INSERT OR REPLACE INTO entities (chat_id, id, type, name, description, created_at, known_to)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(chatId, entity.id, entity.type, entity.name, entity.description ?? "", createdAt, JSON.stringify(entity.knownTo ?? []));
  }

  /**
   * Get-or-create: returns the existing row untouched when the id is already
   * present. Use insertEntity to overwrite an entity's name or description.
   * `knownTo` is who heard of it now: they are added to those who already had.
   */
  ensureEntity(
    chatId: string,
    id: string,
    type: EntityType,
    name: string,
    description = "",
    knownTo: string[] = []
  ): DbEntity {
    const existing = this.getEntity(chatId, id);
    if (existing) {
      if (!covers(existing.knownTo, knownTo)) {
        existing.knownTo = union(existing.knownTo, knownTo);
        this.db.prepare("UPDATE entities SET known_to = ? WHERE chat_id = ? AND id = ?")
          .run(JSON.stringify(existing.knownTo), chatId, id);
      }
      return existing;
    }
    const e: DbEntity = { id, type, name, description, createdAt: now(), knownTo };
    this.insertEntity(chatId, e);
    return e;
  }

  getEntity(chatId: string, id: string): DbEntity | null {
    const row = this.db
      .prepare("SELECT * FROM entities WHERE chat_id = ? AND id = ?")
      .get(chatId, id);
    return row ? rowToEntity(row) : null;
  }

  listEntities(chatId: string, type?: EntityType): DbEntity[] {
    const rows = type
      ? this.db.prepare("SELECT * FROM entities WHERE chat_id = ? AND type = ? ORDER BY name").all(chatId, type)
      : this.db.prepare("SELECT * FROM entities WHERE chat_id = ? ORDER BY type, name").all(chatId);
    return rows.map(rowToEntity);
  }

  // ── Facts ─────────────────────────────────────────────────────────────────

  insertFact(chatId: string, fact: {
    subjectId:     string;
    predicate:     string;
    objectId?:     string | null;
    objectLiteral?:string | null;
    confidence?:   number;
    importance?:   number;
    knownTo?:      string[];
    toldBy?:       Record<string, string>;
    tValidStart?:  number;
  }): number {
    const t = now();
    const stmt = this.db.prepare(
      `INSERT INTO facts
         (chat_id, subject_id, predicate, object_id, object_literal,
          t_valid_start, t_valid_end, t_ingested,
          confidence, importance, known_to, told_by, superseded_by)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, NULL)`
    );
    const info = stmt.run(
      chatId,
      fact.subjectId,
      fact.predicate,
      fact.objectId ?? null,
      fact.objectLiteral ?? null,
      fact.tValidStart ?? t,
      t,
      fact.confidence ?? 1.0,
      Math.max(0, Math.min(1, fact.importance ?? 0.5)),
      JSON.stringify(fact.knownTo ?? []),
      JSON.stringify(fact.toldBy ?? {}),
    );
    return info.lastInsertRowid as number;
  }

  /**
   * Query facts valid at a given time (defaults to now).
   * Uses temporal-only filter — superseded facts are already excluded because
   * supersede_fact() sets t_valid_end, which the temporal query handles.
   */
  queryFacts(chatId: string, subjectId: string, asOfTime?: number): DbFact[] {
    const t = asOfTime ?? now();
    const rows = this.db
      .prepare(
        `SELECT * FROM facts
         WHERE chat_id = ? AND subject_id = ?
           AND t_valid_start <= ?
           AND (t_valid_end IS NULL OR t_valid_end > ?)
         ORDER BY t_valid_start`
      )
      .all(chatId, subjectId, t, t);
    return rows.map(rowToFact);
  }

  /** Every currently-valid fact in the chat, regardless of subject */
  queryAllLiveFacts(chatId: string, asOfTime?: number): DbFact[] {
    const t = asOfTime ?? now();
    return this.db
      .prepare(
        `SELECT * FROM facts
         WHERE chat_id = ?
           AND t_valid_start <= ?
           AND (t_valid_end IS NULL OR t_valid_end > ?)
           AND superseded_by IS NULL
         ORDER BY t_valid_start`
      )
      .all(chatId, t, t)
      .map(rowToFact);
  }

  queryFactsIncludingSuperseded(chatId: string, subjectId: string): DbFact[] {
    const rows = this.db
      .prepare("SELECT * FROM facts WHERE chat_id = ? AND subject_id = ? ORDER BY t_valid_start")
      .all(chatId, subjectId);
    return rows.map(rowToFact);
  }

  /**
   * chatId is part of the WHERE clause on every id-keyed write below, not
   * because a caller currently passes a foreign id — they all source ids from
   * chat-scoped queries — but because "memory is scoped to a chat" should be
   * enforced by the store rather than by caller discipline. The v1 to v2
   * migration threaded chatId through the string-id methods and left these four
   * keyed on the bare row id.
   */
  setFactEmbedding(chatId: string, factId: number, embedding: Buffer): void {
    this.db.prepare("UPDATE facts SET embedding = ? WHERE id = ? AND chat_id = ?")
      .run(embedding, factId, chatId);
  }

  /** Raw embedding blob for a memory card (null when never embedded) */
  getCardEmbedding(chatId: string, cardId: number): Float32Array | null {
    const row = this.db
      .prepare("SELECT embedding FROM memory_cards WHERE id = ? AND chat_id = ?")
      .get(cardId, chatId) as { embedding: Buffer | null } | undefined;
    return bufferToVec(row?.embedding ?? null);
  }

  /**
   * Embeddings for many rows in one query. Retrieval scores every candidate,
   * so the per-row accessors above meant one SQLite round trip per fact —
   * from inside a sort comparator, so the count was O(n log n), not O(n).
   */
  getEmbeddings(chatId: string, table: "facts" | "memory_cards", ids: number[]): Map<number, Float32Array> {
    const map = new Map<number, Float32Array>();
    if (ids.length === 0) return map;
    const placeholders = ids.map(() => "?").join(",");
    const rows = this.db
      .prepare(`SELECT id, embedding FROM ${table} WHERE chat_id = ? AND id IN (${placeholders})`)
      .all(chatId, ...ids) as Array<{ id: number; embedding: Buffer | null }>;
    for (const row of rows) {
      const vec = bufferToVec(row.embedding);
      if (vec) map.set(row.id, vec);
    }
    return map;
  }

  /** Entities by id, in one query — retrieval renders many facts at once. */
  getEntities(chatId: string, ids: string[]): Map<string, DbEntity> {
    const map = new Map<string, DbEntity>();
    if (ids.length === 0) return map;
    const placeholders = ids.map(() => "?").join(",");
    const rows = this.db
      .prepare(`SELECT * FROM entities WHERE chat_id = ? AND id IN (${placeholders})`)
      .all(chatId, ...ids) as Array<{ id: string }>;
    for (const row of rows) map.set(row.id, rowToEntity(row));
    return map;
  }

  setCardEmbedding(chatId: string, cardId: number, embedding: Buffer): void {
    this.db.prepare("UPDATE memory_cards SET embedding = ? WHERE id = ? AND chat_id = ?")
      .run(embedding, cardId, chatId);
  }

  /** Raw embedding blob for a fact (null when never embedded) */
  getFactEmbedding(chatId: string, factId: number): Float32Array | null {
    const row = this.db
      .prepare("SELECT embedding FROM facts WHERE id = ? AND chat_id = ?")
      .get(factId, chatId) as { embedding: Buffer | null } | undefined;
    return bufferToVec(row?.embedding ?? null);
  }

  /**
   * Among a subject's OLDER live facts (excluding the given ids), find one
   * semantically near-identical to `vec` — a restatement. Same-family facts
   * fold at `threshold`; cross-family only at near-identity (0.97), because
   * negation pairs ("trusts" vs "distrusts") embed close enough to clear a
   * looser bar and folding those would erase a genuine reversal.
   */
  findSimilarLiveFact(
    chatId:     string,
    subjectId:  string,
    predicate:  string,
    vec:        Float32Array,
    excludeIds: Set<number>,
    knownTo:    string[] = [],
    threshold = 0.92
  ): DbFact | null {
    const family = predicateFamily(predicate);
    for (const f of this.queryFacts(chatId, subjectId)) {
      if (excludeIds.has(f.id) || !overlaps(f.knownTo, knownTo)) continue;
      const other = this.getFactEmbedding(chatId, f.id);
      if (!other) continue;
      const sim = cosine(vec, other);
      const bar = predicateFamily(f.predicate) === family ? threshold : 0.97;
      if (sim >= bar) return f;
    }
    return null;
  }

  /**
   * Write a fact while keeping the single-valued-predicate invariant: at most
   * one live fact per (subject, predicate family) unless the family is
   * multi-valued.
   *
   * Both write paths — the manual facts route and the extractor — need this,
   * and they each had their own copy, which is exactly how one of them can
   * start drifting from the table's own rule. Matching is by predicate FAMILY,
   * so `lives_at` / `located_at` / `current_location` supersede one another
   * instead of accumulating, and by object key as well, because family alone
   * folded siblings of a multi-valued predicate together ("knows kael"
   * superseding "knows elen").
   *
   * `duplicate` means an equivalent live fact already existed; nothing was
   * written and `factId` is that existing fact.
   *
   * In a group all of this is per audience (`knownTo`). Someone who was not
   * there keeps believing the old value, and hearing a fact others already knew
   * writes it afresh for all of them. Rows are never re-addressed in place: a
   * branch cut by row id must not show who was told later.
   */
  assertFact(chatId: string, fact: {
    subjectId:     string;
    predicate:     string;
    objectId?:     string | null;
    objectLiteral?:string | null;
    confidence?:   number;
    importance?:   number;
    knownTo?:      string[];
    /** Who said it, when known: the rest of `knownTo` heard it from them */
    source?:       string;
    /**
     * Honour locked facts (default). Automatic extraction must: a locked fact is
     * the user's word and a model's later guess does not get to replace it. A
     * hand-entered fact passes false, because the user is the one overruling.
     */
    respectLocks?: boolean;
  }): { factId: number; duplicate: boolean; superseded: number[]; blockedByLock?: boolean } {
    const family      = predicateFamily(fact.predicate);
    const key         = objectKey(fact.objectId ?? fact.objectLiteral ?? "");
    const sameFamily  = (p: string) => predicateFamily(p) === family;
    const keyOf       = (f: DbFact) => objectKey(f.objectId ?? f.objectLiteral ?? "");

    // One query serves both the duplicate check and the supersession scan
    const existing = this.queryFacts(chatId, fact.subjectId);

    const audience  = fact.knownTo ?? [];
    const said      = existing.filter((ex) => sameFamily(ex.predicate) && keyOf(ex) === key);
    const duplicate = said.find((ex) => covers(ex.knownTo, audience));
    if (duplicate) return { factId: duplicate.id, duplicate: true, superseded: [] };

    const respectLocks = fact.respectLocks ?? true;
    const conflicting = isSingleValued(fact.predicate)
      ? existing.filter((ex) => sameFamily(ex.predicate) && keyOf(ex) !== key && overlaps(ex.knownTo, audience))
      : [];
    // A locked value for a single-valued predicate wins outright. Reported as a
    // duplicate so callers (the extractor) skip it exactly as they skip a repeat
    // — nothing is written, and the locked fact stays the one the prompt sees.
    const lockedWinner = respectLocks ? conflicting.find((ex) => ex.locked) : undefined;
    if (lockedWinner) {
      return { factId: lockedWinner.id, duplicate: true, superseded: [], blockedByLock: true };
    }
    const toSupersede = [...said, ...conflicting];

    const factId = this.insertFact(chatId, {
      ...fact, predicate: normPredicate(fact.predicate),
      knownTo:    said.reduce((all, ex) => union(all, ex.knownTo), audience),
      // Whoever knew it already keeps the person who told them first
      toldBy:     Object.assign({}, ...(fact.source ? audience : []).filter((id) => id !== fact.source && id !== "player")
        .map((id) => ({ [id]: fact.source })), ...said.map((ex) => ex.toldBy)),
      importance: Math.max(fact.importance ?? 0.5, ...said.map((ex) => ex.importance)),
    });
    // The same fact told to more people keeps your pin and lock
    if (said.length) {
      this.db.prepare("UPDATE facts SET pinned = ?, locked = ? WHERE id = ?")
        .run(said.some((ex) => ex.pinned) ? 1 : 0, said.some((ex) => ex.locked) ? 1 : 0, factId);
    }
    for (const old of toSupersede) this.replaceFactFor(chatId, old, factId, true);

    return { factId, duplicate: false, superseded: toSupersede.map((f) => f.id) };
  }

  /** Character ids in a group chat, [] for a direct one. */
  memberIds(chatId: string): string[] {
    const data = this.db.prepare("SELECT data FROM app_chats WHERE id = ?").pluck().get(chatId) as string | undefined;
    const ids = data ? (JSON.parse(data) as { memberIds?: string[] }).memberIds ?? [] : [];
    return ids.length > 1 ? ids : [];
  }

  /** A character's name, or yours as this chat knows it. */
  private nameOf(chatId: string, id: string): string | undefined {
    return (this.db.prepare("SELECT json_extract(data, '$.name') FROM app_characters WHERE id = ?").pluck().get(id) as string | undefined)
      ?? this.getEntity(chatId, id)?.name;
  }

  /**
   * What a character can say of the others in the group about something they
   * remember: " (Elias was not there)" or " (Elias knows too)". Empty in a direct
   * chat, and for a row known to everyone ([]), where nobody recorded who heard it.
   */
  othersNote(chatId: string, characterId: string, knownTo: string[]): string {
    if (!knownTo.length) return "";
    const names = (known: boolean) => this.memberIds(chatId)
      .filter((id) => id !== characterId && knownTo.includes(id) === known)
      .map((id) => this.nameOf(chatId, id)).filter((n): n is string => !!n);
    const too = names(true);
    return (too.length ? ` (${too.join(" and ")} ${too.length > 1 ? "know" : "knows"} too)` : "") + notThere(names(false));
  }

  /** " (June told you)" for a fact someone else brought, unless it is about the teller or about you. */
  tellerNote(chatId: string, characterId: string, fact: DbFact): string {
    const teller = fact.toldBy[characterId];
    if (!teller || teller === fact.subjectId || characterId === fact.subjectId) return "";
    const name = this.nameOf(chatId, teller);
    return name ? ` (${name} told you)` : "";
  }

  /** The same thing said another way: it keeps its pin, its weight, and who told whom. */
  carryOver(chatId: string, factId: number, old: DbFact): void {
    this.db.prepare("UPDATE facts SET told_by = json_patch(told_by, ?), pinned = MAX(pinned, ?), importance = MAX(importance, ?) WHERE id = ? AND chat_id = ?")
      .run(JSON.stringify(old.toldBy), old.pinned ? 1 : 0, old.importance, factId, chatId);
  }

  /** Of those who know something, the ones who were not among `audience` (null when nobody). */
  private stillUnaware(chatId: string, knownTo: string[], audience: string[]): string[] | null {
    return audience.length ? without(knownTo.length ? knownTo : this.memberIds(chatId), audience) : null;
  }

  /**
   * Supersede `old` for the people who know its replacement. Anyone else who knew
   * it goes on knowing it, through a copy of the row that is theirs alone.
   */
  replaceFactFor(chatId: string, old: DbFact, newId: number, force = false): void {
    if (old.locked && !force) return;
    this.supersedeFact(chatId, old.id, newId, undefined, force);
    const replacement = rowToFact(this.db.prepare("SELECT * FROM facts WHERE id = ?").get(newId));
    const left = this.stillUnaware(chatId, old.knownTo, replacement.knownTo);
    if (left) this.copyFactFor(old.id, left);
  }

  /** A live copy of a fact for these people alone. */
  private copyFactFor(factId: number, knownTo: string[]): void {
    this.db.prepare(
      `INSERT INTO facts (chat_id, subject_id, predicate, object_id, object_literal, t_valid_start, t_valid_end,
         t_ingested, confidence, importance, known_to, told_by, embedding, pinned, locked, superseded_by)
       SELECT chat_id, subject_id, predicate, object_id, object_literal, t_valid_start, NULL,
         ?, confidence, importance, ?, told_by, embedding, pinned, locked, NULL FROM facts WHERE id = ?`
    ).run(now(), JSON.stringify(knownTo), factId);
  }

  /**
   * Close `oldId`, replaced by `newId`. A locked fact is left alone unless
   * `force` — the user lock is the whole point of the flag, and this is the one
   * place every automatic supersession funnels through.
   */
  supersedeFact(chatId: string, oldId: number, newId: number, atTime?: number, force = false): void {
    const t = atTime ?? now();
    this.db
      .prepare(`UPDATE facts SET t_valid_end = ?, superseded_by = ?
                WHERE id = ? AND chat_id = ? ${force ? "" : "AND locked = 0"}`)
      .run(t, newId, oldId, chatId);
  }

  /**
   * Hand-curate a live fact. Changing what it SAYS (predicate or value) also
   * locks it and floors its importance — a correction the user bothered to make
   * must outrank, and survive, incidental extraction — unless the caller says
   * otherwise. The embedding is cleared because it described the old wording.
   */
  updateFact(chatId: string, factId: number, patch: {
    predicate?: string; objectLiteral?: string; pinned?: boolean; locked?: boolean;
  }): { ok: true; fact: DbFact } | { ok: false; error: string } {
    const row = this.db.prepare("SELECT * FROM facts WHERE id = ? AND chat_id = ?").get(factId, chatId);
    if (!row) return { ok: false, error: `fact ${factId} not found in this chat` };
    const cur = rowToFact(row);

    const textChanged =
      (patch.predicate !== undefined && normPredicate(patch.predicate) !== cur.predicate) ||
      (patch.objectLiteral !== undefined && patch.objectLiteral !== cur.objectLiteral);
    if (patch.objectLiteral !== undefined && cur.objectId !== null) {
      return { ok: false, error: "this fact points at an entity — edit the entity, or delete the fact and add a new one" };
    }
    if (patch.predicate !== undefined && !normPredicate(patch.predicate)) {
      return { ok: false, error: "predicate cannot be empty" };
    }
    if (patch.objectLiteral !== undefined && !patch.objectLiteral.trim()) {
      return { ok: false, error: "value cannot be empty" };
    }

    const next = {
      predicate: patch.predicate !== undefined ? normPredicate(patch.predicate) : cur.predicate,
      objectLiteral: patch.objectLiteral !== undefined ? patch.objectLiteral.trim() : cur.objectLiteral,
      pinned: patch.pinned ?? cur.pinned,
      locked: patch.locked ?? (textChanged ? true : cur.locked),
      importance: textChanged ? Math.max(cur.importance, 0.8) : cur.importance,
    };
    this.db.prepare(
      `UPDATE facts SET predicate = ?, object_literal = ?, pinned = ?, locked = ?, importance = ?
         ${textChanged ? ", embedding = NULL" : ""}
       WHERE id = ? AND chat_id = ?`
    ).run(next.predicate, next.objectLiteral, next.pinned ? 1 : 0, next.locked ? 1 : 0, next.importance, factId, chatId);

    return { ok: true, fact: rowToFact(this.db.prepare("SELECT * FROM facts WHERE id = ?").get(factId)) };
  }

  /**
   * Hard-delete a fact the user rejected. This is for extraction mistakes —
   * things that were never true — so the row goes rather than being closed.
   * Anything this fact superseded is revived: the successor that closed it no
   * longer exists, and leaving the predecessor closed would erase both
   * versions of the truth and dangle superseded_by.
   */
  deleteFact(chatId: string, factId: number): { deleted: boolean; revived: number } {
    const exists = this.db
      .prepare("SELECT id FROM facts WHERE id = ? AND chat_id = ?")
      .get(factId, chatId);
    if (!exists) return { deleted: false, revived: 0 };

    const tx = this.db.transaction(() => {
      dropCopiesOfClosed(this.db, chatId, factId);
      const revived = this.db
        .prepare(
          "UPDATE facts SET t_valid_end = NULL, superseded_by = NULL WHERE superseded_by = ? AND chat_id = ?"
        )
        .run(factId, chatId).changes;
      this.db.prepare("DELETE FROM facts WHERE id = ? AND chat_id = ?").run(factId, chatId);
      return revived;
    });
    return { deleted: true, revived: tx() };
  }


  // ── Relationship Stats ────────────────────────────────────────────────────

  /**
   * Write a stat's value, and optionally its rupture window, in one statement.
   *
   * `ruptureRecovery` is deliberately part of the same write: the two describe
   * one row, and updating them separately meant a single stat change ran four
   * statements — read, upsert, read back, update.
   */
  setStat(
    chatId:     string,
    observerId: string,
    targetId:   string,
    statName:   StatName,
    value:      number,
    ruptureRecovery?: number
  ): DbRelationshipStat {
    const decayRate = DEFAULT_DECAY_RATES[statName];
    const t = now();
    this.db
      .prepare(
        `INSERT INTO relationship_stats
           (chat_id, observer_id, target_id, stat_name, value, decay_rate, rupture_recovery, last_updated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(chat_id, observer_id, target_id, stat_name)
         DO UPDATE SET
           value            = excluded.value,
           rupture_recovery = COALESCE(?, relationship_stats.rupture_recovery),
           last_updated     = excluded.last_updated`
      )
      .run(chatId, observerId, targetId, statName, value, decayRate,
           ruptureRecovery ?? 0, t, ruptureRecovery ?? null);

    return this.getStat(chatId, observerId, targetId, statName)!;
  }

  /**
   * Apply a relative change with emotional dynamics:
   *
   * - Headroom scaling — movement TOWARD an extreme is scaled by the room
   *   left (1 − |v|/100), so 0→60 is easy and 90→100 takes something
   *   extraordinary. Movement back toward neutral applies in full, so a
   *   betrayal at trust 100 still bites. Without this, stats ratchet to ±100
   *   within ~40 pleasant exchanges and lock the character's emotional range
   *   (measured in the 200-exchange soak — see docs/long-run-memory-report.md).
   * - Loss aversion — negative changes to affection/trust/connection are
   *   ×1.5: trust builds slowly and shatters quickly, which is also what
   *   makes repair arcs earn their length.
   */
  deltaStat(
    chatId:     string,
    observerId: string,
    targetId:   string,
    statName:   StatName,
    delta:      number
  ): DbRelationshipStat {
    const existing = this.getStat(chatId, observerId, targetId, statName);
    const current  = existing?.value ?? 0;
    const bondStat = statName === "affection" || statName === "trust" || statName === "connection";

    // Rupture refractory: after a large drop, the next several positive deltas
    // land at reduced strength — trust rebuilds slowly after being broken.
    const recovery   = existing?.ruptureRecovery ?? 0;
    const inRecovery = recovery > 0;

    let effective = delta;
    if (delta < 0 && bondStat) {
      effective *= 1.5; // loss aversion
    }
    if (delta > 0 && bondStat && inRecovery) {
      effective *= 0.35; // wounds heal slowly
    }
    const towardExtreme = Math.sign(effective) === Math.sign(current) || current === 0;
    if (towardExtreme) {
      effective *= 1 - Math.abs(current) / 100;
    }

    // A big hit opens a recovery window; positive movement consumes it one
    // step at a time. Written with the value, not after it.
    let nextRecovery: number | undefined;
    if (bondStat) {
      if (effective <= -12) nextRecovery = 6;
      else if (delta > 0 && inRecovery) nextRecovery = recovery - 1;
    }

    return this.setStat(chatId, observerId, targetId, statName,
      Math.max(-100, Math.min(100, current + effective)), nextRecovery);
  }

  /** Everything one character feels, toward anyone, strongest first */
  listStats(chatId: string, observerId: string): DbRelationshipStat[] {
    return this.db.prepare("SELECT * FROM relationship_stats WHERE chat_id = ? AND observer_id = ? ORDER BY ABS(value) DESC")
      .all(chatId, observerId).map(rowToStat);
  }

  /** True while any bond stat of the pair is inside its post-rupture window */
  isRecentlyRuptured(chatId: string, observerId: string, targetId: string): boolean {
    const stats = this.queryStats(chatId, observerId, targetId);
    return (["trust", "affection", "connection"] as const)
      .some((name) => (stats[name]?.ruptureRecovery ?? 0) > 0);
  }

  getStat(
    chatId:     string,
    observerId: string,
    targetId:   string,
    statName:   StatName
  ): DbRelationshipStat | null {
    const row = this.db
      .prepare(
        "SELECT * FROM relationship_stats WHERE chat_id = ? AND observer_id = ? AND target_id = ? AND stat_name = ?"
      )
      .get(chatId, observerId, targetId, statName);
    return row ? rowToStat(row) : null;
  }

  queryStats(
    chatId:     string,
    observerId: string,
    targetId:   string
  ): Partial<Record<StatName, DbRelationshipStat>> {
    const rows = this.db
      .prepare(
        "SELECT * FROM relationship_stats WHERE chat_id = ? AND observer_id = ? AND target_id = ?"
      )
      .all(chatId, observerId, targetId);
    const result: Partial<Record<StatName, DbRelationshipStat>> = {};
    for (const row of rows) {
      const s = rowToStat(row);
      result[s.statName] = s;
    }
    return result;
  }

  /**
   * Apply Ebbinghaus decay to all stats using each row's own last_updated
   * timestamp, so recently-updated stats decay less than stale ones.
   *
   * new_value = old_value × (1 − decay_rate)^(rowDays / 7)
   */
  applyDecay(): Array<{
    observerId: string;
    targetId:   string;
    statName:   string;
    oldValue:   number;
    newValue:   number;
  }> {
    const t = now();
    const rows = this.db
      .prepare("SELECT * FROM relationship_stats")
      .all()
      .map(rowToStat);

    const changes: Array<{
      observerId: string; targetId: string; statName: string;
      oldValue: number; newValue: number;
    }> = [];

    const update = this.db.prepare(
      "UPDATE relationship_stats SET value = ?, last_updated = ? WHERE id = ?"
    );

    for (const stat of rows) {
      // Compute actual elapsed days for this specific row
      const rowDays = (t - stat.lastUpdated) / 86400; // lastUpdated is Unix seconds
      if (rowDays <= 0) continue; // updated this second — skip
      const newValue =
        stat.value * Math.pow(1.0 - stat.decayRate, rowDays / 7.0);
      update.run(newValue, t, stat.id);
      changes.push({
        observerId: stat.observerId,
        targetId:   stat.targetId,
        statName:   stat.statName,
        oldValue:   stat.value,
        newValue,
      });
    }
    return changes;
  }

  // ── Memory Cards ──────────────────────────────────────────────────────────

  insertMemoryCard(chatId: string, card: Omit<DbMemoryCard, "id" | "createdAt" | "updatedAt" | "knownTo"> & { knownTo?: string[] }): number {
    const t = now();
    const info = this.db
      .prepare(
        `INSERT INTO memory_cards (chat_id, title, content, tags, entity_ids, importance, known_to, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chatId,
        card.title,
        card.content,
        JSON.stringify(card.tags ?? []),
        JSON.stringify(card.entityIds ?? []),
        Math.max(0, Math.min(1, card.importance ?? 0.5)),
        JSON.stringify(card.knownTo ?? []),
        t, t,
      );
    return info.lastInsertRowid as number;
  }

  // ── Shared language (bond cards) ──────────────────────────────────────────
  // Running gags, nicknames, rituals, pet phrases — the texture of a long
  // relationship. Stored as memory_cards tagged "bond". Soak #3 showed the
  // extractor re-emitting these as ~200 duplicate "commitments"; giving them
  // their own reinforced type is the fix: a re-mention strengthens the
  // existing card instead of inserting a copy.

  /**
   * Insert a shared-language card, or reinforce an existing near-duplicate
   * (content-word Jaccard ≥ 0.5). Reinforcement bumps importance so the bits
   * a pair actually keeps using rise to the top of the injected list. For anyone
   * hearing it for the first time it is a card of their own, so nobody is shown
   * how well worn a joke was before they were in on it.
   */
  upsertSharedLanguageCard(chatId: string, kind: string, text: string, knownTo: string[] = []): { id: number; reinforced: boolean } {
    const incoming = contentWords(text);
    const incomingNorm = normalizeText(text);

    // Lightweight query — no embedding BLOBs, bond cards only. Scanning
    // listMemoryCards here pulled every episode's ~3KB vector per bit.
    const existing = this.db
      .prepare(`SELECT id, title, content, known_to FROM memory_cards WHERE chat_id = ? AND tags LIKE '%"bond"%'`)
      .all(chatId) as Array<{ id: number; title: string; content: string; known_to: string }>;
    let newTo: string[] | null = knownTo;
    let known = 0;

    for (const card of existing) {
      if (card.title !== kind) continue; // a "joke" never folds into a "ritual"
      const had = JSON.parse(card.known_to) as string[];
      const dup = incoming.size === 0
        // Short texts ("Pip") have no content words — compare whole strings,
        // else every re-mention of a short nickname inserts a fresh card
        ? normalizeText(card.content) === incomingNorm
        : jaccard(incoming, contentWords(card.content)) >= 0.5;
      if (dup) {
        // Only someone who was in on it can hear it again
        if (overlaps(had, knownTo)) {
          this.db
            .prepare("UPDATE memory_cards SET importance = MIN(1.0, importance + 0.1), updated_at = ? WHERE id = ?")
            .run(now(), card.id);
          known = card.id;
        }
        newTo = newTo && (covers(had, newTo) ? null : newTo.length ? without(newTo, had) : newTo);
        if (!newTo) return { id: card.id, reinforced: true };
      }
    }
    const id = this.insertMemoryCard(chatId, {
      title: kind, content: text, tags: ["bond", kind], entityIds: [], importance: 0.4, knownTo: newTo,
    });
    return { id, reinforced: known > 0 };
  }

  /** Bond cards a character knows, strongest (most-reinforced) first. */
  listSharedLanguageCards(chatId: string, characterId: string, limit = 6): DbMemoryCard[] {
    return this.listMemoryCards(chatId)
      .filter((c) => c.tags.includes("bond") && knows(c.knownTo, characterId))
      .sort((a, b) => b.importance - a.importance || b.updatedAt - a.updatedAt)
      .slice(0, limit);
  }

  listMemoryCards(chatId: string, entityId?: string): DbMemoryCard[] {
    const rows = this.db
      .prepare("SELECT * FROM memory_cards WHERE chat_id = ? ORDER BY created_at DESC")
      .all(chatId)
      .map(rowToMemoryCard);
    if (!entityId) return rows;
    return rows.filter((c) => c.entityIds.includes(entityId));
  }

  // ── Commitments ───────────────────────────────────────────────────────────

  insertCommitment(
    chatId:      string,
    promisorId:  string,
    description: string,
    promiseeId?: string,
    knownTo: string[] = []
  ): number {
    const t = now();
    const info = this.db
      .prepare(
        `INSERT INTO commitments (chat_id, promisor_id, promisee_id, description, status, created_at, resolved_at, known_to)
         VALUES (?, ?, ?, ?, 'active', ?, NULL, ?)`
      )
      .run(chatId, promisorId, promiseeId ?? null, description, t, JSON.stringify(knownTo));
    return info.lastInsertRowid as number;
  }

  listCommitments(chatId: string, entityId: string, status?: CommitmentStatus): DbCommitment[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM commitments WHERE chat_id = ? AND promisor_id = ? ORDER BY created_at DESC"
      )
      .all(chatId, entityId)
      .map(rowToCommitment);
    return status ? rows.filter((c) => c.status === status) : rows;
  }

  /** Every commitment in the chat, either direction, newest first */
  listAllCommitments(chatId: string, status?: CommitmentStatus): DbCommitment[] {
    const rows = this.db
      .prepare("SELECT * FROM commitments WHERE chat_id = ? ORDER BY created_at DESC, id DESC")
      .all(chatId)
      .map(rowToCommitment);
    return status ? rows.filter((c) => c.status === status) : rows;
  }

  updateCommitmentStatus(chatId: string, id: number, status: CommitmentStatus): void {
    this.db
      .prepare("UPDATE commitments SET status = ?, resolved_at = ? WHERE chat_id = ? AND id = ?")
      .run(status, status === "active" ? null : now(), chatId, id);
  }

  /** Close a promise in front of `audience`. For anyone who missed it, it is still open. */
  resolveCommitmentFor(chatId: string, c: DbCommitment, status: CommitmentStatus, audience: string[]): void {
    this.updateCommitmentStatus(chatId, c.id, status);
    const left = this.stillUnaware(chatId, c.knownTo, audience);
    if (left) this.insertCommitment(chatId, c.promisorId, c.description, c.promiseeId ?? undefined, left);
  }

  // ── Character Summary ─────────────────────────────────────────────────────

  getCharacterSummary(chatId: string, entityId: string): CharacterSummaryData {
    const entity = this.getEntity(chatId, entityId);
    const facts  = this.queryFacts(chatId, entityId);

    // Collect all unique targets this entity has stats with
    const statRows = this.db
      .prepare(
        "SELECT * FROM relationship_stats WHERE chat_id = ? AND observer_id = ? ORDER BY target_id, stat_name"
      )
      .all(chatId, entityId)
      .map(rowToStat);

    const targetMap = new Map<
      string,
      { stats: Array<{ name: StatName; value: number; decayRate: number }> }
    >();
    for (const s of statRows) {
      if (!targetMap.has(s.targetId)) targetMap.set(s.targetId, { stats: [] });
      targetMap.get(s.targetId)!.stats.push({
        name:      s.statName,
        value:     s.value,
        decayRate: s.decayRate,
      });
    }

    const relationships = Array.from(targetMap.entries()).map(([targetId, data]) => {
      const targetEntity = this.getEntity(chatId, targetId);
      return {
        targetId,
        targetName: targetEntity?.name ?? targetId,
        stats:      data.stats,
      };
    });

    const commitments = this.listCommitments(chatId, entityId, "active");

    return {
      entity,
      relationships,
      facts: facts.map((f) => ({
        id:            f.id,
        predicate:     f.predicate,
        objectDisplay: this.formatFactObject(chatId, f),
        confidence:    f.confidence,
        tValidStart:   f.tValidStart,
      })),
      commitments,
    };
  }

  // ── Entity merge (inspector action) ──────────────────────────────────────

  /**
   * Merge `fromId` into `toId`: repoints all facts, relationship_stats, and
   * commitments, then deletes the now-orphaned entity. Runs in a transaction.
   * Any stat rows that would violate the UNIQUE constraint after the repoint
   * are dropped (toId's existing value wins).
   */
  /**
   * Delete the `fromId` relationship_stats rows that a merge into `toId` would
   * duplicate. Only the two column names are interpolated and both come from a
   * closed literal union, so nothing user-supplied reaches the SQL.
   */
  private purgeStatConflicts(
    chatId:    string,
    fromId:    string,
    toId:      string,
    mergedCol: "observer_id" | "target_id",
    otherCol:  "observer_id" | "target_id",
  ): void {
    const conflicts = this.db.prepare(`
      SELECT rs1.id FROM relationship_stats rs1
      WHERE rs1.chat_id = ? AND rs1.${mergedCol} = ?
        AND EXISTS (
          SELECT 1 FROM relationship_stats rs2
          WHERE rs2.chat_id = rs1.chat_id AND rs2.${mergedCol} = ? AND rs2.${otherCol} = rs1.${otherCol} AND rs2.stat_name = rs1.stat_name
        )
    `).all(chatId, fromId, toId) as { id: number }[];
    for (const row of conflicts) {
      this.db.prepare("DELETE FROM relationship_stats WHERE id = ?").run(row.id);
    }
  }

  /** People the app itself looks up by id: you, and the characters in the chat. They are merged into, never away. */
  castIds(chatId: string): string[] {
    const data = this.db.prepare("SELECT data FROM app_chats WHERE id = ?").pluck().get(chatId) as string | undefined;
    const c = data ? JSON.parse(data) as { characterId?: string; memberIds?: string[] } : {};
    return ["player", ...(c.characterId ? [c.characterId] : []), ...(c.memberIds ?? [])];
  }

  /**
   * After a merge one person can hold the same fact twice, or two homes at once.
   * Of each such pair the newer stands, unless only the older is locked.
   */
  private settleTwins(chatId: string, id: string): void {
    const seen: DbFact[] = [];
    for (const f of this.queryAllLiveFacts(chatId).filter((x) => x.subjectId === id || x.objectId === id).sort((a, b) => a.id - b.id)) {
      const key = (x: DbFact) => objectKey(x.objectId ?? x.objectLiteral ?? "");
      const at = seen.findIndex((o) => o.subjectId === f.subjectId && predicateFamily(o.predicate) === predicateFamily(f.predicate)
        && overlaps(o.knownTo, f.knownTo) && (key(o) === key(f) || isSingleValued(f.predicate)));
      if (at === -1) { seen.push(f); continue; }
      const old = seen[at], [keep, drop] = old.locked && !f.locked ? [old, f] : [f, old];
      if (drop.locked) { seen.push(f); continue; } // both are your word
      this.replaceFactFor(chatId, drop, keep.id);
      if (key(old) === key(f)) this.carryOver(chatId, keep.id, drop);
      seen[at] = keep;
    }
  }

  mergeEntity(chatId: string, fromId: string, toId: string): void {
    const doMerge = this.db.transaction(() => {
      // Whoever had heard of either has now heard of the one that is left
      const from = this.getEntity(chatId, fromId);
      if (from) this.ensureEntity(chatId, toId, from.type, from.name, from.description, from.knownTo);
      // ── Facts: repoint subject and object references ──────────────────────
      this.db.prepare("UPDATE facts SET subject_id = ? WHERE chat_id = ? AND subject_id = ?").run(toId, chatId, fromId);
      this.db.prepare("UPDATE facts SET object_id  = ? WHERE chat_id = ? AND object_id  = ?").run(toId, chatId, fromId);

      // ── Relationship stats: both sides, same shape ────────────────────────
      // Drop the fromId rows that would collide with an existing toId row,
      // then repoint the rest.
      this.purgeStatConflicts(chatId, fromId, toId, "observer_id", "target_id");
      this.db.prepare("UPDATE relationship_stats SET observer_id = ? WHERE chat_id = ? AND observer_id = ?").run(toId, chatId, fromId);

      this.purgeStatConflicts(chatId, fromId, toId, "target_id", "observer_id");
      this.db.prepare("UPDATE relationship_stats SET target_id = ? WHERE chat_id = ? AND target_id = ?").run(toId, chatId, fromId);

      // ── Commitments ───────────────────────────────────────────────────────
      this.db.prepare("UPDATE commitments SET promisor_id = ? WHERE chat_id = ? AND promisor_id = ?").run(toId, chatId, fromId);
      this.db.prepare("UPDATE commitments SET promisee_id = ? WHERE chat_id = ? AND promisee_id = ?").run(toId, chatId, fromId);

      // ── Remove the now-orphaned entity ────────────────────────────────────
      this.db.prepare("DELETE FROM entities WHERE chat_id = ? AND id = ?").run(chatId, fromId);
      this.settleTwins(chatId, toId);
    });
    doMerge();
  }

  // ── Core Memory (Drawer 1) ────────────────────────────────────────────────

  getCoreMemory(chatId: string, characterId: string): DbCoreMemory | null {
    const row = this.db
      .prepare("SELECT * FROM core_memory WHERE chat_id = ? AND character_id = ?")
      .get(chatId, characterId) as { character_id: string; data: string; version: number; updated_at: number } | undefined;
    if (!row) return null;
    let data: CoreMemory;
    try {
      data = JSON.parse(row.data) as CoreMemory;
    } catch {
      // A corrupted document reads as "no core memory yet", which the callers
      // already handle by writing defaults — better than throwing out of every
      // prompt build for this character.
      console.error("[FableStore] core_memory JSON is unreadable", { chatId, characterId });
      return null;
    }
    // Documents saved before the rewriter checked its fields can hold any shape here
    for (const k of ["persona", "narrative_summary"] as const) if (typeof data[k] !== "string") data[k] = "";
    for (const k of ["internal_thoughts", "active_commitments"] as const) {
      data[k] = Array.isArray(data[k]) ? data[k].filter((t) => typeof t === "string") : [];
    }
    return {
      characterId: row.character_id,
      data,
      version:     row.version,
      updatedAt:   row.updated_at,
    };
  }

  setCoreMemory(chatId: string, cm: CoreMemory): void {
    const t = now();
    this.db
      .prepare(
        `INSERT INTO core_memory (chat_id, character_id, data, version, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(chat_id, character_id)
         DO UPDATE SET data = excluded.data, version = excluded.version, updated_at = excluded.updated_at`
      )
      .run(chatId, cm.characterId, JSON.stringify({ ...cm, updatedAt: new Date(t * 1000).toISOString() }), cm.version, t);
  }

  /** Partial update — merges top-level keys only (not nested objects) */
  patchCoreMemory(chatId: string, characterId: string, patch: Partial<CoreMemory>): DbCoreMemory | null {
    const existing = this.getCoreMemory(chatId, characterId);
    if (!existing) return null;
    const merged: CoreMemory = { ...existing.data, ...patch, characterId };
    merged.version = existing.version + 1;
    this.setCoreMemory(chatId, merged);
    return this.getCoreMemory(chatId, characterId);
  }

  /** Returns existing core memory or creates a default one */
  ensureCoreMemory(chatId: string, characterId: string, characterName: string): DbCoreMemory {
    const existing = this.getCoreMemory(chatId, characterId);
    if (existing) return existing;

    const defaults: CoreMemory = {
      characterId,
      version:   1,
      updatedAt: new Date().toISOString(),
      persona:   `${characterName} is a character in this story. Their personality and backstory will emerge through conversation.`,
      mood: { valence: 0.1, arousal: 0.3, dominance: 0.5 },
      relationship_with_user: {
        affection: 50, trust: 50, desire: 50, connection: 50, mood: 50,
      },
      active_commitments:      [],
      internal_thoughts:       [],
      narrative_summary:       "The story is just beginning.",
    };
    this.setCoreMemory(chatId, defaults);
    return this.getCoreMemory(chatId, characterId)!;
  }

  // ── App State (characters / chats / messages persistence) ─────────────────
  // Durable mirror of the client store. Objects are stored as JSON blobs;
  // `seq` preserves array order. Full-replace semantics: the client sends its
  // complete state and the transaction rewrites the mirror atomically.

  patchAppState(patch: AppStatePatchInput, opts?: { baseRev?: number }): ReturnType<typeof patchAppState> {
    return patchAppState(this.db, patch, opts);
  }

  /** Run `fn` as one atomic unit: everything it writes commits together or not at all. */
  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  /** One app row's JSON and position, or null. `name` is a collection name (characters, chats, …). */
  getRow(name: string, id: string): { seq: number; rev: number; data: Record<string, unknown> } | null {
    const table = APP_TABLES[name];
    if (!table) throw new Error(`unknown collection "${name}"`);
    const r = this.db.prepare(`SELECT seq, rev, data FROM ${table} WHERE id = ?`).get(id) as { seq: number; rev: number; data: string } | undefined;
    if (!r) return null;
    try { return { seq: r.seq, rev: r.rev, data: JSON.parse(r.data) as Record<string, unknown> }; } catch { return null; }
  }

  /** Every row of a collection (not chats: those carry messages), in order. */
  listRows(name: string): Array<Record<string, unknown>> {
    const table = APP_TABLES[name];
    if (!table || name === "chats") throw new Error(`cannot list collection "${name}"`);
    const out: Array<Record<string, unknown>> = [];
    for (const r of this.db.prepare(`SELECT data FROM ${table} ORDER BY seq`).all() as Array<{ data: string }>) {
      try { out.push(JSON.parse(r.data) as Record<string, unknown>); } catch { /* unreadable row: skipped, as everywhere */ }
    }
    return out;
  }

  saveHistory(e: Parameters<typeof saveHistory>[1]) { return saveHistory(this.db, e); }
  getHistory(id: number) { return getHistory(this.db, id); }
  getHistoryGroup(rev: number) { return getHistoryGroup(this.db, rev); }
  deleteHistory(id: number) { deleteHistory(this.db, id); }
  recordEvent(e: Parameters<typeof recordEvent>[1]) { recordEvent(this.db, e); }

  /** See getEpoch in appState.ts */
  epoch(): string {
    return getEpoch(this.db);
  }

  /** Latest app-state revision */
  rev(): number {
    return currentRev(this.db);
  }

  getChangesSince(since: number): ReturnType<typeof getChangesSince> {
    return getChangesSince(this.db, since);
  }

  countAfterPatch(patch: AppStatePatchInput) {
    return countAfterPatch(this.db, patch);
  }

  getAppState(): PersistedAppState {
    return getAppState(this.db);
  }

  /** `defaultPresetId`/`globalInstructions` omitted (undefined) means "leave as-is". */
  replaceAppState(state: Partial<PersistedAppState> &
    Pick<PersistedAppState, "characters" | "chats">): void {
    replaceAppState(this.db, state);
  }

  // ── Memory lifecycle ──────────────────────────────────────────────────────

  memoryChat(chatId: string) {
    const row = this.db.prepare("SELECT data FROM app_chats WHERE id = ?").get(chatId) as { data: string } | undefined;
    if (!row) return null;
    const chat = JSON.parse(row.data) as PersistedAppState["chats"][number];
    const lines = this.db.prepare("SELECT data FROM app_messages WHERE chat_id = ? ORDER BY seq")
      .pluck().all(chatId) as string[];
    chat.messages = lines.map(line => JSON.parse(line));
    return chat;
  }

  hasLaterMemory(chatId: string, messageId: string): boolean {
    return !!this.db.prepare(`
      SELECT 1 FROM memory_receipts r JOIN app_messages m ON m.chat_id = r.chat_id AND m.id = r.message_id
      WHERE r.chat_id = ? AND m.seq > (SELECT seq FROM app_messages WHERE chat_id = ? AND id = ?) LIMIT 1
    `).get(chatId, chatId, messageId);
  }

  // Regeneration replaces the reply ID, but keeps the line immediately before it.
  // Derive that position from durable history, never from a client-provided ordinal.
  memoryPredecessor(chatId: string, messageId: string): string {
    return this.db.prepare(`
      SELECT id FROM app_messages WHERE chat_id = ?
      AND seq < (SELECT seq FROM app_messages WHERE chat_id = ? AND id = ?)
      ORDER BY seq DESC LIMIT 1
    `).pluck().get(chatId, chatId, messageId) as string ?? "";
  }

  hasSettledPosition(chatId: string, messageId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM memory_receipts WHERE chat_id = ? AND predecessor = ?")
      .get(chatId, this.memoryPredecessor(chatId, messageId));
  }

  memoryReceipt(chatId: string, messageId: string): MemoryTurn | undefined {
    return this._turn("AND message_id = ?", chatId, messageId);
  }

  /** The newest settled turn. */
  lastTurn(chatId: string): MemoryTurn | undefined {
    return this._turn("ORDER BY rowid DESC LIMIT 1", chatId);
  }

  private _turn(which: string, ...args: string[]): MemoryTurn | undefined {
    const row = this.db.prepare(`SELECT message_id, revision, lines FROM memory_receipts WHERE chat_id = ? ${which}`)
      .get(...args) as { message_id: string; revision: string; lines: string | null } | undefined;
    return row && { messageId: row.message_id, revision: row.revision, lines: row.lines ? JSON.parse(row.lines) as string[] : null };
  }

  /** Take back the newest settled turn, if it is this one. See lib/db/turnUndo.ts. */
  undoLastTurn(chatId: string, messageId: string): boolean {
    return this.db.transaction(() => {
      if (this.lastTurn(chatId)?.messageId !== messageId) return false;
      const undo = this.db.prepare("SELECT undo FROM memory_receipts WHERE chat_id = ? AND message_id = ?")
        .pluck().get(chatId, messageId) as string | null;
      if (!undo) return false; // settled before turns kept a journal, or too long ago
      undoChanges(this.db, chatId, JSON.parse(undo) as TurnChange[]);
      for (const t of ["memory_receipts", "memory_snapshots"]) {
        this.db.prepare(`DELETE FROM ${t} WHERE chat_id = ? AND message_id = ?`).run(chatId, messageId);
      }
      return true;
    }).immediate();
  }

  /** Only synchronous work belongs here. The receipt and snapshot must outlive exactly the same writes. */
  commitMemoryTurn(chatId: string, messageId: string, revision: string, lines: string[], apply: () => void) {
    this.db.transaction(() => {
      const before = memoryImage(this.db, chatId);
      apply();
      const undo = turnChanges(before, memoryImage(this.db, chatId));
      this.saveMemorySnapshot(chatId, messageId);
      this.db.prepare("INSERT INTO memory_receipts (chat_id, message_id, revision, predecessor, lines, undo) VALUES (?, ?, ?, ?, ?, ?)")
        .run(chatId, messageId, revision, this.memoryPredecessor(chatId, messageId), JSON.stringify(lines), JSON.stringify(undo));
      // Only the newest turns can be taken back, so older journals are dead weight
      this.db.prepare(
        `UPDATE memory_receipts SET undo = NULL WHERE chat_id = ? AND undo IS NOT NULL AND rowid NOT IN
           (SELECT rowid FROM memory_receipts WHERE chat_id = ? ORDER BY rowid DESC LIMIT ?)`
      ).run(chatId, chatId, UNDO_TURNS);
    }).immediate();
  }

  /** Scene cards and what each settled reply's snapshot held, for lib/chat/chapters.ts. Reflections and bond cards are not scenes. */
  chapterRows(chatId: string): ChapterRows {
    const scenes = (this.db.prepare(`SELECT id, title, content, created_at AS at FROM memory_cards WHERE chat_id = ? AND tags LIKE '%"episode"%' ORDER BY id`)
      .all(chatId) as ChapterRows["scenes"]);
    const snaps = (this.db.prepare("SELECT message_id, created_at, data FROM memory_snapshots WHERE chat_id = ?")
      .all(chatId) as Array<{ message_id: string; created_at: number; data: string }>).map((s) => {
        let card: unknown;
        try { card = JSON.parse(s.data)?.marks?.card; } catch { /* unreadable: its time still counts */ }
        return { messageId: s.message_id, at: s.created_at, ...(typeof card === "number" ? { card } : {}) };
      });
    return { scenes, snaps };
  }

  /** Put right who was there for lines already remembered. null: no such group chat. See lib/db/presence.ts. */
  correctPresence(chatId: string, changes: PresenceChange[]): number | null {
    return this.db.transaction(() => {
      const chat = this.memoryChat(chatId);
      if (!chat?.memberIds || chat.memberIds.length < 2) return null;
      return correctPresence(this.db, chat, changes, (id, knownTo) => this.copyFactFor(id, knownTo));
    }).immediate();
  }

  /** Remove every memory row belonging to a chat */
  purgeChatMemory(chatId: string): void {
    const tx = this.db.transaction(() => {
      for (const t of ["facts", "relationship_stats", "commitments", "memory_cards", "core_memory", "entities", "memory_snapshots", "memory_receipts"]) {
        this.db.prepare(`DELETE FROM ${t} WHERE chat_id = ?`).run(chatId);
      }
    });
    tx();
  }

  /**
   * Purge memory for chats that no longer exist in app_chats — deleting a chat
   * in the UI otherwise leaves its drawer rows orphaned forever. 'legacy'
   * (the pre-migration scope) is exempt so migrated data is never silently
   * destroyed.
   */
  purgeOrphanedChatMemory(): string[] {
    const known = new Set(
      (this.db.prepare("SELECT id FROM app_chats").all() as Array<{ id: string }>).map((r) => r.id)
    );
    const referenced = new Set<string>();
    for (const t of ["facts", "relationship_stats", "commitments", "memory_cards", "core_memory", "entities", "memory_snapshots", "memory_receipts"]) {
      for (const r of this.db.prepare(`SELECT DISTINCT chat_id FROM ${t}`).all() as Array<{ chat_id: string }>) {
        referenced.add(r.chat_id);
      }
    }
    const orphans = [...referenced].filter((c) => !known.has(c) && c !== "legacy");
    for (const c of orphans) this.purgeChatMemory(c);
    return orphans;
  }

  // ── Memory transfer ───────────────────────────────────────────────────────

  /** Chats holding memories that involve a character — see lib/db/transfer.ts. */
  listMemorySources(characterId: string): ReturnType<typeof listMemorySources> {
    return listMemorySources(this.db, characterId);
  }

  transferMemory(fromChatId: string, toChatId: string): ReturnType<typeof transferMemory> {
    return transferMemory(this, this.db, fromChatId, toChatId);
  }

  // ── Assets ────────────────────────────────────────────────────────────────

  putAsset(bytes: Uint8Array, opts?: { video?: boolean; audio?: boolean }) { return putAsset(this.db, bytes, opts); }
  getAsset(hash: string) { return getAsset(this.db, hash); }
  gcAssets(graceSeconds?: number) { return gcAssets(this.db, graceSeconds); }
  referencedAssets() { return referencedAssets(this.db); }

  /**
   * Move inline data: URL avatars out of character and persona rows into assets.
   * Goes through patchAppState, so the revision moves and open tabs take the new
   * rows on their next poll. Safe to run every start: rows without one are skipped.
   * An avatar that is not a decodable image is left alone rather than lost.
   */
  migrateInlineAvatars(): number {
    let moved = 0;
    this.transaction(() => {
      const upserts: Record<string, Array<{ id: string }>> = {};
      for (const name of ["characters", "personas"]) {
        for (const row of this.listRows(name) as Array<Record<string, unknown> & { id: string }>) {
          const avatar = row.avatar;
          if (typeof avatar !== "string" || !avatar.startsWith("data:image/")) continue;
          const bytes = decodeDataUrl(avatar);
          if (!bytes) continue;
          try {
            const { hash } = this.putAsset(bytes);
            (upserts[name] ??= []).push({ ...row, avatar: assetUrl(hash) } as { id: string });
            moved++;
          } catch { /* not an image we accept: keep it inline */ }
        }
      }
      if (moved > 0) this.patchAppState({ upserts });
    });
    return moved;
  }

  // ── References between app rows ──────────────────────────────────────────

  /** Chats where a character is the 1:1 partner or a group member. */
  countChatsUsingCharacter(characterId: string): number {
    return (this.db.prepare(
      `SELECT COUNT(*) AS n FROM app_chats
        WHERE json_extract(data, '$.characterId') = ?
           OR EXISTS (SELECT 1 FROM json_each(json_extract(data, '$.memberIds')) WHERE value = ?)`
    ).get(characterId, characterId) as { n: number }).n;
  }

  /** Chats that explicitly list a lorebook (a chat with no list uses every book). */
  countChatsListingLorebook(lorebookId: string): number {
    return (this.db.prepare(
      `SELECT COUNT(*) AS n FROM app_chats
        WHERE EXISTS (SELECT 1 FROM json_each(json_extract(data, '$.lorebookIds')) WHERE value = ?)`
    ).get(lorebookId) as { n: number }).n;
  }

  // ── Key/value ─────────────────────────────────────────────────────────────

  getKv(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM app_kv WHERE key = ?").get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  /** null deletes the key. */
  setKv(key: string, value: string | null): void {
    if (value === null) this.db.prepare("DELETE FROM app_kv WHERE key = ?").run(key);
    else this.db.prepare("INSERT OR REPLACE INTO app_kv (key, value) VALUES (?, ?)").run(key, value);
  }

  // ── Branching ─────────────────────────────────────────────────────────────

  chatExists(chatId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM app_chats WHERE id = ?").get(chatId);
  }

  /** Record core memory + stats as they stand, keyed by the message just extracted. */
  saveMemorySnapshot(chatId: string, messageId: string): void {
    saveMemorySnapshot(this.db, chatId, messageId);
  }

  /** Copy a chat's memory as it was at a point in the story — see lib/db/branch.ts. */
  branchMemory(input: BranchMemoryInput): ReturnType<typeof branchMemory> {
    return branchMemory(this.db, input);
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /**
   * Resolve a fact's object to a display string.
   *
   * `lookup` defaults to a per-call query. Retrieval passes its own, backed by
   * the batch it already fetched, so rendering twenty facts doesn't mean
   * twenty more queries.
   */
  formatFactObject(
    chatId: string,
    fact: DbFact,
    lookup: (id: string) => DbEntity | null = (id) => this.getEntity(chatId, id)
  ): string {
    if (fact.objectId) {
      const e = lookup(fact.objectId);
      if (e) return e.name + (fact.objectLiteral ? ` / "${fact.objectLiteral}"` : "");
      return fact.objectId;
    }
    return fact.objectLiteral ? `"${fact.objectLiteral}"` : "";
  }


}
