// Write with AI: what is accepted back from a model, and that a sort only moves words.

import { test } from "node:test";
import assert from "node:assert/strict";

const W = await import("../../lib/cards/writer.ts");
const P = await import("../../lib/settings/providerPrefs.ts");

const words = (s) => s.split(/\s+/).filter(Boolean).sort();

test("a draft is read whatever shape the model gives a field, and an empty one is refused", () => {
  const d = W.cleanDraft({
    name: "  elias   brandt ", description: ["Fifty-eight.", "Keeps the light."], personality: { likes: "rain", hates: "small talk" },
    first_mes: "*looks up* \"You're late.\"", mes_example: "<START>\"Late.\"\n{{user}}: Hello?\nelias: Mm.\nElias Brandt: Go.", tags: "Drama, #Sea, drama", scenario: 7,
  });
  assert.equal(d.fields.name, "Elias Brandt");
  assert.equal(d.fields.description, "Fifty-eight.\nKeeps the light.");
  assert.equal(d.fields.personality, "likes: rain\nhates: small talk");
  assert.equal(d.fields.mes_example, "<START>\n\"Late.\"\n{{user}}: Hello?\n{{char}}: Mm.\n{{char}}: Go.");
  assert.equal(W.cleanField("mes_example", "{{user}}: Hi\nC.J.: Hm", "C.J."), "<START>\n{{user}}: Hi\n{{char}}: Hm");
  assert.equal(W.cleanField("mes_example", [{ user: "Late?", reply: "*nods* \"Mm.\"" }, { user: "{{user}}: Tea?", reply: "Black." }, { user: "no answer" }]),
    "<START>\n{{user}}: Late?\n{{char}}: *nods* \"Mm.\"\n<START>\n{{user}}: Tea?\n{{char}}: Black.");
  assert.equal(W.cleanField("mes_example", "<START>\n{{char}}: Hm</START>"), "<START>\n{{char}}: Hm");
  assert.equal("scenario" in d.fields, false);
  assert.deepEqual(d.tags, ["drama", "sea"]);
  for (const bad of [null, [], "text", {}, { name: "Only a name" }, { description: "  " }]) assert.equal(W.cleanDraft(bad), null);
});

test("a sort keeps every word, whatever the model answers", () => {
  const text = "Elias Brandt is 58. " + "He keeps the Port Ellery light and has done for thirty years. ".repeat(3) + "He hates small talk!\n\n- Tall\n- Grey beard\n\nThe last ferry has just gone.";
  const pieces = W.splitPieces(text);
  assert.ok(pieces.length > 5, "a long line is cut into sentences");
  const answers = [
    { name: "Elias Brandt", description: [1, 2], personality: [2, 5], scenario: ["8"], first_mes: [99, -1, 0, 1.5, "x"], tags: ["sea"] },
    { description: "all of it", personality: [1] },
  ];
  for (const a of answers) {
    const r = W.assembleSort(a, pieces);
    assert.deepEqual(words(Object.entries(r.fields).filter(([k]) => k !== "name").map(([, v]) => v).join(" ")), words(text));
  }
  assert.equal(W.assembleSort(answers[0], pieces).fields.scenario, "The last ferry has just gone.");
  assert.equal(W.assembleSort({ name: "Ronan", personality: [1] }, pieces).fields.name, undefined, "a name the text never says is not taken");
  for (const bad of [null, [], {}, { description: [] }, { description: [400] }]) assert.equal(W.assembleSort(bad, pieces), null, "placing nothing is a failure, not an answer");
});

test("the chosen writer is kept with the chat-model settings, and a bad one is dropped", () => {
  const url = { baseUrl: "http://127.0.0.1:1", enabled: true };
  const base = { ollama: url, lmstudio: url, openrouter: { enabled: true }, comfyui: url };
  assert.deepEqual(P.cleanProviderPrefs({ ...base, writer: { provider: "ollama", model: "gemma3:12b" } }).writer, { provider: "ollama", model: "gemma3:12b" });
  for (const writer of [{ provider: "nope", model: "x" }, { provider: "ollama", model: "" }, "x"]) assert.equal("writer" in P.cleanProviderPrefs({ ...base, writer }), false);
});
