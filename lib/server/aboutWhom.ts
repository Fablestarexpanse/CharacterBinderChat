// ─── Whose fact it is ─────────────────────────────────────────────────────────
// "He's in hospital in Marlow", says Theo about his father, and a small memory model
// writes that Theo is in hospital. Whom a sentence is about is in its own words, so it
// is read there. Only a clear miss is refused: the lines are never used to guess an owner.

import { normPredicate, predicateFamily } from "@/lib/db/predicates";
import { coverage, topicWords } from "@/lib/text/overlap";
import type { PromiseLine } from "@/lib/server/promisor";

const FAMILIES = new Set(["location", "workplace", "identity", "status"]);
/** What somebody is, has wrong with them, or where they are. Not what they feel or do about someone else's trouble. */
const isState = (predicate: string) => FAMILIES.has(predicateFamily(predicate)) ||
  /^(?:is|was|lives|works|stays|staying|located|serves|posted)(?:_|$)|injur|illness|disease|condition|allerg|diagnos/.test(normPredicate(predicate));

const ABSENT = /\b(?:he|she|they|he's|she's|they're|hes|shes|theyre|his|her|their|my (?:\w+ )?(?:mother|mum|mom|father|dad|brother|sister|son|daughter|wife|husband|aunt|uncle|cousin|boss|friend))\b/i;
const SPEAKER = /\b(?:i|i'm|im|i've|ive|i'll|i'd|me|we|we're|we've|us|myself)\b/i;
const LISTENER = /\b(?:you|you're|youre|you've|your|yours|u|ur)\b/i;

/** What is said aloud, and the narration, which calls the speaker "she" too. A line with no marks at all is all speech. */
function parts(text: string): { said: string; told: string } {
  const plain = text.replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
  const quotes = /"([^"]*)"/g, actions = /\*[^*]*\*/g;
  return plain.includes('"')
    ? { said: [...plain.matchAll(quotes)].map((m) => m[1]).join(" . "), told: plain.replace(quotes, " ") }
    : { said: plain.replace(actions, " . "), told: (plain.match(actions) ?? []).join(" ") };
}

/**
 * True when a state filed under `subject`, one of the people talking, was only ever said of
 * somebody else: every sentence with the fact in it speaks of a "he" or "she", and neither of
 * its speaker (when that is the subject) nor to or of the subject.
 */
export function saidOfAnother(subject: string, name: string, predicate: string, object: string, lines: PromiseLine[]): boolean {
  if (!isState(predicate) || !lines.some((l) => l.by === subject)) return false;
  const what = topicWords(object.replace(/_/g, " "));
  if (!what.size) return false;
  let about = false;
  for (const { by, text } of lines) {
    const { said, told } = parts(text);
    if (coverage(what, topicWords(told)) >= 0.5) return false; // seen, not said: cannot tell of whom
    for (const sentence of said.split(/[.!?;\n]+/)) {
      const words = topicWords(sentence), self = by === subject ? SPEAKER : LISTENER;
      if (coverage(what, words) < 0.5) continue;
      if (coverage(words, what) === 1 && !ABSENT.test(sentence) && !self.test(sentence)) continue; // "Marlow?" is an echo
      if (!ABSENT.test(sentence) || self.test(sentence) || (name && sentence.toLowerCase().includes(name.toLowerCase()))) return false;
      about = true;
    }
  }
  return about;
}
