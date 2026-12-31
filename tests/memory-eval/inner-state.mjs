// How a character's inner state holds up over a long story: the self-image, the private
// thoughts and the story so far, written turn after turn by the real memory model from a
// saved roleplay (rp-soak.mjs). Counts what grows, what repeats, and which facts survive.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/inner-state.mjs <rp-*.json> [show]
import fs from "node:fs";
process.env.FABLE_DB_PATH = ":memory:";
const { rewriteCoreMemory } = await import("../../lib/server/memoryRewriter.ts");
const { getStore } = await import("../../lib/db/index.ts");
const { topicWords } = await import("../../lib/text/overlap.ts");
const { STORIES } = await import("./rp-stories.mjs");
const [file, show] = process.argv.slice(2), rows = JSON.parse(fs.readFileSync(file, "utf8")), who = STORIES.lantern.characters[0], store = getStore();
store.ensureCoreMemory("c", who.id, who.name);
const talk = [{ role: "assistant", content: STORIES.lantern.opening }], thoughts = []; let failed = 0; const t = Date.now(), moved = new Set();
const core = () => store.getCoreMemory("c", who.id).data;
for (const r of rows) {
  talk.push({ role: "user", content: r.say, speaker: "Corin" }, { role: "assistant", content: r.reply, speaker: who.name });
  const x = await rewriteCoreMemory({ chatId: "c", characterId: who.id, characterName: who.name, personaName: "Corin", characterAnchor: `${who.description}\n${who.personality}`,
    recentMessages: talk.slice(-16), newLines: 2, selfToo: r.i % 8 === 7, providerType: "ollama", providerBaseUrl: "http://127.0.0.1:11434", modelId: process.env.MODEL ?? "qwen3:4b-instruct-2507-q4_K_M" });
  if (!x.ok) { failed++; console.log(x.error); }
  thoughts.push(core().internal_thoughts.join(" ")); moved.add(core().persona);
  if (show && r.i % 8 === 7) console.log(`--- ${r.i}\nSELF ${core().persona}\nTHINKS ${core().internal_thoughts.join(" | ")}\nSTORY ${core().narrative_summary}\n`);
}
const c = core(), said = new Set(talk.flatMap((m) => [...topicWords(m.content)]).concat([...topicWords(who.description + who.personality)]));
const loose = [...topicWords([c.persona, ...c.internal_thoughts, c.narrative_summary].join(" "))].filter((w) => !said.has(w));
const again = thoughts.slice(1).map((x, i) => { const a = topicWords(x), b = topicWords(thoughts[i]); return [...a].filter((w) => b.has(w)).length / Math.max(1, a.size); });
const facts = { sister: /sister/i, forty: /forty|40/i, shellfish: /shellfish|mussel/i, compass: /compass/i, Heron: /heron/i, wrist: /wrist/i, winter: /winter/i, signal: /signal|green light|lamp/i, "found Ilse": /ilse[^.]*(alive|fog|found|appear|return|emerge)|(alive|found|reunite)[^.]*ilse/i };
console.log(`self-image ${c.persona.length} letters, rewritten ${moved.size} times; story ${c.narrative_summary.length} letters; thoughts share ${(again.reduce((a, b) => a + b, 0) / again.length * 100).toFixed(0)}% of their words with the last ones; ${loose.length} words nobody said`);
console.log(`the story keeps ${Object.entries(facts).filter(([, r]) => r.test(c.narrative_summary)).map(([k]) => k).join(", ") || "nothing"} (${Object.values(facts).filter((r) => r.test(c.narrative_summary)).length} of ${Object.keys(facts).length}); failed ${failed}; ${((Date.now() - t) / rows.length / 1000).toFixed(1)} s a turn`);
if (show) console.log(`\nSELF ${c.persona}\nTHINKS ${c.internal_thoughts.join("\n")}\nSTORY ${c.narrative_summary}\nmood ${JSON.stringify(c.mood)}`);
process.exit(0);
