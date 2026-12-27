// Is a promise closed when it was kept or broken, and only then? Cases written blind
// (promise-kept.json, -2, -3; all now seen), run through the real extractor on the memory model: the promise is open,
// the first exchange is context, the second is new. "asked": any promise question was put
// to the model, which since the second question is always.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/promise-kept.mjs <model> [2|3] [show]
// Needs Ollama at 127.0.0.1:11434; about two minutes.
import { readFileSync } from "node:fs";
process.env.FABLE_DB_PATH = ":memory:";
const { prepareExtraction } = await import("../../lib/server/memoryExtractor.ts");
const { getStore } = await import("../../lib/db/index.ts");
const [model, ...opts] = process.argv.slice(2), show = opts.includes("show");
const { cases } = JSON.parse(readFileSync(new URL(`./promise-kept${opts.includes("3") ? "-3" : opts.includes("2") ? "-2" : ""}.json`, import.meta.url)));

let calls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (...a) => { if (String(a[0]).endsWith("/api/generate")) calls++; return realFetch(...a); };

const total = {}, count = (col, key) => { (total[col] ??= {})[key] = (total[col][key] ?? 0) + 1; };
let failed = 0;
for (const c of cases) {
  const s = getStore(), by = c.by === "user" ? "player" : "them";
  s.ensureEntity(c.id, "player", "character", c.persona); s.ensureEntity(c.id, "them", "character", c.character);
  s.insertCommitment(c.id, by, c.promise, by === "player" ? "them" : "player");
  calls = 0;
  const p = await prepareExtraction({ providerType: "ollama", providerBaseUrl: "http://127.0.0.1:11434", modelId: model, chatId: c.id,
    characterId: "them", characterName: c.character, personaName: c.persona,
    messages: c.turns.flatMap((t) => [{ role: "user", speaker: c.persona, content: t.user }, { role: "assistant", speaker: c.character, content: t.reply }]) }, 2);
  if (!p.ok) { failed++; continue; }
  p.apply();
  const state = s.listAllCommitments(c.id).find((x) => x.description === c.promise).status;
  count(c.now, calls > 1 ? "asked" : "not asked");
  count(c.now, `then ${state}`);
  if (show) console.log(c.now, "|", calls > 1 ? "asked" : "-", "|", state, "|", c.promise);
}
console.table(total);
console.log(`${cases.length} cases, ${failed} failed`);
