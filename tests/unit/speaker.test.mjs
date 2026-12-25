// Who a group line is spoken to, from the names in it (lib/chat/speaker.ts).

import { test } from "node:test";
import assert from "node:assert/strict";

const { spokenTo, carriesOnWith } = await import("../../lib/chat/speaker.ts");
const people = [{ id: "elias", name: "Elias Brandt" }, { id: "june", name: "June Okafor" }, { id: "nora", name: "Nora Vale" }];
const to = (line, turn = ["june", "nora", "elias"]) => spokenTo(line, people, turn);

const cases = {
  "someone called by name, wherever the name stands": [
    ["Elias is back. June, tell him what happened to the lighthouse.", "june"],
    ["Elias, who's Anna? June said she'd approve.", "elias"],
    ["What do you make of Elias, June?", "june"],
    ["june what do you think", "june"],
    ["what do you think june", "june"],
    ["Hey Elias, did June call?", "elias"],
    ["You heard June. Elias?", "elias"],
    ["But you, Elias, were there.", "elias"],
    ["June and Elias, come here.", "june"],
    ["\"June, wait.\" *I look over at Elias.*", "june"],
  ],
  "a question beats a thank-you": [
    ["Thanks, June. Elias, get the door.", "elias"],
    ["Elias, hold the light. June, what did you see?", "june"],
    ["Thanks, Elias Brandt.", "elias"],
  ],
  "whoever you turn to in narration": [
    ["*I turn to Elias.* What happened here?", "elias"],
    ["*I nod at June, then look over to Elias* Well?", "elias"],
    ["I hand Elias the lamp and wait.", "elias"],
  ],
  "a person talked about does not answer for it": [
    ["Do you trust Elias?", "june"],
    ["Tell Elias what you told me.", "june"],
    ["What did you hear about June?", "nora"],
  ],
  "a bare mention still brings that person in": [
    ["I bet Elias knows the way.", "elias"],
  ],
};
for (const [name, lines] of Object.entries(cases))
  test(name, () => { for (const [line, who] of lines) assert.equal(to(line), who, line); });

test("nobody named, or a name inside another word, is nobody", () => {
  assert.equal(to("It's a Junebug kind of night."), undefined);
  assert.equal(to("So, what now?"), undefined);
});

test("odd names and empty ones do not break it", () => {
  assert.equal(spokenTo("K. (Kay), hello?", [{ id: "k", name: "K. (Kay)" }, { id: "x", name: " " }], ["k", "x"]), "k");
});

test("titles and surnames count, but not a surname that is just a word", () => {
  const cast = [{ id: "reyes", name: "Deputy Carmen Reyes" }, { id: "sen", name: "Dr. Anjali Sen" }, { id: "rose", name: "Rose Hill" }];
  const who = (line) => spokenTo(line, cast, ["rose", "sen", "reyes"]);
  assert.equal(who("Deputy Reyes, a word?"), "reyes");
  assert.equal(who("Carmen, a word?"), "reyes");
  assert.equal(who("Dr. Sen, he isn't breathing."), "sen");
  assert.equal(who("Miss Hill, is that you?"), "rose");
  assert.equal(who("They went up the hill."), undefined);
});

test("a surname two of them share picks neither", () => {
  const cast = [{ id: "ann", name: "Ann Blythe" }, { id: "tom", name: "Tom Blythe" }];
  assert.equal(spokenTo("The Blythe house is dark.", cast, ["ann", "tom"]), undefined);
  assert.equal(spokenTo("Tom Blythe, open up.", cast, ["ann", "tom"]), "tom");
});

const lines = [{ who: "june", text: "I drove him home." }, { who: "elias", text: "*pours the tea*" }];

test("a short line that answers what was just said stays with whoever said it", () => {
  assert.equal(carriesOnWith("And what did he say?", lines), "june", "Elias only poured tea");
  assert.equal(carriesOnWith("*laughs* You didn't.", lines), "june");
  assert.equal(carriesOnWith("Is it hot?", [lines[1]]), "elias", "nobody spoke, so whoever acted");
});

test("lines to the room, actions, new subjects and long lines go round the table", () => {
  for (const line of ["So what do we do now?", "Do either of you believe him?", "Did you two know about it?", "*The lights go out.*", "I am off to bed.",
    "I walked all the way from the harbour in the rain tonight and there was a light on in that old lighthouse again."])
    assert.equal(carriesOnWith(line, lines), undefined, line);
  assert.equal(carriesOnWith("What did you do?", []), undefined);
});

test("nicknames in quotes and titles in lower case count when called out", () => {
  const cast = [{ id: "teddy", name: 'Teodor "Teddy" Brandt' }, { id: "anselm", name: "Brother Anselm" }, { id: "ilse", name: "Captain Ilse Marrow" }];
  const who = (line) => spokenTo(line, cast, ["ilse", "anselm", "teddy"]);
  assert.equal(who("hi teddy, any sweets left?"), "teddy");
  assert.equal(who("captain, look at this"), "ilse");
  assert.equal(who("my brother is late."), undefined);
  assert.equal(who("anselm knows."), "anselm");
});
