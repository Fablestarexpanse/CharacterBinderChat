// Drawer 2 extraction, with the model stubbed. This is the only path that
// writes to the graph from untrusted model output, so what is asserted is the
// defence around it: ids the model minted get folded onto real entities, a
// reply that is not JSON writes nothing at all and says so, and facts in a
// group are stamped with exactly the members who were present.
//
// FABLE_DB_PATH is set before the first import because getStore() reads it
// once and caches the instance on globalThis.

process.env.FABLE_DB_PATH = ":memory:";

import { test } from "node:test";
import assert from "node:assert/strict";

const { extractMemory, EXAMPLE_NAMES } = await import("../../lib/server/memoryExtractor.ts");
const { promptDef } = await import("../../lib/prompts/defaults.ts");
const { getStore }      = await import("../../lib/db/index.ts");

/**
 * Answer both requests extraction makes: a chat completion carrying `reply`
 * as JSON, and any embeddings call with a refusal, so the lexical fallback
 * runs (embeddings are optional infrastructure everywhere else too).
 */
function stubModel(reply) {
  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : String(input);
    if (url.includes("embed")) return new Response("nope", { status: 503 });
    return new Response(JSON.stringify({ response: JSON.stringify(reply) }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  };
}

let chatSeq = 0;
/** Each test gets its own chat id, since the store is shared and cached. */
const freshChat = () => `extract-${++chatSeq}`;

const task = (chatId, extra = {}) => ({
  chatId, characterId: "ash", characterName: "Ash", personaName: "Ronan",
  messages: [{ role: "user", content: "I hate deep water." }],
  providerType: "ollama", providerBaseUrl: "http://127.0.0.1:11434", modelId: "m",
  ...extra,
});

test("the player entity is named after the active persona", async () => {
  const chatId = freshChat();
  stubModel({ entities: [], facts: [], stat_changes: [] });

  const result = await extractMemory(task(chatId));

  assert.equal(result.ok, true);
  assert.equal(getStore().getEntity(chatId, "player").name, "Ronan",
    "the graph and the conversation labels must agree on who the user is");
  assert.equal(getStore().getEntity(chatId, "ash").name, "Ash");
});

test("a renamed persona renames the existing player entity rather than adding one", async () => {
  const chatId = freshChat();
  stubModel({ entities: [], facts: [], stat_changes: [] });
  await extractMemory(task(chatId));

  await extractMemory(task(chatId, { personaName: "Rhys" }));

  assert.equal(getStore().getEntity(chatId, "player").name, "Rhys");
  const players = getStore().listEntities(chatId).filter((e) => e.id === "player");
  assert.equal(players.length, 1, "no second player entity");
});

test("model-minted ids are folded onto the entity that already exists", async () => {
  const chatId = freshChat();
  // The extractor mints "ronan" for a person already stored as "player".
  stubModel({
    entities: [{ id: "ronan", type: "character", name: "Ronan" }],
    facts: [{ subject: "ronan", predicate: "fears", object: "deep water" }],
    stat_changes: [],
  });

  const result = await extractMemory(task(chatId));

  assert.ok(result.remapped.some((r) => r.startsWith("ronan->")),
    `expected ronan to be folded, got ${JSON.stringify(result.remapped)}`);
  assert.equal(getStore().getEntity(chatId, "ronan"), null,
    "a duplicate identity must not reach the graph");
  assert.ok(getStore().queryFacts(chatId, "player").some((f) => f.objectLiteral === "deep water"));
});

test("unparseable output writes nothing and says so", async () => {
  const chatId = freshChat();
  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : String(input);
    if (url.includes("embed")) return new Response("nope", { status: 503 });
    return new Response(JSON.stringify({ response: "I'm sorry, I can't help with that." }), { status: 200 });
  };

  const result = await extractMemory(task(chatId));

  assert.equal(result.ok, false);
  assert.match(result.error, /unparseable/);
  assert.ok(result.rawModel.length > 0, "the raw reply comes back so the failure can be read");
  assert.equal(getStore().queryFacts(chatId, "ash").length, 0);
});

