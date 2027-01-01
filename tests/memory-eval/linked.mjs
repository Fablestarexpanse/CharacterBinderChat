// ─── Linked chats: does a character remember another conversation when it is linked? ──
// Needs a server on a copy of a database where far-recall.mjs has told its stories
// (tests/memory-eval/.eval-db/far.db). For each story a NEW chat with the same character
// is started, a few lines in, and the story's questions are asked there twice: with the
// told chat linked (chat.linkedChatIds) and without. It says whether the answer was in the
// prompt and, with a chat model, whether it was given. Without the link it must be nowhere.
// It also counts the told chat's memory rows before and after: a link reads, never writes.
//
//   node --import ./tests/unit/loader.mjs tests/memory-eval/linked.mjs --db <that copy> [--stories harbour,winter] [--model <LM Studio id>]
//   options: --base http://127.0.0.1:3987 (the server on that copy)  --lm http://127.0.0.1:1234  --context 8192  --out name
//   Without --model only the prompt is built (seconds).

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const BASE = arg("base", "http://127.0.0.1:3987"), MODEL = arg("model", ""), DB = arg("db");
if (/:3000\b/.test(BASE)) throw new Error("that is the real app; use a throwaway server");
if (!DB) throw new Error("--db <the server's database> is needed");
const dir = path.resolve("tests/memory-eval/.eval-db"); fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `linked-${arg("out", MODEL ? "run" : "prompt")}.json`);

let calls = [];
const real = globalThis.fetch;
globalThis.fetch = (u, init = {}) => {
  const url = String(u).startsWith("/") ? BASE + u : String(u);
  if (url.includes("v1/chat/completions")) calls.push(JSON.parse(init.body));
  return real(url, init);
};
const warn = console.warn; console.warn = (...a) => String(a[0]).includes("persist middleware") || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const G = await import("../../lib/chat/generation.ts");
const count = (chatId) => {
  const db = createRequire(import.meta.url)("better-sqlite3")(DB, { readonly: true });
  const n = ["facts", "memory_cards", "commitments", "core_memory"].map((t) => db.prepare(`SELECT COUNT(*) FROM ${t} WHERE chat_id = ?`).pluck().get(chatId)).join("/");
  db.close(); return n;
};
const ADMITS = /never (told|said|mentioned)|(don'?t|do not|didn'?t|did not) (know|remember|recall|say|tell|mention)|not sure/i;
const state = await (await real(`${BASE}/api/state`)).json(), s0 = store.getState(), rows = [];

for (const name of arg("stories", "harbour,letters,slowburn,winter").split(",")) {
  const story = JSON.parse(fs.readFileSync(new URL(`./far-recall/${name}.json`, import.meta.url), "utf8")), who = story.character;
  const told = state.chats.filter((c) => c.id.startsWith(`far-${story.id}-`) && c.messages.length >= 100).at(-1);
  if (!told) { console.log(`${name}: no told story on that server`); continue; }
  const before = count(told.id), id = `link-${story.id}-${Date.now()}`;
  const base = [
    { id: "b1", timestamp: "2026-06-01T09:00:00.000Z", chatId: id, role: "user", content: `*Some weeks later, on an ordinary morning, I find you again.* "It's me. Have you got a minute?"` },
    { id: "b2", timestamp: "2026-06-01T09:00:30.000Z", chatId: id, role: "assistant", characterId: who.id, content: `*${who.name} looks up.* "For you, I have. Sit."` },
  ];
  const fresh = (linked) => ({ id, name: "weeks later", characterId: who.id, providerId: "lmstudio", modelId: MODEL || "none", updatedAt: "2026-06-01", messages: base, settings: { contextSize: Number(arg("context", 8192)) }, ...(linked ? { linkedChatIds: [told.id] } : {}) });
  store.setState({
    characters: [{ tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", ...who }],
    personas: [{ id: "you", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...story.persona }], activePersonaId: "you", lorebooks: [], presets: [],
    providerSettings: { ...s0.providerSettings, lmstudio: { ...s0.providerSettings.lmstudio, baseUrl: arg("lm", "http://127.0.0.1:1234"), enabled: true } },
    chats: [fresh(false), { ...told, messages: [], name: "the first story" }],
  });
  const save = await real(`${BASE}/api/state`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ upserts: { chats: [fresh(false)] } }) });
  if (!save.ok) throw new Error(`could not save the new chat: ${save.status}`);
  for (const [n, p] of story.probes.entries()) for (const linked of [false, true]) {
    store.setState({ chats: [fresh(linked), store.getState().chats[1]] });
    store.getState().addMessage(id, { chatId: id, role: "user", content: p.say }); calls = [];
    if (MODEL) await G.replyToLine(id); else calls = [{ messages: (await G.assemblePrompt(id, who.id)).history }];
    const reply = MODEL ? store.getState().chats[0].messages.at(-1).content : "", prompt = calls.at(-1).messages.map((m) => m.content).join("\n");
    const block = (prompt.split("[From Your Other Conversations]")[1] ?? "").split("\n[")[0];
    const ask = new RegExp(p.ask, "i"), never = p.kind === "never";
    rows.push({ story: story.id, n, kind: p.kind, linked, say: p.say, ask: p.ask, inPrompt: !never && ask.test(prompt), inBlock: !never && ask.test(block), blockChars: block.length,
      right: never ? ask.test(reply) || ADMITS.test(reply) : ask.test(reply), reply });
    const r = rows.at(-1);
    console.log(`${story.id.padEnd(9)} ${String(n).padStart(2)} ${p.kind.padEnd(8)} ${linked ? "linked  " : "unlinked"} ${never ? "" : `prompt ${r.inPrompt} `}${MODEL ? (r.right ? "RIGHT " : "wrong ") + reply.replace(/\s+/g, " ").slice(0, 150) : ""}`);
    fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  }
  console.log(`${story.id}: told chat's memory rows (facts/cards/promises/core) before ${before}, after ${count(told.id)}${before === count(told.id) ? "" : "  <-- CHANGED"}`);
}
const c = (a, f) => `${a.filter(f).length} of ${a.length}`;
for (const linked of [false, true]) {
  const mine = rows.filter((r) => r.linked === linked), said = mine.filter((r) => r.kind !== "never"), never = mine.filter((r) => r.kind === "never");
  console.log(`\n${linked ? "linked  " : "unlinked"}: in the prompt ${c(said, (r) => r.inPrompt)}${MODEL ? `, answered ${c(said, (r) => r.right)} (when in the prompt ${c(said.filter((r) => r.inPrompt), (r) => r.right)}); never said: ${c(never, (r) => r.right)} admitted` : ""}; block ${Math.round(mine.reduce((t, r) => t + r.blockChars, 0) / (mine.length || 1) / 3.6)} tokens a question`);
}
console.log(out);
process.exit(0);
