// What reaches the prompt, and in what order. A false green already happened
// here: retrieval considered only facts whose subject or object was the
// character, so everything the player said about themselves was unreachable —
// the character could not remember your sister. The contract below is what
// that fix put in place.

import { test } from "node:test";
import assert from "node:assert/strict";

const { FableStore } = await import("../../lib/db/store.ts");
const { retrieveFactsForPrompt } = await import("../../lib/server/retrieval.ts");

const CHAT = "t";
const CHAR = "char-ash";

function seed() {
  const store = new FableStore(":memory:");
  for (const id of [CHAR, "player", "kael", "harbor"]) {
    store.ensureEntity(CHAT, id, "character", id);
  }
  const fact = (subjectId, predicate, objectLiteral, extra = {}) =>
    store.assertFact(CHAT, { subjectId, predicate, objectLiteral, confidence: 0.9, importance: 0.5, ...extra });

  fact(CHAR, "sister", "Lila");             // identity-core, about the character
  fact("player", "fears", "deep water");    // identity-core, about the player
  fact(CHAR, "achieved", "a personal best");
  fact("player", "owns", "a courier bike");
  fact("kael", "located_at", "the harbor");  // world: neither participant
  fact("kael", "carries", "a stopwatch");
  return store;
}

test("identity-core facts about either participant are always retrieved", () => {
  const out = retrieveFactsForPrompt(seed(), CHAT, CHAR, { limit: 4 });
  assert.ok(out.some((l) => l.includes("Lila")), "the character's sister must survive the window");
  assert.ok(out.some((l) => l.includes("deep water")), "the player's fear must survive the window");
});

test("both participants get a share; world facts fill what is left", () => {
  const out = retrieveFactsForPrompt(seed(), CHAT, CHAR, { limit: 20 });
  assert.ok(out.some((l) => l.startsWith(CHAR)), "nothing about the character");
  assert.ok(out.some((l) => l.startsWith("player")), "nothing about the player");
  assert.ok(out.some((l) => l.startsWith("kael")), "world facts should backfill the unused room");
});

test("the limit is honoured", () => {
  const out = retrieveFactsForPrompt(seed(), CHAT, CHAR, { limit: 3 });
  assert.equal(out.length, 3);
});

test("witness scoping hides what a character was not present for", () => {
  const store = seed();
  store.ensureEntity(CHAT, "vex", "character", "vex");
  store.assertFact(CHAT, {
    subjectId: "player", predicate: "confided", objectLiteral: "a secret",
    knownTo: ["vex"],   // Ash was not in the scene
  });
  const ash = retrieveFactsForPrompt(store, CHAT, CHAR, { limit: 20 });
  const vex = retrieveFactsForPrompt(store, CHAT, "vex", { limit: 20 });
  assert.equal(ash.some((l) => l.includes("a secret")), false, "Ash must not remember what he did not witness");
  assert.ok(vex.some((l) => l.includes("a secret")), "Vex was there and should remember");
});

test("context reorders the facts that compete on relevance", () => {
  // Identity-core facts bypass relevance entirely — that is the point of
  // pinning — so the steer shows among the world facts, which do compete.
  const store = new FableStore(":memory:");
  for (const id of [CHAR, "player", "kael", "vex"]) store.ensureEntity(CHAT, id, "character", id);
  const fact = (s, p, o) =>
    store.assertFact(CHAT, { subjectId: s, predicate: p, objectLiteral: o, confidence: 0.9, importance: 0.5 });
  fact("kael", "carries", "a stopwatch");
  fact("vex", "sells", "fresh bread");

  const neutral = retrieveFactsForPrompt(store, CHAT, CHAR, { limit: 2 });
  const steered = retrieveFactsForPrompt(store, CHAT, CHAR, { limit: 2, context: "she sells fresh bread at the market" });
  assert.match(neutral[0], /stopwatch/);       // insertion order, nothing to prefer
  assert.match(steered[0], /fresh bread/);     // the exchange pulled it up
});

test("a small fact you just brought up beats unrelated ones scored higher, and only for those who know it", () => {
  const store = seed();
  for (let i = 0; i < 40; i++) store.assertFact(CHAT, { subjectId: "kael", predicate: `did_thing_${i}`, objectLiteral: `item ${i}`, importance: 0.9 });
  store.assertFact(CHAT, { subjectId: "kael", predicate: "collects", objectLiteral: "old lanterns", importance: 0.1 });
  store.assertFact(CHAT, { subjectId: "kael", predicate: "stole", objectLiteral: "the mayor's lantern", importance: 0.1, knownTo: ["vex"] });
  const ask = (opts) => retrieveFactsForPrompt(store, CHAT, CHAR, { limit: 20, context: "Look, a lantern in the window!", ...opts });
  assert.ok(ask().some((l) => l.includes("old lanterns")));
  assert.equal(ask({ recall: 0 }).some((l) => l.includes("old lanterns")), false, "without the kept places it is crowded out");
  assert.equal(ask().some((l) => l.includes("mayor")), false, "matching is no way round who knows it");
  assert.ok(ask().some((l) => l.includes("Lila")) && ask().some((l) => l.includes("deep water")), "family and fears keep their places");
  assert.equal(ask().length, 20);
});