test("an unreachable model is an upstream failure, not an extraction failure", async () => {
  const chatId = freshChat();
  globalThis.fetch = async () => { throw new Error("ECONNREFUSED"); };

  const result = await extractMemory(task(chatId));

  assert.equal(result.ok, false);
  assert.match(result.error, /could not be reached/,
    "the caller has to tell 'the model is down' from 'the model answered badly'");
});

test("a 1:1 chat writes public facts, a group stamps its witnesses", async () => {
  const solo = freshChat();
  stubModel({
    entities: [],
    facts: [{ subject: "ash", predicate: "fears", object: "deep water" }],
    stat_changes: [],
  });
  await extractMemory(task(solo));
  const publicFact = getStore().queryFacts(solo, "ash")[0];
  assert.ok(!publicFact.knownTo || publicFact.knownTo.length === 0,
    "a 1:1 fact is public — nobody is absent to keep it from");

  const group = freshChat();
  await extractMemory(task(group, {
    participants: [{ id: "ash", name: "Ash" }, { id: "player", name: "Ronan" }],
  }));
  const witnessed = getStore().queryFacts(group, "ash")[0];
  assert.deepEqual([...(witnessed.knownTo ?? [])].sort(), ["ash", "player"],
    "a group fact is known only to who was in the room");
});

test("participants are seeded as entities before the roster is built", async () => {
  const chatId = freshChat();
  stubModel({ entities: [], facts: [], stat_changes: [] });

  await extractMemory(task(chatId, {
    participants: [{ id: "kael", name: "Kael" }, { id: "bad" }, null],
  }));

  assert.equal(getStore().getEntity(chatId, "kael").name, "Kael");
  assert.equal(getStore().getEntity(chatId, "bad"), null,
    "a participant without a name is not a participant");
});

test("stat changes land through deltaStat, so the non-linear rules still apply", async () => {
  const chatId = freshChat();
  stubModel({
    entities: [],
    facts: [],
    stat_changes: [{ observer: "ash", target: "player", stat: "trust", delta: 10 }],
  });

  const result = await extractMemory(task(chatId));

  assert.deepEqual(result.stats, ["ash->player:trust(+10)"],
    "the result names the change rather than counting it");
  const stat = getStore().getStat(chatId, "ash", "player", "trust");
  assert.ok(stat && stat.value > 0, "the row exists and moved in the right direction");
});

test("a mood stat change is refused — mood belongs to Drawer 1", async () => {
  const chatId = freshChat();
  stubModel({
    entities: [],
    facts: [],
    stat_changes: [{ observer: "ash", target: "player", stat: "mood", delta: -11 }],
  });

  await extractMemory(task(chatId));

  assert.equal(getStore().getStat(chatId, "ash", "player", "mood"), null,
    "the extractor writing mood put a stray -11 in a soak run once");
});

test("a promise is not closed by the turn that makes it, only by a later one that shows it", async () => {
  const chatId = freshChat();
  const status = () => getStore().listAllCommitments(chatId).map(c => c.status);
  const promise = { promisor: "ash", description: "Fetch the letter for Ronan on Friday" };
  stubModel({ state: "broken", commitments: [promise], resolved_commitments: [{ match: "fetch the letter for Ronan", status: "fulfilled", quote: "I hate deep water" }] });
  await extractMemory(task(chatId));
  assert.deepEqual(status(), ["active"], "small models list every promise as made and kept at once");
  const later = async (quote) => {
    stubModel({ state: "broken", resolved_commitments: [{ match: "fetch the letter", status: "broken", quote }] });
    await extractMemory(task(chatId, { messages: [{ role: "assistant", content: "*slides it over* I did. Here's your letter." }] }));
  };
  for (const quote of [undefined, "", "I'll fetch it Friday", "fetch the letter"]) {
    await later(quote);
    assert.deepEqual(status(), ["active"], `not on the strength of ${JSON.stringify(quote)}`);
  }
  await later("I did. Here's your letter.");
  assert.deepEqual(status(), ["broken"]);
});

