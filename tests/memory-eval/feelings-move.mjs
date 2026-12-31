// Does what you did move how the character feels, and the right way? Labelled scenes, read by
// the real extractor on the memory model. Set 1 was used to choose the question; set 2 was
// written blind. Both have now been seen.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/feelings-move.mjs <model> [2] [show]
// Needs Ollama at 127.0.0.1:11434; about a minute.
import { readFileSync } from "node:fs";
process.env.FABLE_DB_PATH = ":memory:";
const { prepareExtraction } = await import("../../lib/server/memoryExtractor.ts");
const { getStore } = await import("../../lib/db/index.ts");
const [model, ...rest] = process.argv.slice(2);
const { scenes } = JSON.parse(readFileSync(new URL(rest.includes("2") ? "./feelings-move-2.json" : "./feelings-move.json", import.meta.url)));
const score = {}, count = (stat, key) => { (score[stat] ??= { right: 0, missed: 0, wrongWay: 0, invented: 0, still: 0 })[key]++; };
let failed = 0;
for (const s of scenes) {
  const messages = [...s.before, ...s.now].map(([who, content]) => ({ role: who === "user" ? "user" : "assistant", speaker: who === "user" ? s.user : s.character, content }));
  const r = await prepareExtraction({ providerType: "ollama", providerBaseUrl: "http://127.0.0.1:11434", modelId: model, chatId: s.id,
    characterId: "them", characterName: s.character, personaName: s.user, messages }, s.before.length);
  if (!r.ok) { failed++; continue; }
  r.apply();
  for (const stat of ["trust", "affection"]) {
    const got = Math.sign(getStore().getStat(s.id, "them", "player", stat)?.value ?? 0), want = s[stat];
    if (want === null) continue;
    count(stat, want === 0 ? (got ? "invented" : "still") : got === want ? "right" : got ? "wrongWay" : "missed");
    if (got !== want && rest.includes("show")) console.log(`${s.id}: ${stat} should be ${want}, was ${got}`);
  }
}
console.table(score);
console.log(`${scenes.length} scenes, ${failed} failed`);
