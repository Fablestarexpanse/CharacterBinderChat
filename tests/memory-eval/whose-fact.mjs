// Is a fact filed under the person it is about? Mostly somebody absent, spoken of as "he" or
// "she", which a small model gives to whoever is talking. The real extractor on the memory model.
// Set 1 was used to choose the fix; set 2 was written blind.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/whose-fact.mjs <model> [2] [show]
// Needs Ollama at 127.0.0.1:11434; a few minutes.
import { readFileSync } from "node:fs";
process.env.FABLE_DB_PATH = ":memory:";
const { prepareExtraction } = await import("../../lib/server/memoryExtractor.ts");
const { getStore } = await import("../../lib/db/index.ts");
const [model, ...rest] = process.argv.slice(2);
const { scenes } = JSON.parse(readFileSync(new URL(rest.includes("2") ? "./whose-fact-2.json" : "./whose-fact.json", import.meta.url)));
// What somebody feels, says or does about another person's trouble is about them
const TOWARD = /fear|worr|visit|told|said|says|know|ask|call|talk|want|plan|need|concern|connect|miss|offer|promis|care|heard|remember|meet|serv|bring/;
const score = { other: { scenes: 0, right: 0, "wrong person": 0, "not kept": 0 }, player: { scenes: 0, right: 0, "wrong person": 0, "not kept": 0 }, them: { scenes: 0, right: 0, "wrong person": 0, "not kept": 0 } };
let failed = 0;
const run = async (s) => {
  const messages = [...s.before, ...s.now].map(([who, content]) => ({ role: who === "user" ? "user" : "assistant", speaker: who === "user" ? s.user : s.character, content }));
  const r = await prepareExtraction({ providerType: "ollama", providerBaseUrl: "http://127.0.0.1:11434", modelId: model, chatId: s.id,
    characterId: "them", characterName: s.character, personaName: s.user, messages }, s.before.length);
  if (!r.ok) { failed++; return; }
  r.apply();
  const store = getStore(), what = new RegExp(s.what, "i"), other = s.other && new RegExp(s.other, "i");
  const about = store.db.prepare("SELECT * FROM facts WHERE chat_id = ? AND t_valid_end IS NULL").all(s.id).map((f) => ({ who: f.subject_id, line: `${f.predicate} ${f.object_id ?? f.object_literal}`.replace(/_/g, " "), predicate: f.predicate }))
    .filter((f) => what.test(f.line) && !TOWARD.test(f.predicate));
  const people = ["player", "them"];
  const right = (f) => s.who === "other" ? !people.includes(f.who) || other.test(f.line) : f.who === s.who;
  const wrong = about.filter((f) => !right(f) && people.includes(f.who)), n = score[s.who];
  n.scenes++;
  if (wrong.length) n["wrong person"]++;
  if (about.some(right)) n.right++; else if (!wrong.length) n["not kept"]++;
  if (rest.includes("show")) console.log(`${wrong.length ? "WRONG" : about.some(right) ? "ok   " : "none "} ${s.id} (${s.who}): ${about.map((f) => `${f.who} ${f.line}`).join(" | ")}`);
};
const queue = [...scenes];
await Promise.all([1, 2].map(async () => { for (let s; (s = queue.shift());) await run(s); }));
console.table(score);
console.log(`${scenes.length} scenes, ${failed} failed`);
