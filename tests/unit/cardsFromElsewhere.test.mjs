// Cards as other tools really write them. Each of these came in with something
// missing and nothing said: a V3 card's system prompt, a lorebook's order, the
// first message of our own Generic export.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const P = await import("../../lib/cards/png.ts");
const T = await import("../../lib/cards/tavern.ts");
const { splitKeys, joinKeys } = await import("../../lib/cards/loreKeys.ts");
const { convertPayload, decodePngPayload, parseLorebook } = await import("../../lib/import/cardFile.ts");
const { convertCardTo } = await import("../../lib/cards/convert.ts");
const { entryTriggered } = await import("../../lib/chat/lorebook.ts");
const { applyArchive, planArchive } = await import("../../lib/import/archive.ts");
const { useFableStore } = await import("../../lib/store/index.ts");
const { FableStore } = await import("../../lib/db/store.ts");
const { createCard, updateCard, getCard } = await import("../../lib/server/cards.ts");
const { ComfyUIProvider } = await import("../../lib/providers/comfyui.ts");

const v3 = (d = {}) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Ann", description: "d", first_mes: "hi", system_prompt: "SYS", alternate_greetings: ["a"], character_book: { entries: [{ keys: ["k"], content: "c" }] }, ...d } });
const v2 = (d = {}) => ({ ...v3(d), spec: "chara_card_v2", spec_version: "2.0" });
const withIds = (entries) => entries.map((e, i) => ({ ...e, id: `${i}`, lorebookId: "x" }));

test("a V3 card is read whole, nested or with flat copies beside it", () => {
  for (const card of [v3(), { ...v3(), name: "Ann", description: "d", first_mes: "hi" }]) {
    const r = convertPayload(card, null);
    assert.equal(r.kind, "character");
    assert.equal(r.draft.systemPrompt, "SYS");
    assert.deepEqual(r.draft.alternateGreetings, ["a"]);
    assert.equal(r.embeddedBook.entries.length, 1);
  }
});

test("a PNG with only a ccv3 chunk is a card, and an export leaves no old ccv3 behind", () => {
  const only = P.encodeCardPng(P.BLANK_PNG, JSON.stringify(v3({ description: "OLD" })), "ccv3");
  assert.equal(convertPayload(decodePngPayload(only).json, "ccv3").draft.description, "OLD");
  const edited = P.encodeCardPng(only, JSON.stringify(v2({ description: "NEW" })), "chara");
  assert.equal(P.readTextChunk(edited, "ccv3"), null);
  assert.equal(decodePngPayload(edited).json.data.description, "NEW");
});

test("a keyword with a comma stays one keyword", () => {
  assert.deepEqual(splitKeys('fog, "Washington, D.C.", "quoted"'), ["fog", "Washington, D.C.", '"quoted"']);
  assert.equal(joinKeys(["fog", "Washington, D.C."]), 'fog, "Washington, D.C."');
  assert.deepEqual(splitKeys(joinKeys(["Washington, D.C.", "b"])), ["Washington, D.C.", "b"]);
  const [entry] = withIds(parseLorebook({ entries: [{ keys: ["Washington, D.C."], content: "city" }] }).entries);
  assert.ok(entryTriggered(entry, "We flew to Washington, D.C. today"));
  assert.ok(!entryTriggered(entry, "George Washington"));
});

test("a lorebook goes back out with its order, settings and extras", () => {
  const book = {
    name: "W", scan_depth: 7, token_budget: 900, recursive_scanning: true, extensions: { a: 1 }, entries: [
      null,
      { keys: ["Washington, D.C."], content: "city", insertion_order: 100, priority: 10, extensions: { probability: 20 }, enabled: true },
      { keys: ["b"], content: "second", insertion_order: 5, priority: 10, extensions: {}, enabled: true },
      { keys: [], content: "found by meaning", insertion_order: 1, extensions: { vectorized: true }, enabled: true },
    ],
  };
  const inn = convertPayload(v2({ character_book: book }), "chara").embeddedBook;
  assert.equal(inn.entries.length, 3);
  assert.ok(!entryTriggered(withIds(inn.entries)[2], "found by meaning"), "no keyword, so it never comes up");
  const alone = T.lorebookToCard({ ...inn, entries: withIds(inn.entries) });
  for (const out of [T.loreToCharacterBook(inn.name, inn.description, withIds(inn.entries), inn.settings), alone]) {
    assert.deepEqual([out.scan_depth, out.token_budget, out.recursive_scanning, out.extensions], [7, 900, true, { a: 1 }]);
    assert.deepEqual(out.entries.map((e) => e.insertion_order), [100, 5, 1]);
    assert.deepEqual(out.entries[0].keys, ["Washington, D.C."]);
    assert.equal(out.entries[0].priority, 10);
    assert.deepEqual(out.entries[0].extensions, { probability: 20 });
    assert.deepEqual(out.entries[2].extensions, { vectorized: true });
  }
  assert.equal(convertPayload({ spec: "lorebook_v3", data: book }, null).book.name, "W");
});

