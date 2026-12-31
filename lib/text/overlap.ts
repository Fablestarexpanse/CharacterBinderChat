// ─── Lexical overlap ──────────────────────────────────────────────────────────
// The fallback used everywhere embeddings are unavailable or overkill: strip
// punctuation, keep the words long enough to carry meaning, and compare sets.
//
// Every caller had its own inline copy of the tokenizer, in three slightly
// different shapes, which made the one deliberate difference — the
// resolved-commitment rule below scores coverage of the incoming phrase, not
// symmetric similarity — look like another accident.

/**
 * Lowercased, accents off ("José" meets "Jose"), and everything that is not a letter,
 * mark or digit of ANY script made a space. Latin only, it once turned every Cyrillic
 * name into nothing, and so into the same person.
 */
const plain = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/** Words of four characters or more, lowercased, punctuation stripped. */
export function contentWords(text: string): Set<string> {
  return new Set(plain(text).split(" ").filter((w) => w.length > 3));
}

// Common words that say nothing about what a line is about
const FILLER = new Set(("the and for are was were has had have with that this from they them their there then than what when where who why how you your "
  + "yours his her him she its our ours out off into onto over about been being but not can could would should will just like some any all one two did does "
  + "done get got let too very more most much here now know said say says tell told think want back still even ever never really maybe okay yes").split(" "));

/** The words that tell what a text is about: no filler, and endings cut so "boats" meets "boat". */
export function topicWords(text: string): Set<string> {
  return new Set(
    text.toLowerCase().replace(/['’]\w+/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ")
      .filter((w) => w.length > 2 && !FILLER.has(w))
      .map((w) => w.length > 4 ? w.replace(/(?:ies|ied)$/, "y").replace(/(?:ing|ed|es|s|e)$/, "") : w.replace(/(?<=\w{3})s$/, ""))
  );
}

/** Whole text, lowercased and punctuation-flattened — for comparing short strings whole. */
export function normalizeText(text: string): string {
  return plain(text);
}

/** Symmetric similarity: shared words over total distinct words. 0 when either side is empty. */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let overlap = 0;
  for (const w of a) if (b.has(w)) overlap++;
  return overlap / (a.size + b.size - overlap);
}

/**
 * Asymmetric: what share of `needle`'s words appear in `haystack`. Used for
 * ranking a stored item against the current conversation, where the
 * conversation is much longer and a symmetric score would punish it for that.
 */
export function coverage(needle: Set<string>, haystack: Set<string>): number {
  if (needle.size === 0) return 0;
  let hit = 0;
  for (const w of needle) if (haystack.has(w)) hit++;
  return hit / needle.size;
}
