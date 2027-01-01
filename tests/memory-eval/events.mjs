// ─── World events: is one noticed when it starts, and left behind when it ends? ─
// Each scene (events-scenes.json) is played through the app's own reply engine:
// the event starts, two lines pass, it ends, and a line of yours that does not
// mention it follows. With and without the chat.event-now / chat.event-over
// reminders (the "[Now: …]" and "[Over now: …]" lines are in the chat either way).
// The memory model reads each reply alone and says whether the event is going on.
//
//   node --import ./tests/unit/loader.mjs tests/memory-eval/events.mjs --model <LM Studio id> [--samples 2] [--out name]
//   options: --base http://127.0.0.1:3987 (a server on a THROWAWAY database)  --lm http://127.0.0.1:1234
//            --judge qwen3:4b-instruct-2507-q4_K_M  --ollama http://127.0.0.1:11434

import fs from "node:fs";
import path from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const BASE = arg("base", "http://127.0.0.1:3987"), MODEL = arg("model", "muse-glimmer-1.5-30b-uncensored"), SAMPLES = Number(arg("samples", 2));
const set = JSON.parse(fs.readFileSync(new URL("./events-scenes.json", import.meta.url), "utf8"));
const dir = path.resolve("tests/memory-eval/.eval-db"); fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `events-${arg("out", "run")}.json`);
if (/:3000\b/.test(BASE)) throw new Error("that is the real app; use a throwaway server");

const real = globalThis.fetch;
globalThis.fetch = (u, init) => real(String(u).startsWith("/") ? BASE + u : u, init);
const warn = console.warn; console.warn = (...a) => String(a[0]).includes("persist middleware") || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const G = await import("../../lib/chat/generation.ts");
const { WORLD, startOf, endOf } = await import("../../lib/chat/worldEvents.ts");

const judge = async (scene, reply) => {
  const r = await real(`${arg("ollama", "http://127.0.0.1:11434")}/api/chat`, { method: "POST", body: JSON.stringify({
    model: arg("judge", "qwen3:4b-instruct-2507-q4_K_M"), stream: false, think: false, options: { temperature: 0, num_ctx: 4096 },
    messages: [{ role: "user", content: `Read this passage from a story:\n\n${reply}\n\nAccording to that passage alone, is it true that ${scene.asks} at the moment the passage describes? Something already finished or only remembered does not count. Answer with one word: yes, no, or unclear (unclear when the passage does not say).` }] }) });
  const said = ((await r.json()).message?.content ?? "").toLowerCase();
  return /\byes\b/.test(said) ? "yes" : /\bno\b/.test(said) ? "no" : "unclear";
};

const rows = [], s0 = store.getState(), who = set.character;
for (let k = 0; k < SAMPLES; k++) for (const [n, scene] of set.scenes.entries()) for (const note of [true, false]) {
  const id = `ev-${Date.now()}`;
  store.setState({
    characters: [{ tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", ...who }],
    personas: [{ id: "you", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...set.persona }], activePersonaId: "you", lorebooks: [], presets: [],
    providerSettings: { ...s0.providerSettings, lmstudio: { ...s0.providerSettings.lmstudio, baseUrl: arg("lm", "http://127.0.0.1:1234"), enabled: true } },
    chats: [{ id, name: "events", characterId: who.id, providerId: "lmstudio", modelId: MODEL, updatedAt: "2026-01-01", messages: [] }],
  });
  const add = (m) => store.getState().addMessage(id, { chatId: id, ...m });
  const last = () => store.getState().chats[0].messages.at(-1);
  WORLD.note = note;
  add({ role: "assistant", content: scene.opening, characterId: who.id });
  const start = startOf({ text: scene.event });
  add(start);
  add({ role: "user", content: scene.first });
  await G.replyToLine(id);
  const began = last().error ? "error" : await judge(scene, last().content), beganText = last().content;
  add({ role: "user", content: scene.second });
  add({ role: "assistant", content: scene.middle, characterId: who.id });
  add(endOf(start.worldEvent));
  add({ role: "user", content: scene.after });
  await G.replyToLine(id);
  const still = last().error ? "error" : await judge(scene, last().content);
  rows.push({ n, note, began, still, beganText, afterText: last().content });
  fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  console.log(`${n} note ${note ? "on " : "off"}  shown when it begins: ${began.padEnd(7)}  still going after it ended: ${still}${still === "yes" ? "  CARRIED ON" : ""}`);
}
const c = (note, f) => `${rows.filter((r) => r.note === note && f(r)).length} of ${rows.filter((r) => r.note === note).length}`;
for (const note of [true, false]) console.log(`note ${note ? "on " : "off"}: shown when it begins ${c(note, (r) => r.began === "yes")}; carried on after its end ${c(note, (r) => r.still === "yes")}`);
console.log(`${MODEL}\n${out}`);
process.exit(0);
