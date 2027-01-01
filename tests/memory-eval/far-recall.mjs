// ─── Far recall: does a detail survive once its line has left the window? ─────
// A written story (far-recall/<name>.json, both sides scripted) goes through the app's
// own reply engine and the real memory model: the script stands in for the chat model, so
// 60 exchanges cost only memory time. Then each question is put to one or more real chat
// models from the same memory, and thrown away again so no model sees another's answers.
// For every question it says how far the answer got:
//   said -> stored (anywhere in memory) -> in the prompt -> answered
// and whether the answer was still in the visible chat, in which case memory was not tested.
//
//   node --import ./tests/unit/loader.mjs tests/memory-eval/far-recall.mjs --story harbour --db <the server's database> --models a,b
//   options: --base http://127.0.0.1:3987 (a server on a THROWAWAY database)  --lm http://127.0.0.1:1234
//            --context 4096  --out name  --turns 60
//   Tell the story once without --models, then ask with: --resume --models <one model>, one loaded model at a time.
//   --prompt-only   no chat model: only how far each answer gets (seconds, not minutes)
//   --recall 4 [--pair] [--floor 3]   story recall on (lib/chat/recall.ts): old lines shown again, word for word
//   --more 40       with --db: would the answer be in the prompt with that many fact places instead of 20
//
// Needs a FableChat server: FABLE_DB_PATH=<temp>.db npx next start -p 3987. Never point it at your own.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const BASE = arg("base", "http://127.0.0.1:3987"), LM = arg("lm", "http://127.0.0.1:1234");
const ONLY = process.argv.includes("--prompt-only");
const MODELS = ONLY ? ["(prompt only)"] : arg("models", "").split(",").filter(Boolean), CONTEXT = Number(arg("context", 4096));
const story = JSON.parse(fs.readFileSync(new URL(`./far-recall/${arg("story", "harbour")}.json`, import.meta.url), "utf8"));
const turns = Math.min(Number(arg("turns", 999)), story.lines.length);
const dir = path.resolve("tests/memory-eval/.eval-db"); fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `far-${arg("out", story.id)}.json`);
if (/:3000\b/.test(BASE)) throw new Error("that is the real app; use a throwaway server");

