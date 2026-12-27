// ─── Prompt retrieval ─────────────────────────────────────────────────────────
// What goes into the system prompt, and in what order. Server-side only: it
// reads through FableStore.
//
// This is policy, not persistence — relevance scoring, pinning, per-group
// quotas and the final string rendering — and it lived inside the SQL class
// until it was moved here. FableStore now answers row-level questions
// (queryAllLiveFacts, listMemoryCards, factEmbedding, cardEmbedding,
// getEntities) and this module decides what to do with the answers.

import type { FableStore } from "@/lib/db/store";
import type { DbFact, DbMemoryCard } from "@/lib/db/models";
import { knows } from "@/lib/db/audience";
import { identityKind, isDurableFact } from "@/lib/db/predicates";
import { embeddingRelevance } from "@/lib/llm/embeddings";
import { contentWords, coverage, topicWords } from "@/lib/text/overlap";

/**
 * `context` is recent conversation text. Without it relevance is 0 everywhere
 * and ordering falls back to the structural ranking. `queryEmbedding` is that
 * same text embedded, when embeddings are available.
 */
export interface RetrievalOptions {
  limit?:          number;
  context?:        string;
  queryEmbedding?: Float32Array | null;
  /** Places kept for what the conversation is about right now. Default: a quarter of `limit` */
  recall?:         number;
}

/** Two facts about one person whose objects share most of their words: one thing in other words. */
function sameTopic(a: DbFact, b: DbFact): boolean {
  if (a.subjectId !== b.subjectId) return false;
  const [p, q] = [a, b].map((f) => (f.objectId ?? f.objectLiteral ?? "").replace(/_/g, " "));
  // "20 pounds" is not "50 pounds"
  if (String(p.match(/\d+/g)) !== String(q.match(/\d+/g))) return false;
  const [x, y] = [topicWords(p), topicWords(q)];
  const [small, large] = x.size < y.size ? [x, y] : [y, x];
  return small.size > 0 && coverage(small, large) >= 0.6;
}

/** The same, and both a fear, or both family, and so on. */
const saysTheSame = (a: DbFact, b: DbFact) => identityKind(a.predicate) === identityKind(b.predicate) && sameTopic(a, b);

/**
 * Models write a promise twice, on the promise list and as a fact. The list has its own
 * place in the prompt and knows who promised and whether it is done; the copy does not.
 * "has_promise Joss" says nothing at all.
 */
function isPromiseCopy(store: FableStore, chatId: string, f: DbFact, promises: Set<string>[]): boolean {
  if (!/(?:^|_)(?:promis|commit|vow|swore|sworn|oath)/.test(f.predicate)) return false;
  if (f.objectId && store.getEntity(chatId, f.objectId)?.type === "character") return true;
  const said = topicWords(`${f.predicate.replace(/_/g, " ")} ${(f.objectId ?? f.objectLiteral ?? "").replace(/_/g, " ")}`
    .replace(/\b(?:has|promis\w*|commit\w*|vow\w*|swore|sworn|oath)\b/gi, " "));
  return promises.some((p) => coverage(said, p) >= 0.6);
}

/**
 * Retrieve the currently-valid facts to inject into the system prompt.
 *
 * Two failure modes shaped this, both caught by tests/memory-eval:
 *
 * 1. It used to consider ONLY facts whose subject or object was the character.
 *    Everything the player says about themselves is stored under the `player`
 *    entity, so none of it was ever retrievable — the character could not
 *    remember your sister, your fear, or what you promised. For roleplay that
 *    is the wrong half of the graph. Facts about the player are now a
 *    first-class group with their own guaranteed share of the window.
 *
 * 2. Ranking by confidence-then-recency alone does not survive a long story.
 *    Every exchange adds facts, so anything learned early is pushed out within
 *    a handful of turns. Durable facts (identity, kinship, fears, promises,
 *    location) are therefore ranked ahead of incidental ones inside each group.
 *
 * 3. Importance still came strictly before relevance, so with more facts than
 *    places, a small thing you had just brought up lost to any unrelated fact
 *    scored higher. A few places now go to the best matches, whatever their score.
 *
 * 4. Nothing kept an allergy: "has_allergy cashews" lost to a cardigan. Health is now
 *    kept like family and comes first. And one topic could hold several places
 *    ("offers", "is fond of" and "has owned" cardamom buns); each now gets one, and
 *    the rest only fill places nobody else wants.
 *
 * Facts about neither participant — world knowledge picked up along the way —
 * compete for the remaining slots on relevance to the current conversation.
 *
 * `context` is recent conversation text; without it relevance is 0 everywhere
 * and ordering falls back to durable-then-confidence-then-recency.
 */
