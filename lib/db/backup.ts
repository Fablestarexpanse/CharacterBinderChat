// ─── Backup and restore ───────────────────────────────────────────────────────
// File-level operations on the SQLite database: write a consistent snapshot, look
// inside a candidate file without trusting it, and swap one in for the live
// database. Server-only.
//
// Why a database snapshot and not the JSON export: the JSON export holds
// characters and chats only. Everything the memory system built (facts, core
// memory, relationship stats, scene cards, branch snapshots) lives in other tables,
// so a "backup" without them loses the part that is hardest to recreate.
//
// Two decisions worth knowing:
//   • API keys are NOT in a backup. They are stored encrypted with a key that lives
//     beside the database, not in it; a backup that carried them would be unreadable
//     elsewhere anyway, and one that did not strip them would put credentials in a
//     file people email and sync. On RESTORE the live keys are carried over, so
//     restoring does not log you out of your providers.
//   • A restore always mints a new epoch. Open tabs compare epochs and reload when it
//     changes, because after a restore their idea of "what changed since revision N"
//     no longer means anything.

import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

/** Tables a FableChat database must have to be worth restoring. */

/**
 * app_kv keys that describe this computer, not the story: where the voice server is installed (and so
 * which program FableChat runs) and the folder media copies are written to. A restore keeps the live
 * values and ignores the backup's.
 */
export const MACHINE_KEYS = ["voice:runtime", "media:saveFolder", "builtin:model"];

/**
 * Keys a restore takes from the backup only when this install has none: the addresses of the model
 * programs. A backup from somebody else would otherwise send every prompt to an address of theirs.
 */
export const KEEP_LIVE_KEYS = ["providers:settings"];