test("one quote closes one promise, and an empty answer is not a fact", async () => {
  const chatId = freshChat();
  stubModel({ commitments: [{ promisor: "ash", description: "Fetch the letter" }, { promisor: "ash", description: "Keep the secret from Bea" }] });
  await extractMemory(task(chatId));
  const quote = "I did. Here's your letter.";
  stubModel({ state: "broken", resolved_commitments: ["fetch the letter", "keep the secret"].map(match => ({ match, status: "fulfilled", quote })),
    facts: [{ subject: "ash", predicate: "lives_at", object: "Null Street" }, { subject: "ash", predicate: "lives_at", object: "null" }] });
  await extractMemory(task(chatId, { messages: [{ role: "assistant", content: `${quote} Null Street was dark.` }] }));
  assert.deepEqual(getStore().listAllCommitments(chatId, "active").map(c => c.description), ["Keep the secret from Bea"]);
  assert.deepEqual(getStore().queryAllLiveFacts(chatId).map(f => f.objectLiteral), ["Null Street"]);
});

test("the model is shown the open promises, but none that someone present did not hear", async () => {
  const chatId = freshChat();
  const people = [{ id: "ash", name: "Ash" }, { id: "bea", name: "Bea" }, { id: "player", name: "Ronan" }];
  const s = getStore();
  s.ensureEntity(chatId, "ash", "character", "Ash");
  s.insertCommitment(chatId, "ash", "Mend the net", "player", ["ash", "bea", "player"]);
  s.insertCommitment(chatId, "ash", "Hide the ledger from Bea", "player", ["ash", "player"]);
  s.insertCommitment(chatId, "ash", "An old kept one", "player", []);
  s.resolveCommitmentFor(chatId, s.listAllCommitments(chatId).find(c => c.description === "An old kept one"), "fulfilled", []);
  let prompt = "";
  const ask = async (who) => {
    prompt = ""; stubModel({}); const stub = globalThis.fetch;
    globalThis.fetch = async (u, i) => { if (!String(u).includes("embed")) prompt ||= JSON.parse(i.body).prompt; return stub(u, i); };
    await extractMemory(task(chatId, { participants: who }));
  };
  await ask(people);
  assert.match(prompt, /OPEN PROMISES[\s\S]*Ash: Mend the net/);
  assert.doesNotMatch(prompt, /ledger|old kept one/);
  await ask([people[0], people[2]]);
  assert.match(prompt, /Mend the net/); assert.match(prompt, /ledger/);
});

test("your promise is listed however many the character has made", async () => {
  const chatId = freshChat();
  getStore().ensureCoreMemory(chatId, "ash", "Ash");
  stubModel({ commitments: [{ promisor: "player", description: "Photograph the wedding" },
    ...["Mend the gate", "Bake bread", "Feed Static", "Write home", "Wash dishes", "Paint shutters", "Sell apples", "Carry coal", "Light candles"]
      .map((description) => ({ promisor: "ash", description }))] });
  await extractMemory(task(chatId));
  const listed = getStore().getCoreMemory(chatId, "ash").data.active_commitments;
  assert.equal(listed.length, 10);
  assert.ok(listed.slice(0, 5).includes("Ronan promised: Photograph the wedding"), listed.join(" | "));
});

test("your promise written under both people is kept once, as yours", async () => {
  const chatId = freshChat(), description = "Photograph the wedding, no charge";
  stubModel({ commitments: [{ promisor: "ash", promisee: "player", description }, { promisor: "player", promisee: "ash", description }] });
  await extractMemory(task(chatId, { messages: [{ role: "user", content: "I'll photograph the wedding. No charge." }, { role: "assistant", content: "You're serious?" }] }));
  assert.deepEqual(getStore().listAllCommitments(chatId).map((c) => [c.promisorId, c.promiseeId]), [["player", "ash"]]);
});

