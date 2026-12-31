// Four faults found by reading the code for the engine blueprint, reproduced here, then fixed
// (docs/cognition-plan.md, "Four faults reproduced").
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fable-suspect-"));
process.env.FABLE_DB_PATH = join(dir, "test.db");
const { getStore, closeStore } = await import("../../lib/db/index.ts");
after(() => { closeStore(); rmSync(dir, { recursive: true, force: true }); });
const { settleTurn, forgetChat } = await import("../../lib/server/settlement.ts");

function fixture(t, id, count) {
  let messages = Array.from({ length: count }, (_, i) => ({
    id: id + "-r" + i, chatId: id, role: "assistant", characterId: "june", content: "Reply number " + i + " zq" + i + "qz",
  }));
  const save = (next = messages) => { messages = next; getStore().patchAppState({ upserts: { chats: [{ id, messages }] } }); };
  save();
  const task = (n) => ({
    chatId: id, characterId: "june", characterName: "June",
    providerType: "ollama", providerBaseUrl: "http://localhost:11434", modelId: "stub",
    messages: messages.slice(0, n).slice(-16).map(({ role, content }) => ({ role, content })),
    source: { messageId: messages[n - 1].id, exchanges: n,
      lines: messages.slice(0, n).slice(-16).map(m => [m.id, m.characterId, "scene"]) },
  });
  const stub = { prompts: [], fail: false };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (/embed|api\/v0\/models/.test(url)) return new Response(null, { status: 503 });
    const prompt = JSON.parse(init.body).prompt ?? JSON.stringify(JSON.parse(init.body).messages);
    stub.prompts.push(prompt);
    return Response.json({ response: stub.fail ? "invalid" : JSON.stringify({
      narrative_summary: "s", title: "Scene", content: "A scene", insights: [{ content: "A reflection" }],
      stat_changes: [{ observer: "june", target: "player", stat: "trust", delta: 4 }],
    }) });
  });
  const trust = () => getStore().getStat(id, "june", "player", "trust")?.value;
  return { task, save, stub, trust, messages: () => messages };
}

test("clear chat: memory of a cleared chat is still there", async t => {
  const { task, save, trust } = fixture(t, "clear", 25);
  for (let n = 1; n <= 25; n++) await settleTurn(task(n));
  const before = trust();
  const cards = getStore().listMemoryCards("clear").length;
  // What the Clear chat button does: replace the messages, and forget the chat
  await forgetChat("clear");
  save([{ id: "clear-first", chatId: "clear", role: "assistant", characterId: "june", content: "Hello again" },
    { id: "clear-new", chatId: "clear", role: "assistant", characterId: "june", content: "A new story begins" }]);
  assert.ok(before > 50 && cards > 0);
  assert.equal(trust(), undefined, "nothing is left for the first reply of the new story");
  await settleTurn(task(2));
  assert.equal(trust(), 4, "trust from the cleared story carried into the new one");
});

test("12 of 16: every line marked as read was shown to the extraction", async t => {
  const { task, stub } = fixture(t, "window", 16);
  await settleTurn(task(16));           // nothing saved before: all 16 lines are new evidence
  const extraction = stub.prompts.find(p => /zq15qz/.test(p) && /stat_changes|entities|facts/i.test(p)) ?? stub.prompts[0];
  const shown = Array.from({ length: 16 }, (_, i) => extraction.includes("zq" + i + "qz"));
  assert.ok(shown.every(Boolean), "lines " + shown.flatMap((s, i) => s ? [] : [i]).join(",") + " were marked read but never shown");
});

test("scene card: a failed 8th turn still gets its card", async t => {
  const { task, stub } = fixture(t, "card", 16);
  for (let n = 1; n <= 7; n++) await settleTurn(task(n));
  stub.fail = true;
  await assert.rejects(settleTurn(task(8)));
  stub.fail = false;
  await settleTurn(task(9));
  assert.equal(getStore().listMemoryCards("card").length, 1, "the turn after the failed 8th writes its card");
  for (let n = 10; n <= 15; n++) await settleTurn(task(n));
  assert.equal(getStore().listMemoryCards("card").length, 1, "and no turn before the 16th writes another");
});

test("one value: a passing state does not replace who someone is", () => {
  const store = getStore();
  store.insertEntity("facts", { id: "june", name: "June", type: "character", description: "" });
  const add = (predicate, object) => store.assertFact("facts", { subjectId: "june", predicate, objectLiteral: object, knownTo: ["june", "player"] });
  add("is", "a doctor"); add("is", "tired");
  add("wears", "a red coat"); add("wears", "a blue dress");
  const live = store.queryFacts("facts", "june").map(f => f.predicate + " " + f.objectLiteral);
  assert.ok(live.includes("is a doctor"), "'is tired' replaced 'is a doctor'");
});
