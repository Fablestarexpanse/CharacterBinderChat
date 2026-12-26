// ─── Who made the promise ─────────────────────────────────────────────────────
// Small memory models write your promise down as the character's, often as well as
// yours, and then the character claims it. Who said "I'll" is in the lines, so read
// it there. When the lines do not settle it, the model's answer stands.

import { coverage, topicWords } from "@/lib/text/overlap";

export interface PromiseLine { by: string; text: string }

const BINDS_SPEAKER = /\b(?:I(?:'ll| will| shall| swear| vow)|I(?:'ve)?(?: still)? (?:promised?|owe)|I give you my word)\b/i;

/** The one person whose own "I'll …" the description repeats, or null when that is not clear. */
export function promisorOf(lines: PromiseLine[], description: string, names: string[] = []): string | null {
  const people = topicWords([...names, "player"].join(" "));
  // The model adds "with a deadline implied by the conversation": its own words, nobody's
  const plainly = description.replace(/\b(?:with (?:a |an |no )?)?deadline\b.*$/i, "");
  const promised = new Set([...topicWords(plainly)].filter((w) => !people.has(w)));
  if (promised.size < 2) return null;

  const best = new Map<string, number>();
  const bound = new Set<string>();
  for (const { by, text } of lines) {
    const plain = text.replace(/’/g, "'");
    const share = coverage(promised, topicWords(plain));
    best.set(by, Math.max(best.get(by) ?? 0, share));
    // By clause: in "you'll teach me and I'll bring candles" only the candles are the speaker's
    if (share >= 0.7 && plain.split(/[.!?,;:*"\n]|\band\b|\bbut\b/i).some((clause) => {
      if (!BINDS_SPEAKER.test(clause)) return false;
      const own = topicWords(clause), said = [...own].filter((w) => promised.has(w)).length;
      return said >= 2 || (said > 0 && said === own.size);
    })) bound.add(by);
  }
  if (bound.size !== 1) return null;
  const [who] = bound;
  // Someone else saying it back in the same words leaves it open
  return [...best].every(([by, share]) => by === who || share <= best.get(who)! - 0.3) ? who : null;
}