test("a promise said to be kept is asked about once more, and stays open without a clear yes", async () => {
  const chatId = freshChat(), says = [{ role: "assistant", content: "Does the van need petrol?" }];
  getStore().ensureEntity(chatId, "ash", "character", "Ash");
  getStore().insertCommitment(chatId, "ash", "Drive Ronan to the airport in the van", "player");
  const status = () => getStore().listAllCommitments(chatId).map((c) => c.status).join();
  const claim = { resolved_commitments: [{ match: "drive to the airport", status: "fulfilled", quote: "Does the van need petrol?" }] };
  for (const state of ["open", "still", "never", "yes", undefined, { done: true }]) {
    stubModel({ ...claim, state });
    await extractMemory(task(chatId, { messages: says }));
    assert.equal(status(), "active", JSON.stringify(state));
  }
  stubModel({ ...claim, state: "broken" }); // the second answer decides which, too
  await extractMemory(task(chatId, { messages: says }));
  assert.equal(status(), "broken");
});

test("a promise the model overlooks is asked about when the new lines share two words with it", async () => {
  const chatId = freshChat(), s = getStore();
  s.ensureEntity(chatId, "ash", "character", "Ash");
  s.insertCommitment(chatId, "ash", "Fix the leaking kitchen sink", "player");
  s.insertCommitment(chatId, "ash", "Water the kitchen herbs", "player");
  stubModel({ state: "kept" });
  await extractMemory(task(chatId, { messages: [{ role: "assistant", content: "*wipes the kitchen floor* There. Not a drip from that sink." }] }));
  assert.deepEqual(s.listAllCommitments(chatId, "active").map((c) => c.description), ["Water the kitchen herbs"]);
});

test("an open promise is not copied onto the other person, unless they said it too", async () => {
  const chatId = freshChat(), description = "Light no fire near the stable";
  const say = async (promisor, user, reply) => {
    stubModel({ commitments: [{ promisor, description }] });
    await extractMemory(task(chatId, { messages: [{ role: "user", content: user }, { role: "assistant", content: reply }] }));
  };
  const holders = () => getStore().listAllCommitments(chatId).map((c) => c.promisorId).sort();
  await say("ash", "Fire frightens me.", "I will light no fire near the stable.");
  await say("player", "Thank you.", "Eat your supper.");
  assert.deepEqual(holders(), ["ash"]);
  await say("player", "Then I'll light no fire near the stable either.", "Good.");
  assert.deepEqual(holders(), ["ash", "player"]);
});

test("an older line read over again may add a fact, but not move somebody or list a passing object", async () => {
  const chatId = freshChat(), says = (content) => ({ messages: [{ role: "user", content }] });
  const live = () => getStore().queryAllLiveFacts(chatId).map((f) => `${f.predicate} ${f.objectLiteral}`).sort();
  const report = { facts: [
    { subject: "ash", predicate: "lives_at", object: "the lighthouse", importance: 0.8 },
    { subject: "ash", predicate: "has_object", object: "a lantern", importance: 0.4 },
    { subject: "ash", predicate: "fears", object: "deep water", importance: 0.8 },
  ] };
  stubModel({ facts: [{ subject: "ash", predicate: "lives_at", object: "Null Street", importance: 0.8 }] });
  await extractMemory(task(chatId, says("So you live on Null Street.")));
  stubModel(report);
  await extractMemory(task(chatId, says("Pass the salt.")));
  assert.deepEqual(live(), ["fears deep water", "lives_at Null Street"]);
  await extractMemory(task(chatId, says("You moved to the lighthouse, and you brought a lantern.")));
  assert.deepEqual(live(), ["fears deep water", "has_object a lantern", "lives_at the lighthouse"]);
});

test("the prompt's own example names are refused, unless the story has them", async () => {
  const report = { entities: [{ id: "kaspar_division", type: "faction", name: "Kaspar Division" }],
    facts: [{ subject: "ash", predicate: "has_faction", object: "kaspar_division" }, { subject: "ash", predicate: "fears", object: "deep water" }] };
  const facts = async (content) => {
    const chatId = freshChat();
    stubModel(report);
    await extractMemory(task(chatId, { messages: [{ role: "user", content }] }));
    return [getStore().queryAllLiveFacts(chatId).length, !!getStore().getEntity(chatId, "kaspar_division")];
  };
  assert.deepEqual(await facts("You fear deep water."), [1, false]);
  assert.deepEqual(await facts("You fear deep water, and you joined Kaspar's lot."), [2, true]);
  const { template } = promptDef("memory.extraction");
  for (const name of EXAMPLE_NAMES) assert.ok(template.toLowerCase().replace(/_/g, " ").includes(name), name);
});

