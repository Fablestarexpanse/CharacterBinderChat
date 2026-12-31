// Family facts a small memory model makes up: a relative nobody
// mentioned. They are always in the prompt, so they cost real ones a place.

import { test } from "node:test";
import assert from "node:assert/strict";

const { familyWasSaid, kinBelongsTo } = await import("../../lib/db/kinship.ts");

test("a relative is only written down when the relation was said", () => {
  const cat = "The cat is on the counter again, and that is my scarf. *shoos Static off*";
  assert.equal(familyWasSaid("has_father", "static", cat), false);
  assert.equal(familyWasSaid("has_sister", "maren", cat), false);
  assert.equal(familyWasSaid("likes", "static", cat), true, "only family facts are checked");
  const mum = "You know my mum Ingrid? She was asking for you, and she has your book.";
  assert.equal(familyWasSaid("has_mother", "ingrid", mum), true);
  assert.equal(familyWasSaid("has_daughter", "nora", mum), true, "the same tie from the other side");
  assert.equal(familyWasSaid("has_sister", "ingrid", mum), false);
  assert.equal(familyWasSaid("has_father", "father", "My father was a fisherman and the sea took him that year."), false, "names nobody");
  assert.equal(familyWasSaid("has_daughter", "a daughter", "He has a daughter, you know, and she is in the city."), false);
  assert.equal(familyWasSaid("is_son_of", "tobias", "He is the son of Tobias, and that was the start of it."), true);
  assert.equal(familyWasSaid("has_sister", "maren", "My sister's wedding is in June, and you are coming."), true);
});

test("a story in another language is not judged by English words", () => {
  assert.equal(familyWasSaid("has_sister", "maren", "Meine Schwester Maren kommt morgen, und sie bringt den Kuchen mit."), true);
});

test("a relative belongs to whoever said my", () => {
  const lines = [{ by: "player", text: "My little sister Ilse went out there." }, { by: "maren", text: "Your sister knew the risk." }];
  assert.equal(kinBelongsTo("has_sister", lines), "player");
  assert.equal(kinBelongsTo("has_brother", lines), null);
  assert.equal(kinBelongsTo("is_sister_of", lines), null, "the other way round is left alone");
  assert.equal(kinBelongsTo("has_sister", [...lines, { by: "maren", text: "My sister drowned." }]), null, "both have one");
});
