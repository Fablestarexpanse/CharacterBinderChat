// ─── Story recall: old lines, in the words used then ─────────────────────────
// Memory keeps what a model wrote down about a line. A price, a name or a turn
// of phrase it did not write down was gone once the line left the window, though
// the chat itself still holds every word. This finds the few old lines that the
// newest ones are about. Pure and client-safe: the browser has the whole chat.

import { topicWords } from "@/lib/text/overlap";

export interface OldLine { who: string; text: string }
export interface RecallOptions {
  /** How many lines at most */
  places?: number;
  /** Also show the line said next to a found one (the question it answers, or its answer) */
  pair?: boolean;
  /** A found line must share this much with the newest lines, in rarity-weighted words */
  floor?: number;
}

/** The trial's switch and settings. Off until the far-recall runs say it earns its room. */
export const RECALL: RecallOptions & { on: boolean } = { on: false, places: 4, pair: false, floor: 3 };

/**
 * The lines out of `old` (in story order, only what this character heard and no
 * longer sees) that `recent` (oldest first) is most about. The newest line counts
 * in full, the ones before it for less. A word most old lines share finds nothing.
 */
export function recallLines(old: OldLine[], recent: string[], { places = 4, pair = false, floor = 3 }: RecallOptions = {}): OldLine[] {
  if (!old.length || !recent.length) return [];
  const docs = old.map((l) => topicWords(`${l.text}`));
  const df = new Map<string, number>();
  for (const d of docs) for (const w of d) df.set(w, (df.get(w) ?? 0) + 1);
  const mean = docs.reduce((n, d) => n + d.size, 0) / docs.length || 1;
  const idf = (w: string) => Math.log(1 + (docs.length - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));

  const want = new Map<string, number>();
  recent.toReversed().forEach((line, back) => {
    for (const w of topicWords(line)) if (!want.has(w)) want.set(w, back === 0 ? 1 : 0.4);
  });

  const scored = docs.map((d, i) => {
    let score = 0;
    for (const [w, weight] of want) if (d.has(w)) score += weight * idf(w);
    // BM25's length rule with every word counted once: a long line is not a better match
    return { i, score: score * 2.2 / (1 + 1.2 * (0.25 + 0.75 * d.size / mean)) };
  }).filter((s) => s.score >= floor).sort((a, b) => b.score - a.score || b.i - a.i);

  const picked = new Set<number>();
  for (const s of scored) {
    if (picked.size >= places) break;
    picked.add(s.i);
    // The other half of the exchange: what was asked, or what was answered
    const next = old[s.i + 1] && old[s.i + 1].who !== old[s.i].who ? s.i + 1 : s.i - 1;
    if (pair && picked.size < places && old[next] && old[next].who !== old[s.i].who) picked.add(next);
  }
  return [...picked].sort((a, b) => a - b).map((i) => old[i]);
}

/** The block the model reads. Empty when nothing was found. */
export function recalledBlock(lines: OldLine[]): string {
  if (!lines.length) return "";
  return "[Said earlier in this story, word for word. These lines are no longer in the conversation below, and they did happen]\n" +
    lines.map((l) => `  - ${l.who}: ${l.text.replace(/\s+/g, " ").trim()}`).join("\n");
}
