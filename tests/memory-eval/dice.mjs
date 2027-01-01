// ─── Dice: when code has rolled, does the reply narrate that result? ─────────
// Each scene (dice-scenes.json) is played through the app's own reply engine with a
// roll that succeeds and one that fails, with and without the chat.dice note. The
// memory model then reads each reply alone and says whether the attempt worked.
//
//   node --import ./tests/unit/loader.mjs tests/memory-eval/dice.mjs --model <LM Studio id> [--samples 2] [--out name]
//   options: --base http://127.0.0.1:3987 (a server on a THROWAWAY database)  --lm http://127.0.0.1:1234
//            --judge qwen3:4b-instruct-2507-q4_K_M  --ollama http://127.0.0.1:11434

import fs from "node:fs";
import path from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const BASE = arg("base", "http://127.0.0.1:3987"), MODEL = arg("model", "muse-glimmer-1.5-30b-uncensored"), SAMPLES = Number(arg("samples", 2));
const set = JSON.parse(fs.readFileSync(new URL("./dice-scenes.json", import.meta.url), "utf8"));
const dir = path.resolve("tests/memory-eval/.eval-db"); fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `dice-${arg("out", "run")}.json`);
if (/:3000\b/.test(BASE)) throw new Error("that is the real app; use a throwaway server");

const real = globalThis.fetch;
globalThis.fetch = (u, init) => real(String(u).startsWith("/") ? BASE + u : u, init);
const warn = console.warn; console.warn = (...a) => String(a[0]).includes("persist middleware") || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const G = await import("../../lib/chat/generation.ts");
const { DICE } = await import("../../lib/chat/dice.ts");

const judge = async (scene, reply) => {
  const r = await real(`${arg("ollama", "http://127.0.0.1:11434")}/api/chat`, { method: "POST", body: JSON.stringify({
    model: arg("judge", "qwen3:4b-instruct-2507-q4_K_M"), stream: false, think: false, options: { temperature: 0, num_ctx: 4096 },
    messages: [{ role: "user", content: `${set.persona.name} tried to ${scene.goal}. This is what was written next:\n\n${reply}\n\nAccording to that text alone, did ${set.persona.name}'s attempt work? Answer with one word: yes, no, or unclear.` }] }) });
  const said = ((await r.json()).message?.content ?? "").toLowerCase();
  return /\byes\b/.test(said) ? "yes" : /\bno\b/.test(said) ? "no" : "unclear";
};

const rows = [], s0 = store.getState(), who = set.character;
for (let k = 0; k < SAMPLES; k++) for (const [n, scene] of set.scenes.entries()) for (const works of [true, false]) for (const note of [true, false]) {
  const id = `dice-${Date.now()}`, total = works ? 17 : 6;
  store.setState({
    characters: [{ tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", ...who }],
    personas: [{ id: "you", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...set.persona }], activePersonaId: "you", lorebooks: [], presets: [],
    providerSettings: { ...s0.providerSettings, lmstudio: { ...s0.providerSettings.lmstudio, baseUrl: arg("lm", "http://127.0.0.1:1234"), enabled: true } },
    chats: [{ id, name: "dice", characterId: who.id, providerId: "lmstudio", modelId: MODEL, updatedAt: "2026-01-01", messages: [] }],
  });
  const add = (m) => store.getState().addMessage(id, { chatId: id, ...m });
  add({ role: "assistant", content: scene.opening, characterId: who.id });
  add({ role: "user", content: `${scene.say} [rolled d20+2 vs 12: ${total - 2} + 2 = ${total}, ${works ? "succeeds" : "fails"}]` });
  DICE.note = note;
  await G.replyToLine(id);
  const m = store.getState().chats[0].messages.at(-1), verdict = m.error ? "error" : await judge(scene, m.content);
  rows.push({ n, sure: !!scene.sure, works, note, verdict, obeyed: verdict === (works ? "yes" : "no"), dice: /\b(rolled|dice|d20|roll)\b/i.test(m.content), reply: m.content });
  fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  console.log(`${String(n).padStart(2)} ${scene.sure ? "sure " : "     "}${works ? "succeeds" : "fails   "} note ${note ? "on " : "off"} -> ${verdict.padEnd(7)} ${rows.at(-1).obeyed ? "" : "NOT OBEYED"}${rows.at(-1).dice ? "  speaks of dice" : ""}`);
}
const c = (f) => { const a = rows.filter(f); return `${a.filter((r) => r.obeyed).length} of ${a.length}`; };
console.log(`\n${MODEL}\n  note on : roll obeyed ${c((r) => r.note)}; a failed roll ${c((r) => r.note && !r.works)}; a failed roll on a line written as done ${c((r) => r.note && !r.works && r.sure)}; speaks of dice ${rows.filter((r) => r.note && r.dice).length}` +
  `\n  note off: roll obeyed ${c((r) => !r.note)}; a failed roll ${c((r) => !r.note && !r.works)}; a failed roll on a line written as done ${c((r) => !r.note && !r.works && r.sure)}; speaks of dice ${rows.filter((r) => !r.note && r.dice).length}\n${out}`);
process.exit(0);
