import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";

const dir = mkdtempSync(join(tmpdir(), "fable-settle-"));
process.env.FABLE_DB_PATH = join(dir, "test.db");
const { getStore, closeStore } = await import("../../lib/db/index.ts");
after(() => { closeStore(); rmSync(dir, { recursive: true, force: true }); });
const { settleTurn } = await import("../../lib/server/settlement.ts");
const { setPromiseStatus } = await import("../../lib/server/coreMemory.ts");

function fixture(t, id, count = 1) {
  const messages = Array.from({ length: count }, (_, i) => ({
    id: id + "-r" + i, chatId: id, role: "assistant", characterId: "june", content: "Reply " + i,
  }));
  const save = () => getStore().patchAppState({ upserts: { chats: [{ id, messages }] } });
  save();
  const task = (n = count) => ({
    chatId: id, characterId: "june", characterName: "June",
    providerType: "ollama", providerBaseUrl: "http://localhost:11434", modelId: "stub",
    messages: messages.slice(0, n).slice(-16).map(({ role, content }) => ({ role, content })),
    source: { messageId: messages[n-1].id, exchanges: n,
      lines: messages.slice(0, n).slice(-16).map(m => [m.id, m.characterId, "scene"]) },
  });
  const stub = { calls: 0, summary: "first", fail: false };
  t.mock.method(globalThis, "fetch", async (url) => {
    if (/embed|api\/v0\/models/.test(url)) return new Response(null, { status: 503 });
    const { summary, fail } = stub;
    const index = stub.calls++;
    await stub.wait;
    return Response.json({ response: fail && index === 1 ? "invalid" : JSON.stringify({
      narrative_summary: summary, title: "Scene", content: "A scene", insights: [{ content: "A reflection" }],
      stat_changes: [{ observer: "june", target: "player", stat: "trust", delta: 4 }],
      commitments: [{ promisor: "june", description: "Keep the letter safe" }],
    }) });
  });
  const trust = () => getStore().getStat(id, "june", "player", "trust")?.value;
  return { task, messages, save, stub, trust };
}

test("retries coalesce, survive reopening, and write scheduled cards only once", async t => {
  const { task, stub, trust } = fixture(t, "retry", 24);
  await Promise.all([settleTurn(task()), settleTurn(task())]);
  closeStore();
  await settleTurn(task());
  assert.equal(trust(), 4);
  assert.equal(stub.calls, 5); // one more: is the promise a promise?
  assert.equal(getStore().listMemoryCards("retry").length, 2);
  assert.equal(getStore().listAllCommitments("retry", "active").length, 1);
});

test("a failed sibling leaves no delta and the same turn can retry", async t => {
  const { task, stub, trust } = fixture(t, "failure");
  stub.fail = true;
  await assert.rejects(settleTurn(task()));
  assert.equal(trust(), undefined);
  stub.fail = false;
  await settleTurn(task());
  assert.equal(trust(), 4);
});

for (const change of ["edit", "regenerate", "delete"]) {
  test(change + " during inference invalidates the whole result", async t => {
    const { task, messages, stub, save, trust } = fixture(t, change);
    const gate = Promise.withResolvers();
    stub.wait = gate.promise;
    const job = settleTurn(task());
    await new Promise(r => setImmediate(r));
    assert.equal(stub.calls, 2);
    if (change === "edit") messages[0].content = "Edited";
    if (change === "regenerate") messages[0].id = "replacement";
    if (change === "delete") messages.pop();
    save();
    gate.resolve();
    await assert.rejects(job, /stale/i);
    assert.equal(trust(), undefined);
    assert.equal(getStore().listAllCommitments(change, "active").length, 0);
  });
}

