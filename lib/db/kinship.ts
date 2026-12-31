// ─── Family facts that cannot be right ───────────────────────────────────────
// Small memory models hand out relatives freely: after a chat about a sister, a
// mother and a cat, the cat was somebody's father and the mother also a sister.
// Family facts are always in the prompt, so each wrong one costs a right one its
// place. This needs no model: the relation has to have been said.

import { normPredicate } from "@/lib/db/predicates";

const RELATION = /(?:^|_)((?:step|grand|half_?|god|foster_?)?(?:sister|brother|mother|father|son|daughter)|mum|mom|dad|aunt|uncle|cousin|niece|nephew)s?(?=_|$)/;

// What people say for it, seen from either side: "my mum Ingrid" also makes Ingrid's daughter
const SIBLING = "siblings?|twins?";
const PARENT_CHILD = "sons?|daughters?|child|children|kids?|boys?|girls?|parents?|born|birth|babies|baby|raised|orphan\\w*";
const SAID: Array<[RegExp, string]> = [
  [/grand/, "grand\\w*|gran|gran'?s|granny|nan|nana|granddad|gramps"],
  [/sister/, `\\w*sisters?|sis|${SIBLING}`],
  [/brother/, `\\w*brothers?|bro|${SIBLING}`],
  [/mother|mum|mom/, `\\w*mothers?|mum|mom|mam|mama|mummy|mommy|ma|${PARENT_CHILD}`],
  [/father|dad/, `\\w*fathers?|dad|daddy|da|papa|pa|pop|${PARENT_CHILD}`],
  [/son|daughter/, `\\w*(?:mother|father)s?|mum|mom|mam|mama|ma|dad|da|papa|pa|${PARENT_CHILD}`],
  [/aunt|uncle|niece|nephew/, "aunts?|aunties?|uncles?|nieces?|nephews?"],
  [/cousin/, "cousins?"],
];

const relationOf = (predicate: string) => RELATION.exec(normPredicate(predicate))?.[1];
/** Enough everyday English to look for English words in it; a story in another language is left alone */
const isEnglish = (text: string) => new Set(text.toLowerCase().match(/\b(?:the|and|you|is|my|was|that|with|have|for)\b/g)).size >= 3;

/**
 * False for a family fact whose relation nobody mentioned in the lines it came from, or that names no one
 * ("has_father father"). `context` only settles the language: a text of five words is too short to tell by,
 * and once let an aunt in as a sister.
 */
export function familyWasSaid(predicate: string, object: string, lines: string, context = lines): boolean {
  const relation = relationOf(predicate);
  if (!relation) return true;
  if (normPredicate(object.trim().replace(/^(?:an?|the|my|his|her|their)[ _]/i, "")) === relation) return false;
  if (!isEnglish(context)) return true;
  const said = SAID.find(([re]) => re.test(relation))?.[1];
  return !said || new RegExp(`(?<!\\w)(?:${said})(?!\\w)`, "i").test(lines.replace(/['’]s\b/g, ""));
}

const LIVING = /\b(?:liv(?:e|es|ed|ing)|home|house|flat|apartment|cottage|cabin|lodg\w*|rent(?:s|ed|ing)?|resid\w*|stay(?:s|ed|ing)? (?:at|with)|mov(?:e|ed|ing) (?:to|in|into|here|back)|settled|born|grew up|raised|neighbou?rs?|address|(?:i am|i'm|he's|she's|you're|come|comes|came) from)\b/i;
/**
 * Being somewhere is not living there: small models write "Ada lives_at bench", then "lives_at Marlow"
 * for a train ride. Unless the lines speak of living, the place is only where somebody is now.
 */
export const placeAsSaid = (predicate: string, lines: string, context = lines): string =>
  normPredicate(predicate) === "lives_at" && isEnglish(context) && !LIVING.test(lines) ? "located_at" : predicate;

const OWN: Record<string, string> = {
  sister: "sister|sis", brother: "brother|bro", mother: "mother|mum|mom|mam|mama", mum: "mother|mum|mom", mom: "mother|mum|mom",
  father: "father|dad|papa|pa", dad: "father|dad", son: "son|boy", daughter: "daughter|girl", aunt: "aunt|auntie", uncle: "uncle",
};

/**
 * Whose relative it is, when exactly one person in the lines said "my sister". Small models
 * give it to whoever they are writing about: Corin's lost sister became Maren's. Null when
 * the lines do not settle it.
 */
export function kinBelongsTo(predicate: string, lines: Array<{ by: string; text: string }>): string | null {
  const relation = relationOf(predicate);
  const words = relation && normPredicate(predicate).replace(/^has_/, "") === relation ? OWN[relation] : undefined;
  if (!words) return null;
  const mine = new RegExp(`\\bmy (?:[a-z]+ ){0,2}(?:${words})\\b`, "i");
  const by = new Set(lines.filter((l) => mine.test(l.text)).map((l) => l.by));
  return by.size === 1 ? [...by][0] : null;
}
