// ─── Drawer 2 extraction ──────────────────────────────────────────────────────
// Read a stretch of conversation and write what it revealed into the knowledge
// graph: entities, facts, relationship deltas, commitments, shared language,
// the story clock. Server-side only — it writes through FableStore.
//
// Sits next to memoryRewriter.ts, its Drawer 1 twin: both take the same
// request envelope, call a local model, and return a result the route turns
// into a response. The whole pipeline used to live inside the route handler,
// which left extraction with two homes depending on which drawer you meant.

import { covers, overlaps, without } from "@/lib/db/audience";
import { normPredicate, predicateFamily } from "@/lib/db/predicates";
import { getStore } from "@/lib/db";
import type { FableStore } from "@/lib/db/store";
import { callLLM, parseLLMJson } from "@/lib/llm/callers";
import { embedTexts, vecToBuffer } from "@/lib/llm/embeddings";
import { familyWasSaid, kinBelongsTo, placeAsSaid } from "@/lib/db/kinship";
import { factText } from "@/lib/server/embedMissing";
import { saidOfAnother } from "@/lib/server/aboutWhom";
import { promisorOf, type PromiseLine, saidOutright, sameOath, toName } from "@/lib/server/promisor";
import { syncToCore } from "@/lib/server/coreMemory";
import { isEntityType, isWritableStatName } from "@/lib/db/models";
import type { StatName } from "@/lib/db/models";
import type { MemoryTaskRequest } from "@/lib/types";
import { buildExtractionPrompt } from "@/lib/server/extractionPrompt";
import { promptTemplate } from "@/lib/server/prompts";
import { renderTemplate } from "@/lib/prompts/render";
import type { ProviderType } from "@/lib/llm/callers";
import { contentWords, coverage, jaccard, normalizeText, topicWords } from "@/lib/text/overlap";

// ─── Extraction result shape ──────────────────────────────────────────────────

// Every member is optional because the model decides what to emit and
// parseLLMJson casts whatever came back. The reads all guard with ?? [];
// declaring these required made that guarding look like dead defence.
interface RawExtraction {
  entities?:    Array<{ id: string; type: string; name: string; description?: string }>;
  facts?:       Array<{ subject: string; predicate: string; object: string; confidence?: number; importance?: number }>;
  stat_changes?:Array<{ observer: string; target: string; stat: StatName; delta: number }>;
  commitments?: Array<{ promisor: string; promisee?: string; description: string }>;
  resolved_commitments?: Array<{ match: string; status: string; quote?: string }>;
  shared_language?: Array<{ kind: string; text: string }>;
  story_time?: string | null;
}

/**
 * The made-up names in the extraction prompt. A small model copies them into the story
 * ("June lives at lower city safehouse", everyone in "kaspar_division"), but writes several
 * times more wrong facts without them, so they stay in the prompt and are refused here.
 * A name added to the prompt's examples belongs in this list; a test checks these are there.
 */
export const EXAMPLE_NAMES = ["safehouse", "kaelen", "kaspar", "sector 7"];

/**
 * The model's answer with every field the type it should be: text trimmed, a number
 * given as text ("age", 30) turned into it, anything else empty, and rows that are not
 * objects gone. One stray number used to throw, which lost the whole turn's memory.
 */
function cleaned(x: RawExtraction): RawExtraction {
  const word = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(v) : text(v));
  const rows = (list: unknown, fields: string[]) => (Array.isArray(list) ? list : [])
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r))
    .map((r) => ({ ...r, ...Object.fromEntries(fields.map((f) => [f, word(r[f])])) }));
  return {
    ...x,
    entities: rows(x.entities, ["id", "type", "name", "description"]),
    facts: rows(x.facts, ["subject", "predicate", "object"]),
    stat_changes: rows(x.stat_changes, ["observer", "target", "stat"]),
    commitments: rows(x.commitments, ["promisor", "promisee", "description"]),
    resolved_commitments: rows(x.resolved_commitments, ["match", "status", "quote"]),
    shared_language: rows(x.shared_language, ["kind", "text"]),
  } as RawExtraction;
}

/** Drops whatever holds an example's name, unless the story or someone in it has that name too. */
function dropExamples(x: RawExtraction, shown: string): void {
  const holds = (s: string, name: string) => ` ${normalizeText(s.replace(/_/g, " "))} `.includes(` ${name} `);
  const names = EXAMPLE_NAMES.filter((n) => !holds(shown, n));
  const real = (...parts: unknown[]) => !names.some((n) => holds(parts.map(text).join(" "), n));
  const only = <T,>(list: T[] | undefined, keep: (item: T) => boolean) => Array.isArray(list) ? list.filter(keep) : list;
  x.entities = only(x.entities, (e) => real(e?.id, e?.name));
  x.facts = only(x.facts, (f) => real(f?.subject, f?.object));
  x.commitments = only(x.commitments, (c) => real(c?.promisor, c?.promisee, c?.description));
}

