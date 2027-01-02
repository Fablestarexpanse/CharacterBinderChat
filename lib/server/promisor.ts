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

const OATH = /\bI (?:promise|swear|vow)\b|\bI give you my word\b|\byou have my word\b/i;
const OATH_ALONE = /^(?:and )?(?:that(?:'s| is) a promise|you have my word|I (?:promise|swear)(?: it| you)?|I give you my word|my word on it)$/i;
const WILL = /\bI(?:'ll| will| shall)\s+(.+)$/i;
// "If you touch it again I swear I'll …" is a threat or a bargain, not something owed
const HEDGED = /\b(?:if|unless|again|or else|maybe|might|try to)\b/i;

/**
 * Promises said in so many words in these lines: "I promise I'll bring lamp oil on Friday",
 * or "I'll keep it lit. That's a promise." The memory model misses about half of yours when the
 * character says something promise-like in reply, and a promise you gave in those words is the
 * one you will expect to be held to. Only the plain oath counts: a bare "I'll" is left to the model.
 */
export function saidOutright(lines: PromiseLine[]): Array<{ by: string; description: string }> {
  const out: Array<{ by: string; description: string }> = [];
  for (const { by, text } of lines) {
    const sentences = text.replace(/’/g, "'").split(/[.!?\n*"“”]+/).map((x) => x.trim()).filter(Boolean);
    sentences.forEach((sentence, i) => {
      const oathHere = OATH.test(sentence), oathNext = OATH_ALONE.test(sentences[i + 1] ?? "");
      if (!oathHere && !oathNext) return;
      const what = WILL.exec(sentence)?.[1]?.replace(/,?\s*I (?:promise|swear|vow)\b.*$/i, "").trim();
      if (!what || HEDGED.test(sentence) || topicWords(what).size < 2) return;
      const description = what[0].toUpperCase() + what.slice(1);
      if (!out.some((o) => o.by === by && o.description === description)) out.push({ by, description });
    });
  }
  return out;
}

/** Whether a promise the model wrote down is that one: most of its words, from the same person */
export const sameOath = (written: string, outright: string): boolean => {
  const want = topicWords(outright);
  return want.size > 0 && coverage(want, topicWords(written)) >= 0.6;
};

/** "Bring you lamp oil" read later says nothing of who: the listener's name goes where "you" was */
export const toName = (description: string, listener: string): string => !listener.trim() ? description : description
  .replace(/\byours\b/gi, `${listener}'s`).replace(/\byour\b/gi, `${listener}'s`).replace(/\byou\b/gi, listener);
