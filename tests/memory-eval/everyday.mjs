// What is left of an ordinary chat after 45 turns, most of them tea and weather? The real
// extractor and recall code, seven stories written blind (everyday.json, everyday-2.json, everyday-3.json), a database per story.
//   write:  node --import ./tests/unit/loader.mjs tests/memory-eval/everyday.mjs <folder> <model> [ferry|keep|ship|night-bakery|winter-hut|allotment|caravan-road]
//   read:   node --import ./tests/unit/loader.mjs tests/memory-eval/everyday.mjs <folder> [show]
// Writing runs the memory model once per turn and keeps a copy of the database after turns
// 15, 30 and 45 (Ollama at 127.0.0.1:11434; about 2 minutes a story). Reading takes no model,
// so a change to recall can be compared on the same memories.
import { existsSync, readFileSync } from "node:fs";
const [folder, arg, only] = process.argv.slice(2);
const stories = ["everyday", "everyday-2", "everyday-3"].flatMap((f) => JSON.parse(readFileSync(new URL(`./${f}.json`, import.meta.url))).stories);
const at = [15, 30, 45], file = (id, n) => `${folder}/everyday-${id}-${n}.db`;
const says = (line, words) => words.every((w) => line.toLowerCase().replace(/_/g, " ").includes(w.toLowerCase()));

if (arg && arg !== "show") {
  process.env.FABLE_DB_PATH = ":memory:";
  const { prepareExtraction } = await import("../../lib/server/memoryExtractor.ts");
  const { getStore } = await import("../../lib/db/index.ts");
  const s = getStore();
  for (const { id, persona, character, turns } of stories.filter((x) => !only || x.id === only)) {
    const said = [], t0 = Date.now(); let failed = 0;
    s.patchAppState({ upserts: { chats: [{ id, name: id, characterId: "them", messages: [] }], characters: [{ id: "them", name: character }] } });
    for (const [n, turn] of turns.entries()) {
      const prev = said.slice(-14), fresh = [{ role: "user", speaker: persona, content: turn.user }, { role: "assistant", speaker: character, content: turn.reply }];
      const p = await prepareExtraction({ providerType: "ollama", providerBaseUrl: "http://127.0.0.1:11434", modelId: arg, chatId: id, characterId: "them",
        characterName: character, personaName: persona, messages: [...prev, ...fresh] }, prev.length);
      if (p.ok) p.apply(); else failed++;
      said.push(...fresh);
      if (at.includes(n + 1)) s.db.exec(`VACUUM INTO '${file(id, n + 1).replace(/'/g, "''")}'`);
    }
    console.log(`${id}: written in ${Math.round((Date.now() - t0) / 1000)} s, ${failed} failed turns`);
  }
  process.exit(0);
}

const { FableStore } = await import("../../lib/db/store.ts");
const { retrieveFactsForPrompt } = await import("../../lib/server/retrieval.ts");
const { isIdentityCoreFact } = await import("../../lib/db/predicates.ts");
for (const { id, turns, keep, changed } of stories) for (const n of at) {
  if (!existsSync(file(id, n))) continue;
  const s = new FableStore(file(id, n)), name = (x) => s.getEntity(id, x)?.name ?? x;
  const rows = s.queryAllLiveFacts(id), text = (f) => `${name(f.subjectId)} ${f.predicate} ${f.objectId ? name(f.objectId) : f.objectLiteral ?? ""}`;
  const promises = s.listAllCommitments(id, "active").map((c) => `${name(c.promisorId)} ${c.description}`);
  const talk = turns.slice(Math.max(0, n - 2), n).map((t) => `${t.user} ${t.reply}`).join(" ");
  const prompt = retrieveFactsForPrompt(s, id, "them", { limit: 20, context: talk });
  const due = keep.filter((k) => k.turn <= n), wanted = [...keep, ...changed.map((c) => ({ words: c.now_words }))];
  const count = (k, lines) => lines.filter((l) => says(l, k.words)).length;
  const kept = rows.filter((f) => isIdentityCoreFact(f.predicate));
  console.log(`${id} after ${n}: ${rows.length} facts | worth keeping: ${due.length} said, ${due.filter((k) => count(k, [...rows.map(text), ...promises])).length} written down, ${due.filter((k) => count(k, [...prompt, ...promises])).length} in the prompt`
    + ` | written more than once: ${due.filter((k) => count(k, rows.map(text)) > 1).length} | of ${rows.length} facts, ${rows.filter((f) => !wanted.some((k) => says(text(f), k.words))).length} are something else | always kept: ${kept.length}, of them something else ${kept.filter((f) => !wanted.some((k) => says(text(f), k.words))).length}`);
  if (arg === "show" && n === 45) { console.log(rows.map((f) => `   ${prompt.some((l) => l.startsWith(text(f).replace(/ [^ ]*$/, "").slice(0, 30))) ? "*" : " "} ${kept.includes(f) ? "K" : " "} ${f.importance} ${text(f)}`).join("\n")); console.log("   missing:", due.filter((k) => !count(k, [...rows.map(text), ...promises])).map((k) => k.fact)); }
  s.db.close();
}
process.exit(0);