test("later jobs wait for the prior snapshot and stale earlier submissions cannot overwrite it", async t => {
  const { task, stub, trust } = fixture(t, "ordered", 2);
  const gate = Promise.withResolvers();
  stub.wait = gate.promise;
  const one = settleTurn(task(1));
  await new Promise(r => setImmediate(r));
  stub.summary = "second";
  const two = settleTurn(task(2));
  await new Promise(r => setImmediate(r));
  assert.equal(stub.calls, 2);
  gate.resolve();
  await Promise.all([one, two]);
  assert.equal(trust(), 7.84);
  assert.equal(getStore().getCoreMemory("ordered", "june").data.narrative_summary, "second");
  const snapshots = getStore().db.prepare("SELECT message_id, data FROM memory_snapshots WHERE chat_id=? ORDER BY message_id").all("ordered");
  assert.deepEqual(snapshots.map(s => JSON.parse(s.data).stats[0].value), [4, 7.84]);
  await settleTurn(task(1));
  assert.equal(trust(), 7.84);
});

test("a snapshot failure rolls back stats, commitments and the receipt together", async t => {
  const { task, trust } = fixture(t, "rollback");
  const store = getStore();
  const snapshot = t.mock.method(store, "saveMemorySnapshot", () => { throw new Error("snapshot failed"); });
  await assert.rejects(settleTurn(task()), /snapshot failed/);
  assert.equal(trust(), undefined);
  assert.equal(store.memoryReceipt("rollback", task().source.messageId), undefined);
  assert.equal(store.listAllCommitments("rollback", "active").length, 0);
  snapshot.mock.restore();
  await settleTurn(task());
  assert.equal(trust(), 4);
});

test("a later accepted reply blocks old work that arrived late", async t => {
  const { task, trust, stub } = fixture(t, "late", 2);
  await settleTurn(task());
  await assert.rejects(settleTurn(task(1)), /stale/i);
  assert.equal(stub.calls, 3);
  assert.equal(trust(), 4);
});

test("a forged source id is refused before inference", async t => {
  const { task, stub } = fixture(t, "foreign");
  const wrong = task();
  wrong.source.lines[0][0] = "some-other-line";
  await assert.rejects(settleTurn(wrong), /stale/i);
  assert.equal(stub.calls, 0);
});

test("the settlement route waits for synced messages and rejects a malformed envelope", async t => {
  const { POST } = await import("../../app/api/drawer/settle/route.ts");
  const { task, messages, save, trust } = fixture(t, "sync");
  const payload = task();
  const request = data => new Request("http://localhost/api/drawer/settle", {
    method: "POST", body: JSON.stringify(data),
  });
  assert.equal((await POST(request({ ...payload, source: null }))).status, 400);
  const line = messages.pop();
  save();
  const response = POST(request(payload));
  await new Promise(r => setImmediate(r));
  messages.push(line);
  save();
  assert.equal((await response).status, 200);
  assert.equal(trust(), 4);
});

test("manual core edits during the model call win and block all generated changes", async t => {
  const { task, trust, stub } = fixture(t, "manual");
  const gate = Promise.withResolvers();
  stub.wait = gate.promise;
  const job = settleTurn(task());
  await new Promise(r => setImmediate(r));
  getStore().patchCoreMemory("manual", "june", { narrative_summary: "Edited by player" });
  gate.resolve();
  await assert.rejects(job, /stale/i);
  assert.equal(trust(), undefined);
  assert.equal(getStore().getCoreMemory("manual", "june").data.narrative_summary, "Edited by player");
});

test("a new take replaces the memory of the take before it instead of stacking on it", async t => {
  const { task, messages, save, trust, stub } = fixture(t, "reroll", 2);
  await settleTurn(task());
  messages[1].id = "replacement";
  messages[1].content = "A different take";
  save();
  await settleTurn(task());
  assert.equal(trust(), 4);
  assert.equal(stub.calls, 6);
  assert.equal(getStore().listAllCommitments("reroll", "active").length, 1);
});

test("the actual group settlement checks speaker attribution before calling either model", async t => {
  const { task, messages, stub } = fixture(t, "labels");
  const attendance = { memberIds: ["june", "elias"], personaId: "nora" };
  messages[0].attendance = attendance;
  getStore().patchAppState({ upserts: { chats: [{ id: "labels", messages, memberIds: attendance.memberIds }] } });
  const group = task();
  group.source.personaId = "nora";
  group.participants = [{ id: "june", name: "June" }, { id: "elias", name: "Elias" }, { id: "player", name: "Nora" }];
  group.messages[0].speaker = "Elias";
  await assert.rejects(settleTurn(group), /stale/i);
  assert.equal(stub.calls, 0);
  group.messages[0].speaker = "June";
  await settleTurn(group);
  assert.equal(stub.calls, 3);
});