test("our Generic export reads back with its first message, examples and version", () => {
  const { draft } = convertPayload(convertCardTo(v2({ mes_example: "<START>x", character_version: "2.5" }), "generic"), "character");
  assert.deepEqual([draft.firstMessage, draft.exampleDialogue, draft.characterVersion], ["hi", "<START>x", "2.5"]);
});

test("every shape of Agnai persona is kept", () => {
  const agnai = (attributes) => convertPayload({ kind: "character", name: "A", description: "", persona: { kind: "x", attributes }, sampleChat: "", greeting: "hi", scenario: "" }, null).draft.personality;
  assert.equal(agnai({ text: ["THE WHOLE PERSONA"] }), "THE WHOLE PERSONA");
  assert.equal(agnai({ personality: ["dry"] }), "dry");
  assert.equal(agnai({ likes: ["tea", "rain"], mood: ["dry"] }), "likes: tea, rain\nmood: dry");
});

test("a card without a picture comes back without one", async () => {
  const png = P.encodeCardPng(P.BLANK_PNG, JSON.stringify(v2({ name: "Artless" })), "chara");
  await applyArchive(planArchive([{ name: "a.png", data: png }]), async () => { throw new Error("nothing here to make a portrait from"); });
  assert.equal(useFableStore.getState().characters.find((c) => c.name === "Artless").avatar, undefined);
});

test("an agent's edit to the look counts wherever the card shows it", () => {
  const s = new FableStore(":memory:");
  const { id } = createCard(s, "character", { name: "Ash", description: "d", extensions: { talkativeness: "0.4", fablechat: { image: { tags: "red hair" } } } }, "agent");
  const card = getCard(s, "character", id);
  card.data.extensions.fablechat.image.tags = "blue hair";
  updateCard(s, "character", id, { extensions: card.data.extensions }, "agent");
  const row = s.getRow("characters", id).data;
  assert.equal(row.image.tags, "blue hair");
  assert.deepEqual(row.cardExtensions, { talkativeness: "0.4" }, "not stored twice");
  updateCard(s, "character", id, { extensions: { talkativeness: "0.5" } }, "agent");
  assert.equal(s.getRow("characters", id).data.image.tags, "blue hair", "an edit that does not mention the look leaves it");
});

test("an agent's V3 character links the lorebook already in the library", () => {
  const s = new FableStore(":memory:");
  const book = { name: "World", entries: [{ keys: ["k"], content: "c" }] };
  const lb = createCard(s, "lorebook", book, "agent");
  const { id } = createCard(s, "character", v3({ character_book: book }), "agent");
  const row = s.getRow("characters", id).data;
  assert.equal(row.systemPrompt, "SYS");
  assert.equal(row.lorebookId, lb.id);
  assert.equal(s.listRows("lorebooks").length, 1);
});

test("a text node with a box per encoder gets the prompt in each", async (t) => {
  const settings = { workflow: "t", prompt: "June by the sea", negativePrompt: "blurry", width: 1024, height: 1024, steps: 8, cfg: 1, sampler: "euler", seed: 5, batchCount: 1, loras: [] };
  t.mock.method(globalThis, "fetch", async () => Response.json({
    "2": { class_type: "CLIPTextEncodeSDXL", inputs: { text_g: "a castle", text_l: "a castle", width: 1024 } },
    "3": { class_type: "CLIPTextEncodeFlux", inputs: { clip_l: "a castle", t5xxl: ["9", 0], guidance: 3 } },
    _meta: { fablechat: { promptNode: "2.inputs.text_g", negativePromptNode: "3.inputs.clip_l" } },
  }));
  const out = await new ComfyUIProvider("http://x.test").prepareWorkflow(settings);
  assert.deepEqual([out["2"].inputs.text_g, out["2"].inputs.text_l], ["June by the sea", "June by the sea"]);
  assert.equal(out["3"].inputs.clip_l, "blurry");
  assert.deepEqual(out["3"].inputs.t5xxl, ["9", 0], "a box fed by another node stays wired");
});

test("a disk error ends the built-in model's set-up, so it can be tried again", async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "fable-builtin-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  process.env.FABLE_DB_PATH = ":memory:";
  const M = await import("../../lib/server/builtinModel.ts");
  const asset = M.assetForHere();
  if (!asset) return t.skip("no built-in model for this computer");
  fs.mkdirSync(path.join(folder, `${asset.file}.part`)); // cannot be written to
  t.mock.method(globalThis, "fetch", async () => new Response(new Uint8Array(200_000)));
  assert.deepEqual(M.startInstall(folder), { ok: true });
  for (let i = 0; i < 100 && M.installState().running; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(M.installState().running, false);
  assert.ok(M.installState().error);
});
