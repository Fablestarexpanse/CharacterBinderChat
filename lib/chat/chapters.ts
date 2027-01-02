// ─── Story as chapters ───────────────────────────────────────────────────────
// A chat read as a story: its lines grouped under the scene titles memory already
// wrote (a scene card every eighth exchange, lib/server/episodeWriter.ts). No model
// is asked anything here. Which lines a scene covers is read from the snapshot each
// settled reply left (lib/db/branch.ts): the first reply whose snapshot holds the
// card is where that scene ends. Pure; the rows come from /api/drawer/chapters.

/** A scene card, as stored */
export interface SceneRow { id: number; title: string; content: string; at: number }
/** What a settled reply's snapshot says: the highest card id then (absent on old snapshots) and when */
export interface SnapRow { messageId: string; at: number; card?: number }
export interface ChapterRows { scenes: SceneRow[]; snaps: SnapRow[] }

export interface Chapter {
  title: string;
  /** What memory wrote about the scene. Absent on the lines after the last scene. */
  summary?: string;
  /** First and last message of the chapter, as indexes into the chat's messages */
  from: number;
  to: number;
}

export const CHAPTERS = {
  /** A scene that would make a chapter shorter than this joins the next one: in a group two characters' scenes can end a line apart */
  min: 6,
  /** Title of the lines after the last scene memory wrote */
  latest: "Since then",
};

/** The chat's chapters in order. Empty when memory has written no scene for these messages. */
export function chaptersOf(messageIds: string[], { scenes, snaps }: ChapterRows, min = CHAPTERS.min): Chapter[] {
  const index = new Map(messageIds.map((id, i) => [id, i]));
  const settled = snaps.filter((s) => index.has(s.messageId)).sort((a, b) => index.get(a.messageId)! - index.get(b.messageId)!);
  const chapters: Chapter[] = [];
  let from = 0;
  for (const scene of [...scenes].sort((a, b) => a.id - b.id)) {
    const snap = settled.find((s) => (s.card !== undefined ? s.card >= scene.id : s.at >= scene.at));
    if (!snap) continue;                        // written for a reply that is gone (regenerated, deleted)
    const to = index.get(snap.messageId)!;
    if (to - from + 1 < min) continue;
    chapters.push({ title: scene.title.trim() || `Chapter ${chapters.length + 1}`, summary: scene.content.trim(), from, to });
    from = to + 1;
  }
  const last = messageIds.length - 1;
  if (!chapters.length || from > last) return chapters;
  if (last - from + 1 < min) chapters[chapters.length - 1].to = last;
  else chapters.push({ title: CHAPTERS.latest, from, to: last });
  return chapters;
}