// ─── Entity identity resolution ───────────────────────────────────────────────
// Models drift off the roster no matter how the prompt is worded, emitting
// "theron" beside an existing "char-theron". Both describe the same person, but
// facts land on the invented id and retrieveFactsForPrompt(characterId) then
// reads an empty graph. Resolve incoming ids onto existing entities by name
// before anything is written, so drift can't fragment the graph.

const normKey = (s: string) => normalizeText(s).replace(/ /g, "");

/** A field the model was asked to fill with text: the text, or "" when it sent anything else (model output is untrusted) */
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

// Clamp model-supplied numbers: an out-of-range confidence would trip the
// schema CHECK mid-pipeline and leave a half-written turn.
const clamp01 = (v: unknown, dflt: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : dflt;

class EntityResolver {
  /** normalized name -> canonical entity id */
  private byName = new Map<string, string>();
  /** id the model used -> canonical entity id */
  private alias = new Map<string, string>();

  constructor(
    existing: Array<{ id: string; name: string }>,
    anchors: Array<{ id: string; name?: string }>
  ) {
    for (const e of existing) {
      const key = normKey(e.name);
      if (key && !this.byName.has(key)) this.byName.set(key, e.id);
    }
    // Anchors win: the character and player ids are authoritative even if some
    // other entity happens to share their display name.
    for (const a of anchors) {
      if (!a.name) continue;
      const key = normKey(a.name);
      for (const k of [key, normKey(a.id)]) if (k) this.byName.set(k, a.id);
    }
  }

  /**
   * Fold a model-minted id onto an existing entity of the same name, or
   * register it as new. Returns the canonical id when it was folded — a
   * non-null result means the caller must NOT create an entity.
   */
  aliasIfKnown(id: string, name: string): string | null {
    const key = normKey(name);
    if (!key) return null; // a name of nothing but signs is nobody else's name
    const canonical = this.byName.get(key);
    if (canonical && canonical !== id) {
      this.alias.set(id, canonical);
      return canonical;
    }
    // New entity: register its name so later references resolve to it
    if (!canonical) this.byName.set(key, id);
    return null;
  }

  /**
   * Map an id the model emitted onto the canonical one. Falls back to matching
   * the id itself as a name, which catches bare references like subject
   * "theron" that never appeared in the entities array.
   */
  resolve(id: string): string {
    return this.alias.get(id) ?? this.byName.get(normKey(id)) ?? id;
  }

  get remapped(): Array<[string, string]> {
    return [...this.alias.entries()];
  }
}

// ─── Write stages ─────────────────────────────────────────────────────────────
// One function per thing the extractor writes. They ran inline in the route
// handler, which made POST a 366-line body where the boundary between "parse
// the model's output" and "write to the graph" was a comment.

/** The extractor writes entities before facts so facts can reference them. */
function writeEntities(
  store: FableStore, chatId: string, extracted: RawExtraction, resolver: EntityResolver, witnessIds: string[]
): string[] {
  // ── Write extracted entities ──────────────────────────────────────────
  // An entity whose name matches one already in the graph is not created;
  // its id is aliased instead, so the graph never gains a twin.

  const writtenEntities: string[] = [];
  for (const e of extracted.entities ?? []) {
    if (!e.id || !e.name) continue;
    const known = resolver.aliasIfKnown(e.id, e.name);
    if (known) { // folded onto an existing entity, which these people have now heard of
      store.ensureEntity(chatId, known, "character", e.name, "", witnessIds);
      continue;
    }
    // The model invents types; anything unrecognised becomes a character
    // rather than tripping the schema CHECK mid-pipeline.
    const type = isEntityType(e.type) ? e.type : "character";
    store.ensureEntity(chatId, e.id, type, e.name, e.description ?? "", witnessIds);
    writtenEntities.push(e.id);
  }
  return writtenEntities;
}

interface SpokenLine { by: string; words: Set<string> }
const lineWords = (s: string) => new Set(normalizeText(s.replace(/_/g, " ")).split(" ").filter((w) => w.length > 2 || /\d/.test(w)));

/**
 * Who said it: the speaker of the new line that holds most of the fact's words,
 * the object counting double. Worked out here rather than asked of the model, which
 * would be one more thing for it to make up. On a tie the first wins, so an echo
 * ("Marcus sold it?") is not the source. Undefined when no line has any of the object.
 */
function tellerOf(lines: SpokenLine[], subject: string, object: string): string | undefined {
  const about = lineWords(subject), what = lineWords(object);
  let best: string | undefined, top = 0;
  for (const { by, words } of lines) {
    const held = coverage(what, words);
    const score = held && held * 2 + coverage(about, words);
    if (score > top) { top = score; best = by; }
  }
  return best;
}

const POSSESSION = /^(?:has|has_object|has_an?_\w+|carries|is_carrying|holds|wears|brings|is_given|has_basket|has_hat|owns)$/;

/**
 * Most of what a small model reports was not said now: it reads the older lines,
 * sent as context, over again. That does catch things it missed the first time, so
 * it may add. It may not move somebody ("June lives at" six places in one story) or
 * list a passing object once more. Measured in docs/cognition-plan.md.
 *
 * A home or workplace said nowhere in the lines the model was shown is made up.
 */
function isIdleReread(store: FableStore, chatId: string, f: { subject: string; predicate: string; importance?: unknown },
  object: string, said: Set<string>, shown: Set<string>, witnessIds: string[]): boolean {
  const words = topicWords(object.replace(/_/g, " "));
  const family = predicateFamily(f.predicate), place = family === "location" || family === "workplace";
  if (place && words.size && coverage(words, shown) < 0.5) return true;
  if (!words.size || coverage(words, said) > 0) return false;
  if (place) {
    return store.queryFacts(chatId, f.subject).some((r) => predicateFamily(r.predicate) === family && overlaps(r.knownTo, witnessIds));
  }
  return POSSESSION.test(normPredicate(f.predicate)) && clamp01(f.importance, 0.5) <= 0.6;
}

function writeFacts(
  store: FableStore, chatId: string, extracted: RawExtraction,
  resolver: EntityResolver, witnessIds: string[], lines: SpokenLine[], saidBy: PromiseLine[], newLines: string, allLines: string
): number[] {
  // ── Write extracted facts ─────────────────────────────────────────────
  // Dedup and supersession are store.assertFact's job — the invariant
  // belongs with the table, not with each caller. What is left here is what
  // only extraction knows: routing ids onto canonical entities, deciding
  // literal vs entity object, clamping the model's numbers, and the witness
  // stamp.

  const writtenFacts: number[] = [];
  const saidNow = topicWords(newLines), shown = topicWords(allLines);
  for (const raw of extracted.facts ?? []) {
    if (!raw.subject || !raw.predicate || !raw.object) continue;
    if (/^(null|none|undefined|unknown|n\/a)$/i.test(String(raw.object).trim())) continue; // no answer, not a fact
    if (!familyWasSaid(String(raw.predicate), String(raw.object), newLines, allLines)) continue; // a relative nobody mentioned

    // Route the fact onto canonical entities before anything is written
    const f = {
      ...raw,
      predicate: placeAsSaid(String(raw.predicate), newLines, allLines),
      subject: resolver.resolve(raw.subject),
      object:  resolver.resolve(raw.object),
    };

    // Between people in the scene, a relative is whoever's said "my sister"
    const owner = kinBelongsTo(f.predicate, saidBy);
    if (owner && owner !== f.subject && saidBy.some((l) => l.by === f.subject)) f.subject = owner;
    if (f.subject === f.object) continue;

    const objectEntity = store.getEntity(chatId, f.object);
    // Nobody's name is another person in the story ("Maren has_name Corin")
    if (objectEntity?.type === "character" && normPredicate(f.predicate) === "has_name") continue;
    if (saidOfAnother(f.subject, store.getEntity(chatId, f.subject)?.name ?? "", String(f.predicate), objectEntity?.name ?? String(f.object), saidBy)) continue;
    if (isIdleReread(store, chatId, f, objectEntity?.name ?? String(f.object), saidNow, shown, witnessIds)) continue;

    store.ensureEntity(chatId, f.subject, "character", f.subject, "", witnessIds);
    if (objectEntity) store.ensureEntity(chatId, f.object, objectEntity.type, objectEntity.name, "", witnessIds);

    const { factId, duplicate } = store.assertFact(chatId, {
      subjectId:     f.subject,
      predicate:     f.predicate,
      objectId:      objectEntity ? f.object : null,
      objectLiteral: objectEntity ? null : f.object,
      confidence:    clamp01(f.confidence, 0.85),
      importance:    clamp01(f.importance, 0.5),
      // Witness stamp: group facts belong to whoever was in the scene
      knownTo:       witnessIds,
      source:        tellerOf(lines, store.getEntity(chatId, f.subject)?.name ?? f.subject, objectEntity?.name ?? f.object),
    });
    if (!duplicate) writtenFacts.push(factId);
  }
  return writtenFacts;
}

type StatChange = NonNullable<RawExtraction["stat_changes"]>[number];

/** Trust and affection toward you as the lone question judged it; the extraction may only make the same move bigger. */
function feltToward(changes: StatChange[], was: "kind" | "wrong" | "ordinary", isPair: (c: StatChange) => boolean, pair: { observer: string; target: string }): StatChange[] {
  const judged = (["trust", "affection"] as const);
  const ours = (c: StatChange) => isPair(c) && (judged as readonly string[]).includes(c.stat);
  const rest = changes.filter((c) => !ours(c));
  if (was === "ordinary") return rest;
  const sign = was === "kind" ? 1 : -1;
  return [...rest, ...judged.map((stat) => ({ ...pair, stat,
    delta: sign * Math.max(6, ...changes.filter((c) => ours(c) && c.stat === stat).map((c) => sign * Number(c.delta) || 0)) }))];
}

function writeStatChanges(
  store: FableStore, chatId: string, extracted: RawExtraction, resolver: EntityResolver, witnessIds: string[]
): string[] {
  // ── Write stat changes ────────────────────────────────────────────────

  // Relationship stats only — mood lives in Drawer 1 (VAD), and letting the
  // model write a "mood" stat row produced a stray -11 in the Tilly soak.
  const writtenStats: string[] = [];
  const missedIt = witnessIds.length ? store.memberIds(chatId).filter((id) => !witnessIds.includes(id)) : [];

  for (const rawSc of extracted.stat_changes ?? []) {
    if (!rawSc.observer || !rawSc.target || !isWritableStatName(rawSc.stat)) continue;
    if (typeof rawSc.delta !== "number" || !Number.isFinite(rawSc.delta)) continue;
    // The prompt asks for ±3-20; a model emitting 10000 must not rail a
    // stat past every carefully tuned dynamic in one write.
    rawSc.delta = Math.max(-30, Math.min(30, rawSc.delta));

    const sc = {
      ...rawSc,
      observer: resolver.resolve(rawSc.observer),
      target:   resolver.resolve(rawSc.target),
    };

    // Nobody's feelings change over a scene they were not in
    if (missedIt.includes(sc.observer)) continue;

    store.ensureEntity(chatId, sc.observer, "character", sc.observer, "", witnessIds);
    store.ensureEntity(chatId, sc.target,   "character", sc.target, "", witnessIds);
    store.deltaStat(chatId, sc.observer, sc.target, sc.stat, sc.delta);
    writtenStats.push(`${sc.observer}->${sc.target}:${sc.stat}(${sc.delta > 0 ? "+" : ""}${sc.delta})`);
  }
  return writtenStats;
}

/** Returns the ids of older facts folded into a new one as restatements. */
function applyEmbeddings(
  store: FableStore, chatId: string, writtenFacts: number[], vectors: Map<string, Float32Array>
): number[] {
  // ── Embed the new facts for semantic retrieval ────────────────────────
  // Best-effort: null when local embeddings are unavailable, and retrieval
  // falls back to lexical ranking for un-embedded facts.
  const foldedFacts: number[] = [];
  if (writtenFacts.length > 0) {
    const byId = new Map(store.queryAllLiveFacts(chatId).map((f) => [f.id, f]));
    const factTexts = writtenFacts.map((id) => {
      const f = byId.get(id);
      return f ? factText(f) : "";
    });
    if (vectors.size) {
      const newIds = new Set(writtenFacts);
      writtenFacts.forEach((id, i) => {
        const vec = vectors.get(factTexts[i]);
        if (!vec) return;
        store.setFactEmbedding(chatId, id, vecToBuffer(vec));
        // Semantic dedupe: a restatement of an existing fact ("trusts Kael
        // deeply" next to "has deep trust in Kael") passes the exact-key
        // check above but adds no information — it only steals a prompt
        // slot. The NEW fact survives and the old one is superseded by it:
        // if the "restatement" was actually a reversal that cleared the
        // similarity bar, newest-wins is the correct outcome, and the
        // timeline reads forward either way.
        const f = byId.get(id);
        if (f) {
          const dup = store.findSimilarLiveFact(chatId, f.subjectId, f.predicate, vec, newIds, f.knownTo);
          if (dup !== null) {
            store.replaceFactFor(chatId, dup, id);
            store.carryOver(chatId, id, dup);
            foldedFacts.push(dup.id);
          }
        }
      });
    }
  }
  return foldedFacts;
}

/**
 * Two promises are the same promise when their distinctive words mostly
 * overlap. Exact-string matching let paraphrases pile up — soak #3 accumulated
 * ~200 active rows holding five variants of the same shirt promise.
 */
function isRestatement(incoming: string, existing: string): boolean {
  return jaccard(contentWords(incoming), contentWords(existing)) >= 0.5;
}

function writeCommitments(
  store: FableStore, chatId: string, extracted: RawExtraction, resolver: EntityResolver, witnessIds: string[],
  lines: PromiseLine[], names: string[]
): string[] {
  // ── Write commitments ─────────────────────────────────────────────────
  // Promises are what players most expect a character to hold onto; the
  // commitments table sat empty until the longitudinal soak proved a planted
  // deadline was never captured anywhere.

  const writtenCommitments: string[] = [];
  const openBefore = store.listAllCommitments(chatId, "active");
  const inScene = (id: string) => lines.some((l) => l.by === id);
  for (const rawC of extracted.commitments ?? []) {
    if (!text(rawC?.promisor) || !text(rawC?.description)) continue;
    let promisor = resolver.resolve(text(rawC.promisor));
    let promisee = text(rawC.promisee) ? resolver.resolve(text(rawC.promisee)) : undefined;
    // Between people in the scene, whoever said "I'll" made it
    const saidBy = inScene(promisor) ? promisorOf(lines, rawC.description, names) : null;
    if (saidBy && saidBy !== promisor) {
      if (promisee === saidBy) promisee = promisor;
      promisor = saidBy;
    }
    // A few turns on, models copy an open promise onto the other person in the scene
    if (!saidBy && inScene(promisor) && openBefore.some((c) => c.promisorId !== promisor && inScene(c.promisorId)
      && isRestatement(rawC.description, c.description))) continue;
    store.ensureEntity(chatId, promisor, "character", promisor, "", witnessIds);
    if (promisee) store.ensureEntity(chatId, promisee, "character", promisee, "", witnessIds);

    // Dedup among the promisor's active commitments. Heard by someone new, it
    // is written again for them alone, so each person holds it once.
    let newTo: string[] | null = witnessIds;
    for (const c of store.listAllCommitments(chatId, "active")) {
      if (!newTo) break;
      if (c.promisorId !== promisor || !isRestatement(rawC.description, c.description)) continue;
      newTo = covers(c.knownTo, newTo) ? null : newTo.length ? without(newTo, c.knownTo) : newTo;
    }
    if (!newTo) continue;

    store.insertCommitment(chatId, promisor, rawC.description.trim(), promisee, newTo);
    writtenCommitments.push(rawC.description.trim());
  }
  return writtenCommitments;
}

interface OpenPromise { promisorId: string; description: string }
interface Closing extends OpenPromise { status: "fulfilled" | "broken" }
/** Promises asked about after one reply: each is a short model call */
const MAX_PROMISE_CHECKS = 5;
const MAX_DONE_CHECKS = 12;

/**
 * Open promises that may have been kept or broken in the new lines: those the model
 * claims, with something to show for it, and those the lines share two words with.
 * Asked which were kept, small models name ones nobody has touched. They must quote
 * what shows it, from the new lines: the promise being made is not proof, and one
 * quote closes one promise. Read before anything is written, so a promise made in
 * these same lines cannot be closed by them.
 */
function promisesToCheck(
  store: FableStore, chatId: string, extracted: RawExtraction, witnessIds: string[], newLines: string, names: string[]
): OpenPromise[] {
  const used = new Set<string>();
  const claims: OpenPromise[] = [];
  const active = store.listAllCommitments(chatId, "active").filter((c) => overlaps(c.knownTo, witnessIds));
  for (const res of extracted.resolved_commitments ?? []) {
    if (!text(res?.match) || !["fulfilled", "broken"].includes(text(res.status))) continue;
    const words = contentWords(res.match);
    if (words.size === 0) continue;
    const quote = normalizeText(text(res.quote));
    if (!quote || used.has(quote) || !newLines.includes(quote) || coverage(contentWords(quote), words) >= 0.6) continue;
    // Coverage, not Jaccard: the model quotes a fragment of a longer promise,
    // so what matters is how much of the fragment the commitment contains —
    // scoring symmetrically would penalise the commitment for being longer.
    let best: { c: (typeof active)[number]; score: number } | null = null;
    for (const c of active) {
      if (claims.some((o) => o.promisorId === c.promisorId && o.description === c.description)) continue;
      const score = coverage(words, contentWords(c.description));
      if (score >= 0.5 && (!best || score > best.score)) best = { c, score };
    }
    if (!best) continue;
    used.add(quote);
    claims.push(best.c);
  }
  const said = topicWords(newLines), people = topicWords(`${names.join(" ")} promise`);
  const near = active.filter((c) => !claims.some((o) => o.promisorId === c.promisorId && o.description === c.description)
    && [...topicWords(c.description)].filter((w) => said.has(w) && !people.has(w)).length >= 2);
  return [...claims, ...near].slice(0, MAX_PROMISE_CHECKS);
}

/** Close out commitments the scene fulfilled or broke. */
function resolveCommitments(store: FableStore, chatId: string, closings: Closing[], witnessIds: string[], openBefore: Set<number>): void {
  for (const { promisorId, description, status } of closings) {
    // The same promise may be held separately by people who heard it at different times
    for (const c of store.listAllCommitments(chatId, "active")) {
      if (openBefore.has(c.id) && overlaps(c.knownTo, witnessIds) && c.promisorId === promisorId && c.description === description) {
        store.resolveCommitmentFor(chatId, c, status, witnessIds);
      }
    }
  }
}

function writeSharedLanguage(
  store: FableStore, chatId: string, extracted: RawExtraction, witnessIds: string[], yourLines: string[]
): string[] {
  // ── Shared language ───────────────────────────────────────────────────
  // Shared means you said it too. The prompt asks for these to be used, so a
  // character's own passing line, once in here, was said again in every reply,
  // each time counting as proof that it was a running joke.
  const yours = yourLines.map(topicWords);
  // Running gags / nicknames / rituals. upsert: a re-mention reinforces the
  // existing card instead of duplicating it.
  const writtenSharedLanguage: string[] = [];
  const validKinds = ["nickname", "joke", "ritual", "phrase"];
  for (const entry of extracted.shared_language ?? []) {
    if (!text(entry?.text)) continue;
    const kind = validKinds.includes(text(entry.kind)) ? text(entry.kind) : "phrase";
    const words = topicWords(entry.text);
    if (words.size && !yours.some((line) => coverage(words, line) >= 0.5)) continue;
    const { reinforced } = store.upsertSharedLanguageCard(chatId, kind, entry.text.trim(), witnessIds);
    writtenSharedLanguage.push(`${kind}:${entry.text.trim().slice(0, 40)}${reinforced ? " (reinforced)" : ""}`);
  }
  return writtenSharedLanguage;
}

// ─── Entry point ──────────────────────────────────────────────────────────────

export type ExtractionResult =
  | { ok: false; error: string; rawModel: string }
  | {
      ok: true;
      entities: string[];
      facts: number[];
      folded: number;
      stats: string[];
      commitments: string[];
      sharedLanguage: string[];
      remapped: string[];
      rawModel: string;
    };

export async function extractMemory(
  input: MemoryTaskRequest & { providerType: ProviderType }
): Promise<ExtractionResult> {
  const prepared = await prepareExtraction(input);
  return prepared.ok ? prepared.apply() : prepared;
}

export async function prepareExtraction(input: MemoryTaskRequest, contextCount = 0) {
  const {
    messages, chatId, characterId, characterName, personaName,
    providerType, providerBaseUrl, modelId, apiKey, participants,
  } = input;

  // ── Build prompt with known entity roster (prevents ID drift) ────────────

  const store = getStore();

  // Validated present-participant list (group chats). Facts extracted this
  // turn are witnessed by exactly these ids; empty = 1:1, facts are public.
  const present: Array<{ id: string; name: string }> = Array.isArray(participants)
    ? participants.filter(
        (p): p is { id: string; name: string } =>
          !!p && typeof p.id === "string" && typeof p.name === "string"
      )
    : [];
  const witnessIds = present.map((p) => p.id);

  // The prompt lists only names everyone present has heard. The resolver knows
  // them all, so a hidden one that is named again is still the same entity.
  const allEntities = store.listEntities(chatId);
  const knownEntities = allEntities
    .filter((e) => covers(e.knownTo, witnessIds.length ? witnessIds : [characterId])).map((e) => ({
    id: e.id, name: e.name, type: e.type,
  }));
  // Include new participants in the prompt without mutating the graph before inference.
  for (const { id, name } of [...present, { id: characterId, name: characterName ?? characterId }, { id: "player", name: personaName }]) {
    if (!name) continue;
    const existing = knownEntities.find(e => e.id === id);
    if (!existing) knownEntities.push({ id, name, type: "character" });
    else if (id === "player") existing.name = name;
  }
  const nameOf = new Map(allEntities.map((e) => [e.id, e.name]));
  const openPromises = store.listAllCommitments(chatId, "active")
    .filter((c) => covers(c.knownTo, witnessIds.length ? witnessIds : [characterId]))
    .map((c) => ({ by: nameOf.get(c.promisorId) ?? c.promisorId, description: c.description }));
  const prompt = buildExtractionPrompt({
    messages, contextCount, openPromises,
    characterName: characterName ?? characterId,
    characterId,
    userLabel: personaName ?? "User",
    userId:    "player",
    knownEntities,
    participants: present,
  }, promptTemplate("memory.extraction"));

  // ── Call LLM ──────────────────────────────────────────────────────────

  let rawText: string;
  try {
    rawText = await callLLM({ providerType, providerBaseUrl, modelId, apiKey }, prompt);
  } catch (err) {
    // Reported as an upstream failure, not an extraction failure: nothing was
    // written, and the caller needs to know which of the two happened.
    return { ok: false as const, error: `the model could not be reached: ${String(err)}`, rawModel: "" };
  }

  // Parse failure must be distinguishable from "nothing to extract" — an
  // empty-object fallback here would make a model that can't emit JSON look
  // identical to a quiet conversation, and nothing would ever reach the DB.
  const answer = parseLLMJson<RawExtraction | null>(rawText, null);
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) {
    console.warn("[drawer/extract] unparseable LLM output:", rawText.slice(0, 300));
    return {
      ok:       false as const,
      error:    "model returned unparseable JSON — nothing extracted",
      rawModel: rawText.slice(0, 200) + (rawText.length > 200 ? "…" : ""),
    };
  }

  const extracted = cleaned(answer);
  dropExamples(extracted, [...messages.map((m) => m.content), characterName, personaName, ...present.map((p) => p.name)].join(" "));

  // ── Resolve model-minted ids onto existing entities ───────────────────

  const resolver = new EntityResolver([...knownEntities, ...allEntities], [
    { id: characterId, name: characterName ?? characterId },
    { id: "player",    name: personaName },
  ]);

  // Prepare optional vectors outside the transaction. Only newly inserted facts use them.
  for (const e of extracted.entities ?? []) {
    if (e.id && e.name) resolver.aliasIfKnown(e.id, e.name);
  }
  const texts = (extracted.facts ?? []).filter(f => f.subject && f.predicate && f.object)
    .map(f => `${resolver.resolve(f.subject)} ${normPredicate(f.predicate)} ${resolver.resolve(f.object)}`);
  const vecs = texts.length ? await embedTexts(texts) : null;
  const vectors = new Map<string, Float32Array>();
  vecs?.forEach((vec, i) => vectors.set(texts[i], vec));

  // A claim is wrong far more often than right, so each is put to the model again on its
  // own, a question it answers well. No clear yes, or no answer: the promise stays open.
  const closings: Closing[] = [];
  // A story often shows the thing without naming it (the key handed over, the boat docked), so
  // the other open promises are first asked whether they are still left to do. The two questions
  // are fooled by different scenes: a promise is closed only when the second agrees.
  const maybe = promisesToCheck(store, chatId, extracted, witnessIds,
    normalizeText(messages.slice(contextCount).map((m) => m.content).join(" ")), [personaName ?? "", characterName ?? "", ...present.map((p) => p.name)]);
  const scene = (from: number, to?: number) => messages.slice(Math.max(0, from), to)
    .map((m) => `${m.speaker ?? (m.role === "user" ? personaName ?? "User" : characterName ?? characterId)}: ${m.content}`).join("\n");
  const before = scene(contextCount - 2, contextCount), fresh = scene(contextCount), lately = scene(contextCount - 2);
  const ask = async (id: "memory.promise-done" | "memory.promise-check" | "memory.promise-real", o: OpenPromise, vars: Record<string, string>, field = "state") => {
    const promisor = o.promisorId === "player" ? personaName ?? "User" : nameOf.get(o.promisorId) ?? o.promisorId;
    const answer = await callLLM({ providerType, providerBaseUrl, modelId, apiKey },
      renderTemplate(promptTemplate(id), { promisor, promise: o.description, ...vars })).catch(() => "");
    return parseLLMJson<Record<string, unknown> | null>(answer, null)?.[field];
  };
  const saidBy = messages.flatMap((m) => {
    const by = m.role === "user" ? "player" : !present.length ? characterId : present.find((p) => p.name === m.speaker)?.id;
    return by ? [{ by, text: m.content }] : [];
  });
  const names = [personaName ?? "", characterName ?? "", ...present.map((p) => p.name)];
  // An offhand "forty crowns buys passage, not lessons" kept as a promise came back in every
  // prompt, and the character said it in every reply. No answer: it stays.
  const isPromise = async (c: { promisor: string; description: string }) => {
    const promisorId = resolver.resolve(text(c.promisor)), description = text(c.description);
    if (store.listAllCommitments(chatId, "active").some((o) => isRestatement(description, o.description))) return true; // told apart when written
    const kind = await ask("memory.promise-real", { promisorId, description }, {}, "kind");
    if (!["order", "threat", "remark"].includes(kind as string)) return true;
    // Somebody saying "I'll …" is better evidence than a small model's opinion. A threat says it too, with a condition
    return !(kind === "threat" && /\b(?:if|unless|or|again)\b/i.test(description)) && !!promisorOf(saidBy, description, names);
  };
  const key = (o: OpenPromise) => `${o.promisorId} ${o.description}`;
  const asked = new Set(maybe.map(key));
  const others = store.listAllCommitments(chatId, "active").filter((c) => overlaps(c.knownTo, witnessIds) && !asked.has(key(c))).sort((a, b) => b.id - a.id);
  for (const o of [...new Map(others.map((o) => [key(o), o])).values()].slice(0, MAX_DONE_CHECKS)) {
    if (await ask("memory.promise-done", o, { before, conversation: fresh }) === "done") maybe.push(o);
  }
  for (const o of maybe) {
    const state = await ask("memory.promise-check", o, { conversation: lately });
    if (state === "kept" || state === "broken") closings.push({ promisorId: o.promisorId, description: o.description, status: state === "kept" ? "fulfilled" : "broken" });
  }

  const real = [];
  for (const c of extracted.commitments ?? []) if (text(c?.promisor) && text(c?.description) && await isPromise(c)) real.push(c);
  // A promise given in so many words in the new lines stands whatever the model noticed:
  // it wrote down half of yours when the character answered with an "I'll" of their own.
  const newLines = messages.slice(contextCount).flatMap((m) => {
    const by = m.role === "user" ? "player" : !present.length ? characterId : present.find((p) => p.name === m.speaker)?.id;
    return by ? [{ by, text: m.content }] : [];
  });
  for (const o of saidOutright(newLines)) {
    if (real.some((c) => resolver.resolve(text(c.promisor)) === o.by && sameOath(text(c.description), o.description))) continue;
    // In a group who "you" is was not said, so the words stay as they were
    const listener = present.length ? "" : o.by === "player" ? characterName ?? "" : personaName ?? "";
    real.push({ promisor: o.by, promisee: o.by === "player" ? characterId : "player", description: toName(o.description, listener) });
  }
  extracted.commitments = real;

  // As a side job of the long extraction prompt, trust went from -56 to +52 over runs of one
  // story and affection never moved. Asked alone, what you did is seen far more often, and the
  // same way each time. No answer: what the extraction said stands.
  if (messages.slice(contextCount).some((m) => m.role === "user")) {
    const was = parseLLMJson<Record<string, unknown> | null>(await callLLM({ providerType, providerBaseUrl, modelId, apiKey },
      renderTemplate(promptTemplate("memory.feeling"), { character: characterName ?? characterId, user_label: personaName ?? "User",
        before: scene(contextCount - 4, contextCount) || "(the story begins)", conversation: fresh })).catch(() => ""), null)?.was;
    if (was === "kind" || was === "wrong" || was === "ordinary") extracted.stat_changes = feltToward(extracted.stat_changes ?? [], was,
      (c) => resolver.resolve(text(c.observer)) === characterId && resolver.resolve(text(c.target)) === "player",
      { observer: characterId, target: "player" });
  }

  return { ok: true as const, apply(): ExtractionResult {
    // Keep the "player" entity named after the active persona so the graph
    // and the conversation labels agree on who the user is.
    const player = store.getEntity(chatId, "player");
    if (personaName && player && player.name !== personaName) {
      store.insertEntity(chatId, { ...player, name: personaName });
    } else if (personaName && !player) {
      store.ensureEntity(chatId, "player", "character", personaName, "The user");
    }

    // Persist the anchors used by the prompt only once the result is accepted.
    store.ensureEntity(chatId, characterId, "character", characterName ?? characterId);

    for (const p of present) {
      store.ensureEntity(chatId, p.id, "character", p.name);
    }
    // In a group each line carries its speaker's name. A direct chat has one teller: you
    const spoken = present.length ? messages.slice(contextCount).flatMap((m) => {
      const by = m.speaker === personaName ? "player" : present.find((p) => p.name === m.speaker)?.id;
      return by ? [{ by, words: lineWords(m.content) }] : [];
    }) : [];
    const writtenEntities    = writeEntities(store, chatId, extracted, resolver, witnessIds);
    const writtenFacts       = writeFacts(store, chatId, extracted, resolver, witnessIds, spoken, saidBy,
      messages.slice(contextCount).map((m) => m.content).join(" "), messages.map((m) => m.content).join(" "));
    const writtenStats       = writeStatChanges(store, chatId, extracted, resolver, witnessIds);
    const foldedFacts        = applyEmbeddings(store, chatId, writtenFacts, vectors);
    // Small models list a new promise as made and kept in the same answer. Only one
    // that was already open can be closed; wrongly closed, it would be forgotten.
    const openBefore = new Set(store.listAllCommitments(chatId, "active").map((c) => c.id));
    const writtenCommitments = writeCommitments(store, chatId, extracted, resolver, witnessIds, saidBy, names);
    resolveCommitments(store, chatId, closings, witnessIds, openBefore);
    const writtenSharedLanguage        = writeSharedLanguage(store, chatId, extracted, witnessIds, messages.flatMap((m) => m.role === "user" ? [m.content] : []));

    // ── Story clock ───────────────────────────────────────────────────────
    // The in-fiction "now" — lets the prompt surface commitments whose moment
    // has arrived. Only overwrite when the model actually saw a time.
    store.ensureCoreMemory(chatId, characterId, characterName ?? characterId);
    if (typeof extracted.story_time === "string" && extracted.story_time.trim() &&
        extracted.story_time.trim().toLowerCase() !== "null") {
      store.patchCoreMemory(chatId, characterId, { story_time: extracted.story_time.trim().slice(0, 120) });
    }

    // The stored copies, for the snapshot saved with this turn. Everyone present
    // heard it, so everyone's copy moves, not only the speaker's.
    for (const id of new Set([characterId, ...witnessIds])) syncToCore(chatId, id);

    return {
      ok:          true,
      entities:    writtenEntities,
      facts:       writtenFacts,
      // Older facts superseded because a new fact restated them
      folded:      foldedFacts.length,
      stats:       writtenStats,
      commitments: writtenCommitments,
      sharedLanguage:        writtenSharedLanguage,
      // Which model-minted ids were folded onto existing entities. A large or
      // growing list means the prompt's identity anchoring is losing.
      remapped: resolver.remapped.map(([from, to]) => `${from}->${to}`),
      rawModel: rawText.slice(0, 200) + (rawText.length > 200 ? "…" : ""),
    };
  } };
}