export function retrieveFactsForPrompt(
  store: FableStore,
  chatId: string,
  characterId: string,
  { limit = 20, context = "", queryEmbedding = null, recall = Math.floor(limit / 4) }: RetrievalOptions = {}
): string[] {
  // The player's entity id is fixed app-wide; facts are stored against it
  // literally, so there is nothing for a caller to vary here.
  const playerId = "player";
  // Witness filter: known_to = [] means public (every 1:1 fact); a
  // non-empty list restricts the fact to characters who were present when
  // it was established. A group member who was out of the scene must not
  // "remember" what happened without them.
  const promises = store.listAllCommitments(chatId, "active").filter((c) => knows(c.knownTo, characterId)).map((c) => topicWords(c.description));
  const all = store.queryAllLiveFacts(chatId).filter(
    (f) => knows(f.knownTo, characterId) && (f.pinned || !isPromiseCopy(store, chatId, f, promises))
  );

  // Relevance: cosine similarity against the current exchange when both
  // sides have embeddings (semantic — "the crossing" matches "afraid of deep
  // water"), keyword overlap otherwise (lexical fallback).
  //
  // Scored once per fact, before any sorting. The comparator used to call
  // this, and it opened a SQLite query per call — a per-row read run
  // O(n log n) times.
  const contextWords = contentWords(context);
  const vectors = queryEmbedding ? store.getEmbeddings(chatId, "facts", all.map((f) => f.id)) : null;
  const vectorFor = (id: number) => vectors?.get(id);
  const relevance = new Map<number, number>(all.map((f) => [
    f.id,
    queryEmbedding && vectorFor(f.id) // a fact without a vector yet is matched by words
      ? embeddingRelevance(queryEmbedding, vectorFor(f.id))
      : contextWords.size === 0
        ? 0
        : coverage(contentWords(`${f.predicate} ${f.objectId ?? ""} ${f.objectLiteral ?? ""}`), contextWords),
  ]));
  const relevanceOf = (f: DbFact) => relevance.get(f.id) ?? 0;

  // Importance first (with the durable-predicate heuristic as a floor, so a
  // model that under-scores kinship/fear/promise facts can't age them out),
  // then relevance to the current exchange, then confidence, then recency.
  const importanceOf = (f: DbFact): number =>
    // "has a scarf", "will need a bag": models score these as high as a job or a fear
    /^(?:has|has_object|will_\w+)$/.test(f.predicate) ? Math.min(f.importance, 0.4)
      : Math.max(f.importance, isDurableFact(f.predicate) ? 0.75 : 0);
  const rank = (a: DbFact, b: DbFact) =>
    (importanceOf(b) - importanceOf(a)) ||
    (relevanceOf(b) - relevanceOf(a)) ||
    (b.confidence - a.confidence) ||
    (b.tValidStart - a.tValidStart);

  const involves = (f: DbFact, id: string) => f.subjectId === id || f.objectId === id;

  // ── Pinned identity-core facts ────────────────────────────────────────
  // Health, family, fears, obligations, self-definition about either participant
  // bypass relevance ranking entirely. At 120 live facts vs a 20-slot
  // window, "sister Lila" fell out of the ranked pool late in the Tilly
  // soak and the model confabulated the opposite ("you're an only child")
  // rather than saying it didn't know. The cost of a miss here is
  // confident fiction, so these facts don't compete — they're always in.
  //
  // Facts the USER pinned come first and bypass ranking the same way, whoever
  // they are about — a pin is an explicit "never leave this out". They are
  // capped at half the window so a long pin list cannot starve the rest of the
  // prompt; past the cap the highest-ranked pins win.
  const userPinned = all.filter((f) => f.pinned).sort(rank).slice(0, Math.max(2, Math.floor(limit * 0.5)));
  const userPinnedIds = new Set(userPinned.map((f) => f.id));
  const PIN_CAP = Math.max(2, Math.floor(limit * 0.4));
  // Models write the same fear or promise down again each time it comes up. One
  // place each, or three notes about a crypt push out a daughter. Promises come
  // last: up to five open ones are in the prompt by themselves (Core Memory).
  const core: DbFact[] = [], repeats = new Set<number>();
  const order = (f: DbFact) => ({ health: 0, vow: 2 })[identityKind(f.predicate)!] ?? 1;
  for (const f of all
    .filter((f) => !userPinnedIds.has(f.id)
      && (involves(f, characterId) || involves(f, playerId)) && identityKind(f.predicate))
    .sort((a, b) => (order(a) - order(b)) || rank(a, b))) {
    if (core.some((held) => saysTheSame(held, f))) repeats.add(f.id);
    else if (core.length < PIN_CAP) core.push(f);
  }
  const pinned = [...userPinned, ...core];
  const isPinned = new Set([...pinned.map((f) => f.id), ...repeats]);

  // ── What the conversation just touched ────────────────────────────────
  // By meaning when there are embeddings. Otherwise by shared words, where a
  // word few facts have ("lantern") says more than one many have ("house").
  const said = topicWords(context);
  const wordsOf = new Map(queryEmbedding || !said.size ? [] : all.map((f) => [f.id, topicWords([
    ...[f.subjectId, f.objectId ?? ""].filter((id) => id !== characterId && id !== playerId),
    f.predicate, f.objectLiteral ?? "",
  ].join(" ").replace(/_/g, " "))]));
  const holders = new Map<string, number>();
  for (const words of wordsOf.values()) for (const w of words) holders.set(w, (holders.get(w) ?? 0) + 1);
  const touched = (f: DbFact) => queryEmbedding ? relevanceOf(f)
    : [...(wordsOf.get(f.id) ?? [])].reduce((sum, w) => sum + (said.has(w) ? Math.log(1 + all.length / holders.get(w)!) : 0), 0);
  const recalled = all
    .filter((f) => !isPinned.has(f.id))
    .map((f) => ({ f, score: touched(f) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => (b.score - a.score) || rank(a.f, b.f))
    .slice(0, Math.min(recall, limit - pinned.length))
    .map((x) => x.f);
  for (const f of recalled) isPinned.add(f.id);

  const aboutCharacter = all.filter((f) => !isPinned.has(f.id) && involves(f, characterId)).sort(rank);
  const aboutPlayer    = all.filter((f) => !isPinned.has(f.id) && !involves(f, characterId) && involves(f, playerId)).sort(rank);
  const world          = all.filter((f) => !isPinned.has(f.id) && !involves(f, characterId) && !involves(f, playerId)).sort(rank);

  // Each participant gets a guaranteed share of the remaining room so
  // neither can be crowded out. Take quotas first, then backfill any unused
  // room in group order, so a sparse group never wastes slots.
  const room = Math.max(0, limit - pinned.length - recalled.length);
  const quota = Math.max(1, Math.floor(room * 0.4));
  const groups = [aboutCharacter, aboutPlayer, world];
  const topFacts: DbFact[] = [...pinned, ...recalled];
  const again: DbFact[] = [];
  const take = (group: DbFact[], places: number) => {
    for (const f of group) {
      if (places <= 0) return;
      if (topFacts.includes(f) || again.includes(f)) continue;
      if (topFacts.some((held) => sameTopic(held, f))) again.push(f);
      else { topFacts.push(f); places--; }
    }
  };
  take(aboutCharacter, quota);
  take(aboutPlayer, quota);
  for (const group of groups) take(group, limit - topFacts.length);
  topFacts.push(...again);
  topFacts.length = Math.min(topFacts.length, limit);

  // Batch-fetch all referenced entities in one query (avoids N+1 per fact)
  const entityIds = new Set<string>();
  for (const f of topFacts) {
    entityIds.add(f.subjectId);
    if (f.objectId) entityIds.add(f.objectId);
  }
  const entityMap = store.getEntities(chatId, Array.from(entityIds));

  return topFacts.map((f) => {
    const subj = entityMap.get(f.subjectId)?.name ?? f.subjectId;
    const obj  = store.formatFactObject(chatId, f, (id) => entityMap.get(id) ?? null);
    return `${subj} ${f.predicate} ${obj}${store.tellerNote(chatId, characterId, f)}${store.othersNote(chatId, characterId, f.knownTo)}`;
  });
}

/**
 * Episodic memories to inject into the prompt: scene cards and reflections,
 * ranked by importance with a recency tiebreak, optionally boosted by
 * relevance to the current conversation. Only the character's own: filtered
 * before the limit, so scenes they missed cannot crowd out ones they were in.
 */
export function retrieveEpisodesForPrompt(
  store: FableStore,
  chatId: string,
  characterId: string,
  { limit = 3, context = "", queryEmbedding = null }: RetrievalOptions = {}
): DbMemoryCard[] {
  // Bond cards (shared language) have their own retrieval path
  const cards = store.listMemoryCards(chatId).filter((c) => !c.tags.includes("bond") && knows(c.knownTo, characterId));
  if (cards.length === 0) return [];
  const contextWords = contentWords(context);
  const vectors = queryEmbedding ? store.getEmbeddings(chatId, "memory_cards", cards.map((c) => c.id)) : null;
  const vectorFor = (id: number) => vectors?.get(id);
  // Scored once, then sorted — same reason as the facts path above.
  const scored = cards.map((card) => ({
    card,
    score: card.importance + (
      queryEmbedding && vectorFor(card.id)
        ? embeddingRelevance(queryEmbedding, vectorFor(card.id))
        : contextWords.size === 0
          ? 0
          : coverage(contentWords(`${card.title} ${card.content}`), contextWords)
    ),
  }));
  return scored
    .sort((a, b) => (b.score - a.score) || (b.card.createdAt - a.card.createdAt))
    .slice(0, limit)
    .map((s) => s.card);
}
