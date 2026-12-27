// ─── Correcting who was there ─────────────────────────────────────────────────
// You say afterwards that Elias was not in the room for some lines (or that he
// was). The lines carry their own audience, but memory was already written from
// them. Every settled reply left a snapshot whose marks are the highest row ids
// of that moment, so the rows between two snapshots are the ones that turn wrote.
//
// This edits `known_to` in place, which nothing else may do: it is not somebody
// learning a thing later, it is what that turn should have written.

import type { Database as DB } from "better-sqlite3";
import { settledWindow } from "@/lib/chat/attendance";
import { topicWords } from "@/lib/text/overlap";
import type { Chat, Message } from "@/lib/types";

export interface PresenceChange { id: string; /** null: nobody had recorded it */ was: string[] | null; now: string[] }

type Row = { id: number; known_to: string; made: number };
type Marks = { fact: number; card: number; commitment: number };

/** `chat` as saved. Returns how many memories now have other people on them. */
export function correctPresence(
  db: DB, chat: Chat, changes: PresenceChange[],
  /** Give people a live copy of a fact they never saw replaced */
  copyFact: (factId: number, knownTo: string[]) => void,
): number {
  const members = chat.memberIds ?? [];
  const byId = new Map(changes.map((c) => [c.id, c]));
  const was = (m: Message) => byId.get(m.id)?.was ?? (byId.has(m.id) ? null : m.attendance?.memberIds ?? null);
  const goneFrom = (lines: Message[]) => new Set(lines.flatMap((m) => {
    const c = byId.get(m.id);
    return c ? (c.was ?? members).filter((id) => !c.now.includes(id)) : [];
  }));
  // Only somebody there for all of a turn learned what came out of it
  const cameTo = (lines: Message[]) => new Set(lines.flatMap((m) => {
    const c = byId.get(m.id);
    return c ? c.now.filter((id) => !(c.was ?? members).includes(id)) : [];
  }).filter((id) => lines.every((m) => (byId.get(m.id)?.now ?? m.attendance?.memberIds ?? members).includes(id))));

  const old: Chat = { ...chat, messages: chat.messages.map((m) => {
    const before = was(m);
    return { ...m, attendance: before ? { memberIds: before, personaId: m.attendance?.personaId ?? null } : undefined };
  }) };

  const snaps = new Map((db.prepare("SELECT message_id, created_at, data FROM memory_snapshots WHERE chat_id = ?")
    .all(chat.id) as Array<{ message_id: string; created_at: number; data: string }>).map((s) => {
    let marks: Marks | undefined;
    try { marks = JSON.parse(s.data).marks; } catch { /* unreadable: its time still counts */ }
    return [s.message_id, { at: s.created_at, marks }];
  }));

  let changed = 0;
  let from = 0;
  let last: { at: number; marks?: Marks } = { at: 0, marks: { fact: 0, card: 0, commitment: 0 } };
  chat.messages.forEach((reply, i) => {
    const snap = snaps.get(reply.id);
    if (!snap) return;
    const lines = chat.messages.slice(from, i + 1).filter((m) => !m.error && !m.imageJobId);
    const prev = last;
    from = i + 1;
    last = snap;
    // A scene is written from more lines than its turn: the whole window as it was read
    const window = settledWindow(old, reply.id)?.messages ?? chat.messages.slice(Math.max(0, i - 15), i + 1);
    const gone = goneFrom(lines), came = cameTo(lines), goneScene = goneFrom(window);
    if (!gone.size && !came.size && !goneScene.size) return;

    // Earlier lines are read along as context, and models store things from them again.
    // A memory with more of its words there than in this turn's own lines came from there.
    const wordsOf = (ms: Message[]) => topicWords(ms.map((m) => m.content).join(" "));
    const mine = new Set(lines.map((m) => m.id)), here = wordsOf(lines);
    const before = window.filter((m) => !mine.has(m.id) && goneFrom([m]).size);
    const there = wordsOf(before), goneBefore = goneFrom(before);
    const goneFor = (text: string) => {
      const words = [...topicWords(text.replace(/_/g, " "))];
      const shared = (set: Set<string>) => words.filter((w) => set.has(w)).length;
      return shared(there) > shared(here) ? new Set([...gone, ...goneBefore]) : gone;
    };

    // Rows older than the reply itself were carried over or typed in, not written by this turn
    const since = Math.floor(Date.parse(reply.timestamp) / 1000) || 0;
    const written = (table: string, made: string, mark: keyof Marks) => {
      const exact = prev.marks && snap.marks;
      return db.prepare(`SELECT *, ${made} AS made FROM ${table} WHERE chat_id = ? AND ${made} >= ? AND ${
        exact ? "id" : made} > ? AND ${exact ? "id" : made} <= ? ORDER BY id`)
        .all(chat.id, since, exact ? prev.marks![mark] : prev.at, exact ? snap.marks![mark] : snap.at) as Array<Row & Record<string, unknown>>;
    };
    /** The row's people afterwards, or null when they are as they were */
    const fixed = (row: Row, out: Set<string>, add: Set<string>): string[] | null => {
      const known = JSON.parse(row.known_to) as string[];
      const base = known.length ? known : [...members, "player"];
      const next = [...base.filter((id) => !out.has(id) && id !== "player"), ...[...add].filter((id) => !base.includes(id)), "player"];
      return next.length === base.length && next.every((id) => base.includes(id)) ? null : next;
    };
    const none = new Set<string>();
    const stamp = (table: string, id: number, known: string[]) => {
      db.prepare(`UPDATE ${table} SET known_to = ? WHERE id = ?`).run(JSON.stringify(known), id);
      changed++;
    };

    for (const c of written("commitments", "created_at", "commitment")) {
      const next = fixed(c, goneFor(String(c.description)), came);
      if (next) stamp("commitments", c.id, next);
    }
    for (const c of written("memory_cards", "created_at", "card")) {
      const tags = JSON.parse(String(c.tags)) as string[];
      // An understanding is one person's own, and a scene may reach back before these lines
      const next = tags.includes("bond") ? fixed(c, gone, came) : fixed(c, goneScene, none);
      if (next) stamp("memory_cards", c.id, next);
    }

    const facts = written("facts", "t_ingested", "fact");
    // What somebody who missed a change still believes is a live copy of the replaced row, start time and all
    const same = `c.chat_id = o.chat_id AND c.id > o.id AND c.superseded_by IS NULL AND c.subject_id = o.subject_id
      AND c.predicate = o.predicate AND c.object_id IS o.object_id AND c.object_literal IS o.object_literal AND c.t_valid_start = o.t_valid_start`;
    const isCopy = db.prepare(`SELECT 1 FROM facts c JOIN facts o ON ${same} WHERE c.id = ? AND o.superseded_by IS NOT NULL`);
    const copiesOf = db.prepare(`SELECT c.id, c.known_to FROM facts o JOIN facts c ON ${same} WHERE o.id = ?`);
    for (const f of facts) {
      if (isCopy.get(f.id)) continue; // theirs alone, not something said here
      const gone = goneFor(`${f.predicate} ${f.object_id ?? f.object_literal}`);
      const next = fixed(f, gone, came);
      if (!next) continue;
      stamp("facts", f.id, next);
      const tellers = JSON.parse(String(f.told_by || "{}")) as Record<string, string>;
      for (const id of gone) delete tellers[id];
      db.prepare("UPDATE facts SET told_by = ? WHERE id = ?").run(JSON.stringify(tellers), f.id);

      for (const o of db.prepare("SELECT id, known_to FROM facts WHERE chat_id = ? AND superseded_by = ?").all(chat.id, f.id) as Row[]) {
        const knew = JSON.parse(o.known_to) as string[];
        // They missed the change, so for them the old fact still holds
        const copies = copiesOf.all(o.id) as Row[];
        const missed = [...gone].filter((id) => !knew.length || knew.includes(id));
        if (missed.length) copyFact(o.id, [...missed, "player"]);
        // They were there for it after all, so their copy of the old one ends
        for (const c of copies) {
          const left = (JSON.parse(c.known_to) as string[]).filter((id) => id !== "player" && !next.includes(id));
          if (left.length) db.prepare("UPDATE facts SET known_to = ? WHERE id = ?").run(JSON.stringify([...left, "player"]), c.id);
          else db.prepare("UPDATE facts SET t_valid_end = ?, superseded_by = ? WHERE id = ? AND superseded_by IS NULL").run(f.made, f.id, c.id);
        }
      }
    }
  });
  return changed;
}
