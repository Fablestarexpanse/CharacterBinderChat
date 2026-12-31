// Is a promise kept under the person who made it? Short scenes written blind (2: the second set),
// run through the real extractor on the memory model. One run gives both columns: what the model
// said, and what was stored after lib/server/promisor.ts read the lines.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/who-promised.mjs <model> [2] [show]
// Needs Ollama at 127.0.0.1:11434; about a minute.
import { readFileSync } from "node:fs";
process.env.FABLE_DB_PATH = ":memory:";
const { extractMemory } = await import("../../lib/server/memoryExtractor.ts");
const { getStore } = await import("../../lib/db/index.ts");
const [model, ...rest] = process.argv.slice(2), show = rest.includes("show");
const { scenes } = JSON.parse(readFileSync(new URL(rest.includes("2") ? "./who-promised-2.json" : "./who-promised.json", import.meta.url)));

let raw = "";
const realFetch = globalThis.fetch;
globalThis.fetch = async (...a) => {
  const res = await realFetch(...a);
  if (String(a[0]).endsWith("/api/generate")) {
    const said = (await res.clone().json()).response ?? "";
    if (said.includes('"commitments"')) raw = said; // not the questions asked about each promise after
  }
  return res;
};

const total = {};
const count = (col, key) => { (total[col] ??= { right: 0, wrongPerson: 0, missed: 0, noSuchPromise: 0 })[key]++; };
const score = (col, rows, scene) => {
  const hits = (p, r) => p.words.every((w) => r.description.toLowerCase().includes(w));
  for (const p of scene.promises) {
    const found = rows.filter((r) => hits(p, r)).map((r) => r.by);
    count(col, found.includes(p.by) ? "right" : "missed");
    if (found.some((by) => !scene.promises.some((q) => q.by === by && q.words.join() === p.words.join()))) count(col, "wrongPerson");
  }
  for (const r of rows) if (!scene.promises.some((p) => hits(p, r))) count(col, "noSuchPromise");
};
let failed = 0;
for (const scene of scenes) {
  const who = (id) => /^(player|user)$/i.test(id) || id.toLowerCase() === scene.persona.toLowerCase() ? "user"
    : id === "them" || id.toLowerCase() === scene.character.toLowerCase() ? "character" : id;
  const messages = scene.turns.flatMap((t) => [{ role: "user", speaker: scene.persona, content: t.user },
    { role: "assistant", speaker: scene.character, content: t.reply }]);
  const r = await extractMemory({ providerType: "ollama", providerBaseUrl: "http://127.0.0.1:11434", modelId: model, chatId: scene.id,
    characterId: "them", characterName: scene.character, personaName: scene.persona, messages });
  if (!r.ok) { failed++; continue; }
  const said = (JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)).commitments ?? [])
    .map((c) => ({ by: who(String(c.promisor)), description: String(c.description) }));
  const kept = getStore().listAllCommitments(scene.id).map((c) => ({ by: who(c.promisorId), description: c.description }));
  score("the model", said, scene); score("stored", kept, scene);
  if (show) console.log(`\n${scene.id} expects ${JSON.stringify(scene.promises)}\n  model  ${said.map((c) => `${c.by}: ${c.description}`).join(" | ")}\n  stored ${kept.map((c) => `${c.by}: ${c.description}`).join(" | ")}`);
}
console.table(total);
console.log(`${scenes.flatMap((s) => s.promises).length} promises in ${scenes.length} scenes, ${failed} failed`);