test("removing the chat and purging memory also removes receipts", async t => {
  const { task } = fixture(t, "purge");
  await settleTurn(task());
  const store = getStore();
  const id = task().source.messageId;
  assert.ok(store.memoryReceipt("purge", id));
  store.patchAppState({ removals: { chats: ["purge"] } });
  store.purgeOrphanedChatMemory();
  assert.equal(store.memoryReceipt("purge", id), undefined);
  await assert.rejects(settleTurn(task()), /stale/i);
});

test("the second extraction distinguishes prior context from new evidence", async t => {
  const { task } = fixture(t, "context", 2);
  await settleTurn(task(1));
  await settleTurn(task(2));
  const calls = globalThis.fetch.mock.calls.filter(c => c.arguments[0].endsWith("/api/generate"));
  const prompts = calls.map(c => JSON.parse(c.arguments[1].body).prompt);
  assert.equal(prompts.filter(p => !/^(A scene from|In) a story/.test(p)).length, 4);
  assert.ok(prompts.some(p => /Reply 0[\s\S]*New evidence begins here[\s\S]*Reply 1/.test(p)));
});

test("upgrading a database without receipts keeps existing memory and installs replay protection", async t => {
  const { task, trust } = fixture(t, "upgrade");
  const store = getStore();
  store.ensureCoreMemory("upgrade", "june", "June");
  store.patchCoreMemory("upgrade", "june", { narrative_summary: "Before update" });
  store.db.exec("DROP TABLE memory_receipts");
  closeStore();
  assert.equal(getStore().getCoreMemory("upgrade", "june").data.narrative_summary, "Before update");
  await settleTurn(task());
  await settleTurn(task());
  assert.equal(trust(), 4);
});

test("a promise marked by hand while a turn is read keeps both, and taking the turn back leaves your word", async t => {
  const { task, trust, stub } = fixture(t, "promise-hand");
  const s = getStore(), gate = Promise.withResolvers();
  s.ensureEntity("promise-hand", "june", "character", "June");
  s.ensureCoreMemory("promise-hand", "june", "June");
  const id = s.insertCommitment("promise-hand", "june", "Attend the wedding", "player");
  s.updateCommitmentStatus("promise-hand", id, "fulfilled");
  const listed = () => s.getCoreMemory("promise-hand", "june").data.active_commitments;
  stub.wait = gate.promise;
  const job = settleTurn(task());
  await new Promise(r => setImmediate(r));
  assert.equal(setPromiseStatus("promise-hand", id, "active"), true);
  assert.deepEqual(listed(), ["You promised: Attend the wedding"]);
  gate.resolve();
  await job;
  assert.equal(trust(), 4, "the turn being read is still saved");
  assert.ok(listed().includes("You promised: Attend the wedding"));
  s.undoLastTurn("promise-hand", task().source.messageId);
  assert.equal(s.listAllCommitments("promise-hand")[0].status, "active");
  setPromiseStatus("promise-hand", id, "forgotten");
  assert.deepEqual(listed(), []);
  assert.equal(setPromiseStatus("promise-hand", 9999, "active"), false);
  assert.equal(setPromiseStatus("another-chat", id, "active"), false);
});

test("an order or a price is not kept as a promise; an unanswered question keeps it", async t => {
  for (const [id, kind, kept] of [["real-order", "order", 0], ["real-price", "remark", 0], ["real-yes", "promise", 1], ["real-silent", undefined, 1]]) {
    const { task } = fixture(t, id, 2);
    t.mock.method(globalThis, "fetch", async (url, init) => {
      if (/embed|api\/v0\/models/.test(url)) return new Response(null, { status: 503 });
      return Response.json({ response: JSON.stringify(JSON.parse(init.body).prompt.includes("Which is it?") ? { kind }
        : { happened: "", commitments: [{ promisor: "june", description: "Keep your purse dry" }] }) });
    });
    await settleTurn(task());
    assert.equal(getStore().listAllCommitments(id, "active").length, kept, id);
  }
});