test("the same fear or promise written three times takes one of the kept places", () => {
  const store = seed();
  const add = (predicate, objectLiteral, importance) => store.assertFact(CHAT, { subjectId: "player", predicate, objectLiteral, importance });
  add("has_fear", "the crypt door", 0.9); add("fears", "crypt", 0.9); add("is_afraid_of", "crypt_door", 0.9);
  add("has_daughter", "Rowena", 0.8);
  const out = retrieveFactsForPrompt(store, CHAT, CHAR, { limit: 10 }).slice(0, 4);
  assert.equal(out.filter((l) => l.includes("crypt")).length, 1);
  for (const word of ["Rowena", "Lila", "deep water"]) assert.ok(out.some((l) => l.includes(word)), word);
});

test("a thing somebody has is not as important as the model says", () => {
  const store = seed();
  for (let i = 0; i < 30; i++) store.assertFact(CHAT, { subjectId: "player", predicate: "has", objectLiteral: `trinket ${i}`, importance: 0.9 });
  store.assertFact(CHAT, { subjectId: "player", predicate: "is_allergic_to", objectLiteral: "walnuts", importance: 0.6 });
  assert.ok(retrieveFactsForPrompt(store, CHAT, CHAR, { limit: 10 }).some((l) => l.includes("walnuts")));
});

test("a promise on the open list is not repeated as a fact", () => {
  const store = seed();
  const add = (predicate, extra) => store.assertFact(CHAT, { subjectId: CHAR, predicate, importance: 0.9, ...extra });
  add("has_promise", { objectLiteral: "bring_real_meteorite_to_joss" });
  add("has_promise", { objectId: "kael" });
  add("promised", { objectLiteral: "to mend the gate" });
  add("owes", { objectLiteral: "sixty silver" });
  store.insertCommitment(CHAT, "player", "Bring Joss a real meteorite", CHAR);
  const facts = () => retrieveFactsForPrompt(store, CHAT, CHAR, { limit: 20 }).join("\n");
  assert.doesNotMatch(facts(), /meteorite|has_promise kael/);
  assert.match(facts(), /mend the gate/, "not on the list: the fact is all there is");
  assert.match(facts(), /sixty silver/);
  // Models call promises kept too easily, so once it is off the list the fact speaks again
  store.resolveCommitmentFor(CHAT, store.listAllCommitments(CHAT)[0], "fulfilled", []);
  assert.match(facts(), /meteorite/);
});

test("an allergy keeps a place, ahead of everything the story made important", () => {
  const store = seed();
  for (let i = 0; i < 12; i++) store.assertFact(CHAT, { subjectId: CHAR, predicate: "fears", objectLiteral: ["moths", "engines", "heights", "crowds", "thunder", "wolves", "needles", "storms", "ghosts", "spiders", "cellars", "mirrors"][i], importance: 0.9 });
  store.assertFact(CHAT, { subjectId: "player", predicate: "has_allergy", objectLiteral: "cashews", importance: 0.3 });
  assert.match(retrieveFactsForPrompt(store, CHAT, CHAR, { limit: 20 })[0], /cashews/);
});

test("one topic takes one place, and the rest only fill places nobody wants", () => {
  const store = seed();
  const add = (predicate, objectLiteral, importance) => store.assertFact(CHAT, { subjectId: CHAR, predicate, objectLiteral, importance });
  add("offers", "cardamom buns", 0.9); add("is_fond_of", "cardamom_buns", 0.9); add("has_owned", "cardamom buns from the bakery", 0.9);
  add("plays", "the cello", 0.6); add("trusts_with_money", "20 pounds", 0.8); add("borrowed", "50 pounds", 0.8);
  const few = retrieveFactsForPrompt(store, CHAT, CHAR, { limit: 9 }), all = retrieveFactsForPrompt(store, CHAT, CHAR, { limit: 20 });
  assert.equal(few.filter((l) => l.includes("cardamom")).length, 1);
  assert.ok(few.some((l) => l.includes("cello")));
  assert.equal(few.filter((l) => l.includes("pounds")).length, 2, "another number is another thing");
  assert.equal(all.filter((l) => l.includes("cardamom")).length, 3, "nothing is hidden while there is room");
});
