// Does the fact a line needs reach the prompt? The real recall code, a story of 200
// facts and 60 lines written blind (recall-story.json), a database in memory. No model.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/recall.mjs [story.json] [embed url]
// Give an embed url (LM Studio: http://127.0.0.1:1234) to also compare by meaning.
// Each line is asked with 40, 100 and 200 facts known (the needed one always among them),
// after an unrelated line, once with every fact equally important and once with mixed scores.
import { readFileSync } from "node:fs";
process.env.FABLE_DB_PATH = ":memory:";
const [file = new URL("./recall-story.json", import.meta.url), url] = process.argv.slice(2);
const { facts, questions } = JSON.parse(readFileSync(file));
const { FableStore } = await import("../../lib/db/store.ts");
const { retrieveFactsForPrompt } = await import("../../lib/server/retrieval.ts");
const { vecToBuffer } = await import("../../lib/llm/embeddings.ts");
const { isIdentityCoreFact } = await import("../../lib/db/predicates.ts");

const embed = async (input) => {
  const r = await (await fetch(`${url}/v1/embeddings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "text-embedding-nomic-embed-text-v1.5", input }) })).json();
  return r.data.map(({ embedding: v }) => { const n = Math.hypot(...v); return Float32Array.from(v, (x) => x / n); });
};
const text = (f) => `${f.subject} ${f.predicate} ${f.object}`.replace(/_/g, " ");
const before = (i) => `${questions[(i + 7) % questions.length].line} Hm. Let me think about that.`;
const context = questions.map((q, i) => `${before(i)} ${q.line}`);
const factVecs = url ? await embed(facts.map(text)) : null, askVecs = url ? await embed(context) : null;

const SCORES = [0.3, 0.5, 0.5, 0.7, 0.8, 0.9];
const kinds = [...new Set(questions.map((q) => q.kind))];
for (const spread of [false, true]) for (const size of [40, 100, 200]) for (const byMeaning of url ? [false, true] : [false]) {
  const row = {};
  for (const recall of [0, undefined]) {
    const got = Object.fromEntries(kinds.map((k) => [k, 0])); let core = 0, coreAll = 0;
    for (const [i, q] of questions.entries()) {
      const store = new FableStore(":memory:"), known = new Map();
      // The needed fact, and the others nearest to it in a fixed shuffle
      const rest = facts.filter((f) => f.n !== q.needs).sort((a, b) => ((a.n * 7919 + i * 31) % 1009) - ((b.n * 7919 + i * 31) % 1009)).slice(0, size - 1);
      const mine = [...rest, facts.find((f) => f.n === q.needs)].sort((a, b) => a.n - b.n);
      for (const id of new Set(["june", "elias", "player", ...mine.map((f) => f.subject)])) store.ensureEntity("c", id, "character", id);
      for (const f of mine) {
        const { factId } = store.assertFact("c", { subjectId: f.subject, predicate: f.predicate, objectLiteral: f.object, importance: spread ? SCORES[(f.n * 5 + 3) % 6] : 0.5 });
        known.set(f.n, factId);
        if (factVecs) store.setFactEmbedding("c", factId, vecToBuffer(factVecs[facts.indexOf(f)]));
      }
      const who = /elias/i.test(q.line) && !/june/i.test(q.line) ? "elias" : "june";
      const out = retrieveFactsForPrompt(store, "c", who, { limit: 20, context: context[i], queryEmbedding: byMeaning ? askVecs[i] : null, recall });
      const has = (f) => out.some((l) => l.includes(` ${f.predicate} `) && l.includes(f.object));
      if (has(facts.find((f) => f.n === q.needs))) got[q.kind]++;
      for (const f of mine) if ([who, "player"].includes(f.subject) && isIdentityCoreFact(f.predicate)) { coreAll++; if (has(f)) core++; }
      store.db.close();
    }
    row[recall === 0 ? "before" : "after"] = `${kinds.map((k) => `${k} ${got[k]}`).join(", ")}, all ${Object.values(got).reduce((a, b) => a + b)}/${questions.length} (family, fears, vows kept ${Math.round(100 * core / coreAll)}%)`;
  }
  console.log(`${size} facts, ${spread ? "mixed importance" : "equal importance"}, by ${byMeaning ? "meaning" : "words"}\n  before: ${row.before}\n  after:  ${row.after}`);
}
