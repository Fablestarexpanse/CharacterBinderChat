// The predicate vocabulary is what makes supersession work: two spellings of
// "where they are" must collapse to one family, or the graph accumulates
// contradictions instead of replacing them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./_load.mjs";

const { normPredicate, objectKey, predicateFamily, isSingleValued, isDurableFact, isIdentityCoreFact } =
  await load("lib/db/predicates.ts");

test("normPredicate canonicalises spelling and aliases", () => {
  assert.equal(normPredicate("Is Located At"), "located_at");
  assert.equal(normPredicate("located_in"), "located_at");
  assert.equal(normPredicate("resides_at"), "lives_at");
  assert.equal(normPredicate("fears"), "fears");
});

test("location spellings share one family", () => {
  const spellings = ["lives_at", "located_at", "current_location", "is_located_at", "based_at"];
  for (const p of spellings) assert.equal(predicateFamily(p), "location", p);
});

test("works_at is deliberately NOT in the location family", () => {
  // Where someone works and where they are are different questions; folding
  // them would supersede a job with a coffee shop.
  assert.notEqual(predicateFamily("works_at"), "location");
});

test("single-valued families supersede, multi-valued accumulate", () => {
  assert.equal(isSingleValued("current_location"), true);
  assert.equal(isSingleValued("knows"), false);
});

test("durable and identity-core predicates are recognised", () => {
  assert.equal(isDurableFact("fears"), true);
  assert.equal(isIdentityCoreFact("sister"), true);
  assert.equal(isIdentityCoreFact("ate_breakfast"), false);
});

test("a word inside another word makes nothing family, a fear or a title", () => {
  for (const p of ["is_looking_at", "is_drinking", "is_talking_to", "is_making", "drank", "poisoned", "is_a_person", "reason_for",
    "prevented", "is_working_on", "favourite_song", "skin_is", "entitled_to", "childish_about"]) {
    assert.equal(isIdentityCoreFact(p), false, p);
    assert.equal(isDurableFact(p), false, p);
  }
  for (const p of ["has_sister", "had_brother", "is_son_of", "grandmother", "has_step_mother", "brother_in_law", "has_children", "Is Afraid Of", "fears", "claustrophobic",
    "promised_to", "owes", "owes_bank", "swore_to", "has_event", "nickname", "is_named", "job", "middle_name"]) assert.equal(isIdentityCoreFact(p), true, p);
  for (const p of ["loves", "distrusts", "wants_to", "betrayed_by", "hopes_for"]) {
    assert.equal(isDurableFact(p), true, p);
    assert.equal(isIdentityCoreFact(p), false, p);
  }
});

test("one thing spelled or worded another way is written once", () => {
  assert.equal(objectKey("a_velvet_box"), objectKey("Velvet box"));
  assert.notEqual(objectKey("velvet box"), objectKey("velvet coat"));
  assert.equal(objectKey("the"), "the");
  assert.equal(predicateFamily("has_fear"), predicateFamily("fears"));
  assert.equal(predicateFamily("has_object"), predicateFamily("owns"));
  assert.notEqual(predicateFamily("has_lost"), predicateFamily("has"));
  assert.equal(isSingleValued("fears"), false, "a second fear does not replace the first");
});