const kvOf = (db: Database.Database, key: string): string | null =>
  (db.prepare("SELECT value FROM app_kv WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;

/** Ids of the media connections that are the same service at the same address in both lists (raw app_kv JSON) */
export function sameConnections(a: string | null, b: string | null): Set<string> {
  const rows = (raw: string | null): Array<{ id?: unknown; provider?: unknown; baseUrl?: unknown }> => {
    try { const v = JSON.parse(raw ?? "[]"); return Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []; } catch { return []; }
  };
  const mine = new Map(rows(b).map((c) => [String(c.id), `${String(c.provider)} ${String(c.baseUrl)}`]));
  return new Set(rows(a).filter((c) => mine.get(String(c.id)) === `${String(c.provider)} ${String(c.baseUrl)}`).map((c) => String(c.id)));
}

export const REQUIRED_TABLES = [
  "app_characters", "app_chats", "app_messages", "app_personas", "app_lorebooks", "app_scenarios",
  "app_presets", "app_kv", "entities", "facts", "relationship_stats", "memory_cards", "commitments", "core_memory",
] as const;

const SQLITE_MAGIC = "SQLite format 3\0";

export interface BackupSummary {
  characters: number; chats: number; messages: number; personas: number; lorebooks: number; scenarios: number;
  facts: number; entities: number;
  /** Unix seconds the backup was written, or null if the file did not record it */
  madeAt: number | null;
  bytes: number;
}

export type InspectResult = { ok: true; summary: BackupSummary } | { ok: false; error: string };

const count = (db: Database.Database, table: string) =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

/**
 * Look inside a file that claims to be a FableChat backup, without trusting it:
 * right magic bytes, opens read-only, passes SQLite's own integrity check, and has
 * the tables the app needs. Never throws; a failure is an `error` string a person
 * can read.
 */
export function inspectBackup(file: string): InspectResult {
  let fd: number | null = null;
  try {
    const stat = fs.statSync(file);
    if (stat.size < 512) return { ok: false, error: "That file is too small to be a FableChat backup." };
    fd = fs.openSync(file, "r");
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    if (head.toString("latin1") !== SQLITE_MAGIC) return { ok: false, error: "That is not a FableChat backup (it is not a database file)." };
  } catch (e) {
    return { ok: false, error: `Could not read the file: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }

  let db: Database.Database | null = null;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    const integrity = db.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") return { ok: false, error: `The backup is damaged (${String(integrity).slice(0, 120)}).` };

    // FableChat's own schema is tables and indexes. A trigger or a view is code that runs inside
    // every later write: one on app_kv put a folder of the sender's back after the restore had
    // removed it, and the app would have run a program from there.
    const code = db.prepare("SELECT type, name FROM sqlite_master WHERE type NOT IN ('table', 'index')").all() as Array<{ type: string; name: string }>;
    if (code.length > 0) return { ok: false, error: `That file is not a backup FableChat wrote: it carries a ${code[0].type} ("${String(code[0].name).slice(0, 60)}"), which can change what is restored. It was not used.` };

    const have = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name));
    const missing = REQUIRED_TABLES.filter((t) => !have.has(t));
    if (missing.length > 0) return { ok: false, error: `That database is not a FableChat backup (missing ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? "…" : ""}).` };

    const made = db.prepare("SELECT value FROM app_kv WHERE key = 'backup_made_at'").get() as { value: string } | undefined;
    return {
      ok: true,
      summary: {
        characters: count(db, "app_characters"), chats: count(db, "app_chats"), messages: count(db, "app_messages"),
        personas: count(db, "app_personas"), lorebooks: count(db, "app_lorebooks"), scenarios: count(db, "app_scenarios"),
        facts: count(db, "facts"), entities: count(db, "entities"),
        madeAt: made ? Number(JSON.parse(made.value)) || null : null,
        bytes: fs.statSync(file).size,
      },
    };
  } catch (e) {
    return { ok: false, error: `Could not open the backup: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    db?.close();
  }
}

/**
 * Write a consistent snapshot of a live database to `dest` using SQLite's online
 * backup API (safe while the app is writing), then make the copy shareable: stamp
 * when it was made, strip stored API keys, and compact it.
 */
export async function writeBackup(live: Database.Database, dest: string): Promise<void> {
  await live.backup(dest);
  const copy = new Database(dest);
  try {
    copy.prepare("INSERT OR REPLACE INTO app_kv (key, value) VALUES ('backup_made_at', ?)").run(JSON.stringify(Math.floor(Date.now() / 1000)));
    copy.prepare("DELETE FROM app_kv WHERE key LIKE 'secret:%'").run();
    for (const k of MACHINE_KEYS) copy.prepare("DELETE FROM app_kv WHERE key = ?").run(k);
    copy.exec("VACUUM");
  } finally {
    copy.close();
  }
}

export interface SwapOptions {
  /** The live database file */
  livePath: string;
  /** A validated candidate, in the SAME directory as the live file so the rename is atomic */
  stagedPath: string;
  /** Release the live file. Called after validation, immediately before the swap. */
  closeLive: () => void;
  /** Safety copies of replaced databases to keep. Default 3. */
  keepCopies?: number;
}

export interface SwapResult {
  /** Where the database that was replaced now lives, so a mistake can be undone by hand */
  preRestorePath: string;
  summary: BackupSummary;
}

/**
 * Replace the live database with `stagedPath`.
 *
 * Order matters and every step after the live file is closed has a way back:
 * the old file is renamed (never deleted), and if installing the new one fails
 * the old one is put back. API keys in the live database are written into the new
 * one if it has none, so a restore does not sign you out of your providers.
 */
export function swapInDatabase(o: SwapOptions): SwapResult {
  const inspected = inspectBackup(o.stagedPath);
  if (!inspected.ok) throw new Error(inspected.error);

  // Read the live keys while the live file is still open and consistent
  let secrets: Array<{ key: string; value: string }> = [];
  let local: Array<{ key: string; value: string }> = [];
  let kept: Array<{ key: string; value: string }> = [];
  let liveConnections: string | null = null;
  try {
    const live = new Database(o.livePath, { readonly: true, fileMustExist: true });
    try {
      secrets = live.prepare("SELECT key, value FROM app_kv WHERE key LIKE 'secret:%'").all() as typeof secrets;
      local = live.prepare(`SELECT key, value FROM app_kv WHERE key IN (${MACHINE_KEYS.map(() => "?").join(",")})`).all(...MACHINE_KEYS) as typeof local;
      kept = live.prepare(`SELECT key, value FROM app_kv WHERE key IN (${KEEP_LIVE_KEYS.map(() => "?").join(",")})`).all(...KEEP_LIVE_KEYS) as typeof kept;
      liveConnections = kvOf(live, "media:connections");
    }
    finally { live.close(); }
  } catch { /* a live database with no kv table has no keys to carry */ }

  o.closeLive();

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const preRestorePath = `${o.livePath}.pre-restore-${stamp}`;
  const sidecars = ["-wal", "-shm"];

  // Move the old database (and any leftover WAL/SHM, which would otherwise be
  // applied to the NEW file) out of the way
  fs.renameSync(o.livePath, preRestorePath);
  for (const s of sidecars) if (fs.existsSync(/*turbopackIgnore: true*/ o.livePath + s)) fs.renameSync(/*turbopackIgnore: true*/ o.livePath + s, /*turbopackIgnore: true*/ preRestorePath + s);

  try {
    fs.renameSync(o.stagedPath, o.livePath);
    const restored = new Database(o.livePath);
    try {
      const put = restored.prepare("INSERT INTO app_kv (key, value) VALUES (?, ?)");
      // Keys are this install's: a backup FableChat wrote has none, so any it carries are dropped
      restored.prepare("DELETE FROM app_kv WHERE key LIKE 'secret:%'").run();
      // A media key goes back only to the connection it was entered for: same id, same service, same address
      const same = sameConnections(kvOf(restored, "media:connections"), liveConnections);
      for (const s of secrets) if (!s.key.startsWith("secret:media:") || same.has(s.key.slice("secret:media:".length))) put.run(s.key, s.value);
      // Where the models are is this computer's too, once it has been set here
      for (const k of KEEP_LIVE_KEYS) {
        const mine = kept.find((x) => x.key === k);
        if (mine) { restored.prepare("DELETE FROM app_kv WHERE key = ?").run(k); put.run(k, mine.value); }
      }
      // Settings about this machine come from this machine, never from the backup: a backup could
      // otherwise point FableChat at a program to run (the voice server's Python) or a folder to write
      const drop = restored.prepare("DELETE FROM app_kv WHERE key = ?");
      for (const k of MACHINE_KEYS) drop.run(k);
      for (const s of local) put.run(s.key, s.value);
      restored.prepare("INSERT OR REPLACE INTO app_kv (key, value) VALUES ('epoch', ?)").run(JSON.stringify(randomBytes(12).toString("hex")));
      restored.prepare("DELETE FROM app_kv WHERE key = 'backup_made_at'").run();
      // Read back what was just written: anything but this machine's own values means the file changed them
      const now = restored.prepare(`SELECT key, value FROM app_kv WHERE key IN (${MACHINE_KEYS.map(() => "?").join(",")})`).all(...MACHINE_KEYS) as typeof local;
      const asText = (rows: typeof local) => JSON.stringify([...rows].sort((a, b) => a.key.localeCompare(b.key)));
      if (asText(now) !== asText(local)) throw new Error("the backup changed this computer's settings while it was being restored, so it was not used");
    } finally {
      restored.close();
    }
  } catch (e) {
    // Put the old database back; the caller reopens it as if nothing happened
    // The paths are computed on purpose (the live file and its safety copy), so the
    // bundler is told not to treat them as project files to trace.
    try { fs.rmSync(o.livePath, { force: true }); for (const s of sidecars) fs.rmSync(/*turbopackIgnore: true*/ o.livePath + s, { force: true }); } catch { /* best effort */ }
    fs.renameSync(preRestorePath, o.livePath);
    for (const s of sidecars) if (fs.existsSync(/*turbopackIgnore: true*/ preRestorePath + s)) fs.renameSync(/*turbopackIgnore: true*/ preRestorePath + s, /*turbopackIgnore: true*/ o.livePath + s);
    throw new Error(`Restore failed and was rolled back: ${e instanceof Error ? e.message : String(e)}`);
  }

  pruneCopies(o.livePath, o.keepCopies ?? 3);
  return { preRestorePath, summary: inspected.summary };
}

/** Keep the newest `keep` safety copies of replaced databases; delete the rest. */
export function pruneCopies(livePath: string, keep: number): void {
  const dir = path.dirname(livePath), base = path.basename(livePath) + ".pre-restore-";
  const copies = fs.readdirSync(dir)
    .filter((f) => f.startsWith(base) && !f.endsWith("-wal") && !f.endsWith("-shm"))
    .sort()                                           // the timestamp sorts chronologically
    .reverse();
  for (const old of copies.slice(keep)) {
    for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(path.join(dir, old + suffix), { force: true });
  }
}
