// ─── Fact predicate utilities ─────────────────────────────────────────────────
// Shared by the extraction route and the manual facts route so dedup and
// supersession behave identically regardless of how a fact reaches the store.

/**
 * Synonyms / legacy spellings → canonical predicate.
 * Keyed by snake_case (normPredicate lowercases and snake_cases before lookup).
 * "is_located_at" appears in pre-vocabulary data written before commit 483048b.
 */
const PREDICATE_ALIASES: Record<string, string> = {
  is_located_at: "located_at",
  located_in:    "located_at",
  based_at:      "located_at",
  resides_at:    "lives_at",
  lives_in:      "lives_at",
};

/**
 * Groups of predicates that answer the same question, and so must supersede
 * one another rather than piling up.
 *
 * A model asked "where are you?" will drift between lives_at / located_at /
 * current_location across turns. Comparing raw predicates lets each spelling
 * keep its own live fact, so a character ends up simultaneously living in two
 * places — the exact contradiction supersession exists to prevent. Comparing
 * families instead makes drift harmless.
 *
 * `works_at` deliberately stays out of the location family: where someone
 * lives and where they work are genuinely independent facts.
 */
const PREDICATE_FAMILIES: Record<string, string> = {
  lives_at:         "location",
  located_at:       "location",
  current_location: "location",
  works_at:         "workplace",
  status:           "status",
  is:               "identity",
  // The same thing in other words. Not single-valued: many fears, many belongings
  ...Object.fromEntries(["fears", "has_fear", "has_fear_of", "is_afraid_of", "afraid_of", "is_scared_of", "is_frightened_of", "is_terrified_of"].map((p) => [p, "fear"])),
  ...Object.fromEntries(["has", "has_object", "owns", "has_item", "possesses"].map((p) => [p, "belonging"])),
  ...Object.fromEntries(["promised", "promises", "has_promised"].map((p) => [p, "promise"])),
};

/**
 * Families where a subject can have only ONE current value. Not `is`: a small model
 * writes it for a trade, an age and a mood alike, and "is tired" replaced "is a doctor".
 */
const SINGLE_VALUED_FAMILIES = new Set(["location", "workplace", "status"]);

/**
 * Canonical form of a predicate — what gets stored.
 * Lowercases, snake_cases, and resolves aliases, so "is_located_at",
 * "Located In" and "located_at" all become "located_at".
 */
export function normPredicate(p: string): string {
  const snake = p.toLowerCase().trim().replace(/\s+/g, "_");
  return PREDICATE_ALIASES[snake] ?? snake;
}

/**
 * The comparison key for dedup and supersession. Predicates in a shared family
 * collapse to that family; everything else is its own key.
 */
export function predicateFamily(p: string): string {
  const canonical = normPredicate(p);
  return PREDICATE_FAMILIES[canonical] ?? canonical;
}

/** An object as compared: "a_velvet_box", "A velvet box" and "velvet box" are one thing. */
export function objectKey(object: string): string {
  const flat = object.toLowerCase().replace(/[_\s]+/g, " ").trim();
  return flat.replace(/^(?:an?|the) (?=.)/, "");
}

/** Whether a new fact with this predicate should supersede prior live ones. */
export function isSingleValued(p: string): boolean {
  return SINGLE_VALUED_FAMILIES.has(predicateFamily(p));
}

/**
 * Words marking a predicate as character-defining rather than incidental.
 *
 * These are the facts a player expects a character to hold onto for the whole
 * story — who their family is, what they fear, what they promised. Ranking on
 * recency alone ages them out within a few exchanges, so retrieval reserves
 * space for them. Free-form predicates ("has_sister", "is_afraid_of",
 * "promised_to") are read word by word. They used to be searched for pieces, and
 * "kin" made family of "is_loo[kin]g_at", "rank" a title of "d[rank]", so small
 * talk took the places kept for sisters and fears.
 */
const hints = (words: string) => new RegExp(`(?:^|_)(?:${words})(?=_|$)`);

const KINSHIP = "(?:step|grand|half_?|god|foster_?)?(?:sister|brother|sibling|mother|father|parent|child|children|son|daughter)s?(?:_in_law)?"
  + "|mum|mom|dad|twin|aunt|uncle|cousin|niece|nephew|wife|husband|spouse|married|engaged_to|widow(?:ed|er)?|family|kin";
const FEAR = "fear(?:s|ed|ful)?|afraid|terrified|scared|\\w*phobi[ac]|dreads?";
const OBLIGATION = "promis(?:e|es|ed)|owe[sd]?|swore|sworn|vow(?:s|ed)?|oath|commit(?:s|ted|ment)|debts?|deadline"
  // Scheduled things the other person is expected to remember — soak #3
  // stored "the Friday symposium" as has_event at importance 0.5, which
  // neither the importance floor nor the kinship/fear hints caught.
  + "|events?|appointments?";
// The body: an allergy forgotten is worse than a promise forgotten. Not "sick" (is_sick_of).
const HEALTH = "allerg(?:y|ies|ic)|injur(?:y|ies|ed)|wound(?:s|ed)?|blind(?:ness)?|deaf(?:ness)?|dementia|ill(?:ness)?|disease|diabet(?:es|ic)|asthma(?:tic)?"
  + "|epilep(?:sy|tic)|pregnan(?:t|cy)|diagnos(?:is|ed)(?:_with)?|disab(?:ility|led)|addict(?:ed|ion)?";
const SELF_DEFINITION = "(?:nick|sur)?names?|is_named|alias|title|rank|occupation|job|profession|role";
// Standing relations and drives: durable, but they restate relationship
// progress constantly and must NOT be pinned — they're what crowds the window.
const RELATION = "love[sd]?|hate[sd]?|(?:dis)?trust(?:s|ed)?|loyal(?:ty)?|betray(?:s|ed|al)?|protect(?:s|ed|ive)?|hope[sd]?|want(?:s|ed)?";

const IDENTITY_CORE = { health: hints(HEALTH), kin: hints(KINSHIP), fear: hints(FEAR), vow: hints(OBLIGATION), self: hints(SELF_DEFINITION) };
const DURABLE = hints([KINSHIP, FEAR, OBLIGATION, SELF_DEFINITION, RELATION].join("|"));

/**
 * Whether a fact should be treated as part of the character sheet, and so given
 * reserved space in the prompt regardless of how old it is.
 * Single-valued predicates (identity, location, workplace, status) always count.
 */
export function isDurableFact(predicate: string): boolean {
  if (isSingleValued(predicate) || predicateFamily(predicate) === "identity") return true;
  return DURABLE.test(normPredicate(predicate));
}

/**
 * The subset of durable facts that define WHO someone is — health, family, fears,
 * obligations, self-definition. These bypass relevance ranking entirely and
 * are always injected: the Tilly soak showed that when "sister Lila" fell out
 * of a crowded window, the model confabulated "you're an only child" rather
 * than admitting ignorance. Standing relations (loves/trusts/…) and locations
 * deliberately excluded — they churn, and pinning them would recreate the
 * crowding this exists to fix.
 */
export function isIdentityCoreFact(predicate: string): boolean {
  return identityKind(predicate) !== undefined;
}

/** Which kind: two facts of one kind about the same thing say the same ("fears crypt", "has_fear the crypt door"). */
export function identityKind(predicate: string): string | undefined {
  const p = normPredicate(predicate);
  // Says less than the relation does, so it never stands in for "has_father"
  if (/family|(?:^|_)kin(?:_|$)/.test(p)) return "family";
  return Object.entries(IDENTITY_CORE).find(([, re]) => re.test(p))?.[0];
}