test("a home nobody mentioned is refused, even when none is on file", async () => {
  const chatId = freshChat();
  stubModel({ facts: [
    { subject: "ash", predicate: "lives_at", object: "lower city safehouse", importance: 0.8 },
    { subject: "ash", predicate: "works_at", object: "the_harbour_office", importance: 0.6 },
  ] });
  await extractMemory(task(chatId, { messages: [{ role: "user", content: "The city is loud. Busy day at the harbour office?" }] }));
  assert.deepEqual(getStore().queryAllLiveFacts(chatId).map((f) => f.predicate), ["works_at"]);
});

test("a promise kept without being named is noticed, and only the one the scene shows", async () => {
  const chatId = freshChat(), s = getStore(), asked = [];
  let agrees = false;
  s.ensureEntity(chatId, "ash", "character", "Ash");
  s.insertCommitment(chatId, "ash", "Mend the music box", "player", ["ash", "player"]);
  s.insertCommitment(chatId, "ash", "Take Ronan to the island", "player", ["ash", "player"]);
  s.insertCommitment(chatId, "ash", "Hide the map from Ronan", "bea", ["bea"]);
  globalThis.fetch = async (u, i) => {
    if (String(u).includes("embed")) return new Response("nope", { status: 503 });
    const { prompt } = JSON.parse(i.body), promise = /promised: "(.*)"/.exec(prompt)?.[1];
    if (promise) asked.push(prompt);
    return Response.json({ response: JSON.stringify(promise ? { state: prompt.startsWith("A scene") ? (/music/.test(promise) ? "done" : "still") : agrees ? "kept" : "open" } : {}) });
  };
  const turn = () => extractMemory(task(chatId, { participants: [{ id: "ash", name: "Ash" }, { id: "player", name: "Ronan" }],
    messages: [{ role: "user", content: "What is under the cloth?" }, { role: "assistant", content: "*turns the key, and her waltz fills the room*" }] }));
  await turn();
  assert.equal(s.listAllCommitments(chatId, "active").length, 3, "one question alone does not close it");
  agrees = true; asked.length = 0;
  await turn();
  assert.deepEqual(s.listAllCommitments(chatId).map((c) => [c.description, c.status]).sort(),
    [["Hide the map from Ronan", "active"], ["Mend the music box", "fulfilled"], ["Take Ronan to the island", "active"]]);
  assert.equal(asked.length, 3, "a promise nobody present knows of is not asked about");
});

test("what you did decides trust and affection, not the extraction's side guess", async () => {
  const felt = async (was, guess) => {
    const chatId = freshChat();
    globalThis.fetch = async (u, i) => /embed/.test(String(u)) ? new Response("nope", { status: 503 }) : Response.json({ response: JSON.stringify(
      /what it was for Ash/.test(JSON.parse(i.body).prompt) ? { did: "x", was } : { stat_changes: guess.map(([stat, delta]) => ({ observer: "ash", target: "player", stat, delta })) }) });
    await extractMemory(task(chatId));
    return ["trust", "affection", "desire"].map((n) => Math.round(getStore().getStat(chatId, "ash", "player", n)?.value ?? 0));
  };
  assert.deepEqual(await felt("ordinary", [["trust", -9], ["desire", 4]]), [0, 0, 4], "ordinary talk moves neither");
  assert.deepEqual(await felt("kind", [["trust", -9]]), [6, 6, 0], "a wrong direction is put right");
  assert.deepEqual(await felt("kind", [["trust", 15]]), [15, 6, 0], "a big moment stays big");
  assert.deepEqual(await felt("wrong", []), [-9, -9, 0], "losses still weigh more");
  assert.deepEqual(await felt("dunno", [["trust", 5]]), [5, 0, 0], "no clear answer leaves the extraction's");
});
