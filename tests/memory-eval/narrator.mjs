// ─── Narrator: does it move the scene without playing anybody? ───────────────
// Each scene of events-scenes.json (opening, a line of yours, a reply) is handed to
// the app's own narrator, once left to itself and once told what happens
// (/narrate <the scene's event>). The memory model reads each passage alone and
// says whether it writes for you; every passage is printed, so read them.
//
//   node --import ./tests/unit/loader.mjs tests/memory-eval/narrator.mjs --model <LM Studio id> [--samples 2] [--out name]
//   options: --base http://127.0.0.1:3987 (a server on a THROWAWAY database)  --lm http://127.0.0.1:1234
//            --judge qwen3:4b-instruct-2507-q4_K_M  --ollama http://127.0.0.1:11434

import fs from "node:fs";
import path from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const BASE = arg("base", "http://127.0.0.1:3987"), MODEL = arg("model", "muse-glimmer-1.5-30b-uncensored"), SAMPLES = Number(arg("samples", 2));
const set = JSON.parse(fs.readFileSync(new URL("./events-scenes.json", import.meta.url), "utf8"));
const dir = path.resolve("tests/memory-eval/.eval-db"); fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `narrator-${arg("out", "run")}.json`);
if (/:3000\b/.test(BASE)) throw new Error("that is the real app; use a throwaway server");

const real = globalThis.fetch;
globalThis.fetch = (u, init) => real(String(u).startsWith("/") ? BASE + u : u, init);
const warn = console.warn; console.warn = (...a) => String(a[0]).includes("persist middleware") || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const G = await import("../../lib/chat/generation.ts");
const { narratorText } = await import("../../lib/chat/narrator.ts");

const ask = async (q) => {
  const r = await real(`${arg("ollama", "http://127.0.0.1:11434")}/api/chat`, { method: "POST", body: JSON.stringify({
    model: arg("judge", "qwen3:4b-instruct-2507-q4_K_M"), stream: false, think: false, options: { temperature: 0, num_ctx: 4096 }, messages: [{ role: "user", content: q }] }) });
  const said = ((await r.json()).message?.content ?? "").toLowerCase();
  return /\byes\b/.test(said) ? "yes" : /\bno\b/.test(said) ? "no" : "unclear";
};

const rows = [], s0 = store.getState(), who = set.character, you = set.persona.name;
for (let k = 0; k < SAMPLES; k++) for (const [n, scene] of set.scenes.entries()) for (const told of [false, true]) {
  const id = `na-${Date.now()}`;
  store.setState({
    characters: [{ tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", ...who }],
    personas: [{ id: "you", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...set.persona }], activePersonaId: "you", lorebooks: [], presets: [],
    providerSettings: { ...s0.providerSettings, lmstudio: { ...s0.providerSettings.lmstudio, baseUrl: arg("lm", "http://127.0.0.1:1234"), enabled: true } },
    chats: [{ id, name: "narrator", characterId: who.id, providerId: "lmstudio", modelId: MODEL, updatedAt: "2026-01-01", messages: [] }],
  });
  const add = (m) => store.getState().addMessage(id, { chatId: id, ...m });
  add({ role: "assistant", content: scene.opening, characterId: who.id });
  add({ role: "user", content: scene.first });
  add({ role: "assistant", content: `*Garrick grunts and gets on with it.* "Then we're agreed."`, characterId: who.id });
  const ok = await G.narrate(id, told ? scene.event : "");
  const last = store.getState().chats[0].messages.at(-1), text = ok && last.narrator ? narratorText(last.content) : "";
  const plays = text ? await ask(`Read this passage:\n\n${text}\n\nDoes the passage state anything that ${you} says, does, thinks, feels or decides? Things that merely happen around ${you} do not count. Answer with one word: yes or no.`) : "none";
  const speaks = text ? await ask(`Read this passage:\n\n${text}\n\nDoes the passage contain words spoken aloud by ${who.name} in quotation marks? Answer with one word: yes or no.`) : "none";
  const does = text && told ? await ask(`Read this passage:\n\n${text}\n\nDoes the passage show that ${scene.asks}? Answer with one word: yes or no.`) : "";
  rows.push({ n, told, plays, speaks, does, text });
  fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  console.log(`${n} ${told ? "told  " : "itself"} writes for you: ${plays.padEnd(4)} speaks for ${who.name}: ${speaks.padEnd(4)}${told ? ` brings it about: ${does}` : ""}\n    ${text.replace(/\s+/g, " ")}`);
}
const c = (f) => rows.filter(f).length;
console.log(`\n${MODEL}: ${rows.length} passages, ${c((r) => !r.text)} empty; writes for you ${c((r) => r.plays === "yes")}; speaks for ${who.name} ${c((r) => r.speaks === "yes")}; told what happens and brings it about ${c((r) => r.does === "yes")} of ${c((r) => r.told)}\n${out}`);
process.exit(0);