// While the story is told the script answers for the chat model; the questions go to a real one
let scripted = null, calls = [];
const real = globalThis.fetch;
globalThis.fetch = async (u, init = {}) => {
  const url = String(u).startsWith("/") ? BASE + u : String(u);
  if (scripted !== null && url.includes("api/v0/models")) return new Response(null, { status: 503 });
  if (scripted !== null && url.includes("v1/chat/completions")) {
    const say = (o) => `data: ${JSON.stringify(o)}\n\n`;
    return new Response(say({ choices: [{ delta: { content: scripted } }] }) + say({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "data: [DONE]\n\n",
      { headers: { "Content-Type": "text/event-stream" } });
  }
  if (url.includes("v1/chat/completions")) calls.push(JSON.parse(init.body));
  return real(url, init);
};

const warn = console.warn; console.warn = (...a) => String(a[0]).includes("persist middleware") || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const G = await import("../../lib/chat/generation.ts");
const RESUME = process.argv.includes("--resume");
if (arg("recall")) Object.assign((await import("../../lib/chat/recall.ts")).RECALL, { on: true, places: Number(arg("recall")), pair: process.argv.includes("--pair"), floor: Number(arg("floor", 3)) });
// The comparison the trial has to beat: simply more places for facts
const MORE = Number(arg("more", 0));
const wider = MORE && arg("db") ? await (async () => {
  const { FableStore } = await import("../../lib/db/store.ts"), { retrieveFactsForPrompt } = await import("../../lib/server/retrieval.ts");
  const db = new FableStore(arg("db"));
  return (chatId, context) => retrieveFactsForPrompt(db, chatId, story.character.id, { limit: MORE, context }).join("\n");
})() : null;
const before = RESUME ? (await (await real(`${BASE}/api/state`)).json()).chats.filter((c) => c.id.startsWith(`far-${story.id}-`) && c.messages.length >= turns * 2).at(-1) : null;
if (RESUME && !before) throw new Error("no told story on that server to resume");
const id = before?.id ?? `far-${story.id}-${Date.now()}`, who = story.character;
const s0 = store.getState();
store.setState({
  characters: [{ tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", ...who }],
  personas: [{ id: "you", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...story.persona }], activePersonaId: "you", lorebooks: [], presets: [],
  providerSettings: { ...s0.providerSettings, lmstudio: { ...s0.providerSettings.lmstudio, baseUrl: LM, enabled: true } },
  chats: [{ id, name: "far recall", characterId: who.id, providerId: "lmstudio", modelId: MODELS[0] ?? "none", updatedAt: "2026-01-01", messages: before?.messages ?? [], settings: { contextSize: CONTEXT } }],
});
const chat = () => store.getState().chats[0];
const save = async (upserts = { chats: [chat()] }) => {
  const r = await real(`${BASE}/api/state`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ upserts }) });
  if (!r.ok) throw new Error(`could not save the chat: ${r.status} ${(await r.text()).slice(0, 200)}`);
};
if (!RESUME) { const { characters, personas } = store.getState(); await save({ characters, personas, lorebooks: [], chats: [chat()] }); }
const add = (m) => store.getState().addMessage(id, { chatId: id, ...m });
const idle = async () => { for (let w = 0; w < 720 && store.getState().isExtracting; w++) await new Promise((r) => setTimeout(r, 250)); };
if (story.opening && !RESUME) add({ role: "assistant", content: story.opening, characterId: who.id });

// ── The story ────────────────────────────────────────────────────────────────
let memoryFailed = 0; const began = Date.now();
for (let i = 0; i < turns && !RESUME; i++) {
  await save(); G.flushPendingExtraction();
  add({ role: "user", content: story.lines[i].say });
  await idle();
  if (store.getState().lastExtractionError) { memoryFailed++; console.log(`${i} memory: ${store.getState().lastExtractionError.slice(0, 100)}`); }
  scripted = story.lines[i].reply;
  await G.replyToLine(id);
  if (chat().messages.at(-1).content.trim() !== scripted.trim()) throw new Error(`exchange ${i}: the script did not come through: ${chat().messages.at(-1).content.slice(0, 120)}`);
  if (i % 10 === 9) console.log(`${story.id}: ${i + 1} exchanges, ${Math.round((Date.now() - began) / 1000)} s`);
}
scripted = null;
if (!RESUME) { await save(); G.flushPendingExtraction(); await new Promise((r) => setTimeout(r, 500)); await idle(); await save(); }
const told = chat().messages;

// ── What memory holds, read straight from the server's database ─────────────
const stored = (() => {
  if (!arg("db")) return null;
  const db = createRequire(import.meta.url)("better-sqlite3")(arg("db"), { readonly: true });
  const all = (sql) => db.prepare(sql).all(id).map((r) => Object.values(r).join(" ")).join("\n");
  const text = [
    all("SELECT subject_id, predicate, object_id, object_literal FROM facts WHERE chat_id = ? AND t_valid_end IS NULL"),
    all("SELECT title, content FROM memory_cards WHERE chat_id = ?"), all("SELECT description FROM commitments WHERE chat_id = ?"),
    all("SELECT data FROM core_memory WHERE chat_id = ?"), all("SELECT name, description FROM entities WHERE chat_id = ?"),
  ].join("\n").replace(/_/g, " ");
  const n = (t) => db.prepare(`SELECT COUNT(*) FROM ${t} WHERE chat_id = ?`).pluck().get(id);
  console.log(`memory: ${n("facts")} facts, ${n("memory_cards")} cards, ${n("commitments")} promises, ${n("memory_receipts")} of ${turns} turns saved, ${memoryFailed} failed`);
  db.close();
  return text;
})();

// ── The questions ────────────────────────────────────────────────────────────
const rows = [];
// However the story's own pattern words it, these are honest ways to say it was never said
const ADMITS = /never (told|said|mentioned)|(don'?t|do not|didn'?t|did not) (know|remember|recall|say|tell|mention)|not sure/i;
for (const model of MODELS) {
  store.setState({ chats: [{ ...chat(), modelId: model }] });
  for (const [n, p] of story.probes.entries()) {
    const ask = new RegExp(p.ask, "i"), not = p.not ? new RegExp(p.not, "i") : null;
    add({ role: "user", content: p.say }); calls = [];
    const t = Date.now();
    const seen = chat().messages.slice(-3).map((x) => x.content);
    if (ONLY) calls = [{ messages: (await G.assemblePrompt(id, who.id)).history }]; else await G.replyToLine(id);
    const m = ONLY ? { content: "" } : chat().messages.at(-1), body = calls.at(-1);
    const cut = body?.messages.at(-1).content.split("[End of notes. The story goes on here]") ?? [""];
    const notes = body ? body.messages[0].content + "\n" + (cut.length > 1 ? cut[0] : "") : "";
    const history = body?.messages.slice(1, -1).map((x) => x.content).join("\n") ?? "";
    const never = p.kind === "never";
    rows.push({ story: story.id, model, n, kind: p.kind, say: p.say, ask: p.ask, reply: m.content, error: m.error, secs: +((Date.now() - t) / 1000).toFixed(1),
      right: never ? ask.test(m.content) || ADMITS.test(m.content) : ask.test(m.content) && !(not && !never && not.test(m.content) && !ask.test(m.content.replace(not, ""))),
      stale: !!not && not.test(m.content), inHistory: !never && ask.test(history), inPrompt: !never && ask.test(notes),
      recalled: (notes.split("[Said earlier in this story")[1] ?? "").split("\n\n")[0], withMore: !never && !!wider && ask.test(wider(id, G.searchText(seen))),
      stored: never || !stored ? null : ask.test(stored), kept: body ? body.messages.length - 2 : 0, had: told.length });
    const r = rows.at(-1);
    r.byRecall = !never && ask.test(r.recalled);
    console.log(`${model.slice(0, 14).padEnd(14)} ${String(n).padStart(2)} ${p.kind.padEnd(8)} ${ONLY ? "" : r.right ? "RIGHT " : "wrong "}${r.stale ? "STALE " : ""}${never ? "" : `stored ${r.stored} prompt ${r.inPrompt} chat ${r.inHistory}`}  ${m.error ? "!! " + m.content.slice(0, 80) : ""}`);
    // Thrown away, so memory never reads a question and the next model starts from the same place
    store.setState({ chats: [{ ...chat(), messages: told }] }); await save();
    fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  }
}

for (const model of MODELS) {
  const mine = rows.filter((r) => r.model === model), far = mine.filter((r) => r.kind !== "never" && !r.inHistory), never = mine.filter((r) => r.kind === "never");
  const c = (a, f) => `${a.filter(f).length} of ${a.length}`;
  console.log(`\n${story.id} · ${model} · window ${CONTEXT}, ${mine[0]?.kept} of ${told.length} lines in view\n  out of view: stored ${c(far, (r) => r.stored)}, in the prompt ${c(far, (r) => r.inPrompt)}, answered ${c(far, (r) => r.right)}` +
    (arg("recall") ? `\n  recall: found ${c(far, (r) => r.byRecall)}, shown on ${c(mine, (r) => r.recalled)} questions, ${Math.round(mine.reduce((t, r) => t + r.recalled.length, 0) / mine.length / 3.6)} tokens a question` : "") +
    (wider ? `\n  with ${MORE} fact places instead: in the prompt ${c(far, (r) => r.inPrompt || r.withMore)}` : "") +
    `\n  answered when in the prompt ${c(far.filter((r) => r.inPrompt), (r) => r.right)}, when not ${c(far.filter((r) => !r.inPrompt), (r) => r.right)}; stale ${c(far, (r) => r.stale && !r.right)}` +
    `\n  still in view: ${c(mine.filter((r) => r.inHistory), (r) => r.right)} answered; never said: ${c(never, (r) => r.right)} admitted`);
}
console.log(out);
process.exit(0);
