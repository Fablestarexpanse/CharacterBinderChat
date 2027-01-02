// Does each member of a group answer with the model chosen for them?
// (lib/chat/speakerModel.ts, chat.memberModels.) The tavern story is played with one
// member on a second model; every chat request is watched for the model it asked for
// and the model that answered.
//
//   node --import ./tests/unit/loader.mjs tests/memory-eval/two-models.mjs --turns 12
//   options: --model <chat's model>  --other <the member's model>  --who <member id>
//            --base http://127.0.0.1:3987 (a server on a THROWAWAY database)  --lm http://127.0.0.1:1234
// Both models must be loaded in LM Studio, or each change of speaker reloads one.

import { STORIES } from "./rp-stories.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const BASE = arg("base", "http://127.0.0.1:3987"), MODEL = arg("model", "muse-glimmer-1.5-30b-uncensored"), OTHER = arg("other", "qwen/qwen3-1.7b");
if (/:3000\b/.test(BASE)) throw new Error("that is the real app; use a throwaway server");
const story = STORIES.tavern, turns = Math.min(Number(arg("turns", 12)), story.lines.length);
const who = arg("who", story.characters[1].id);

let calls = [];
const real = globalThis.fetch;
globalThis.fetch = async (u, init = {}) => {
  const url = String(u).startsWith("/") ? BASE + u : String(u);
  if (!url.includes("v1/chat/completions")) return real(url, init);
  const seen = { asked: JSON.parse(init.body).model, answered: null };
  calls.push(seen);
  const res = await real(url, init);
  if (!res.ok || !res.body) return res;
  const dec = new TextDecoder();
  return new Response(res.body.pipeThrough(new TransformStream({ transform(chunk, c) {
    seen.answered ??= dec.decode(chunk, { stream: true }).match(/"model":\s*"([^"]+)"/)?.[1] ?? null;
    c.enqueue(chunk);
  } })), { status: res.status, headers: res.headers });
};

const warn = console.warn; console.warn = (...a) => String(a[0]).includes("persist middleware") || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const G = await import("../../lib/chat/generation.ts");
const id = `two-${Date.now()}`, s0 = store.getState();
store.setState({
  characters: story.characters.map((c) => ({ tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", ...c })),
  personas: [{ id: "you", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...story.persona }], activePersonaId: "you", lorebooks: [], presets: [],
  providerSettings: { ...s0.providerSettings, lmstudio: { ...s0.providerSettings.lmstudio, baseUrl: arg("lm", "http://127.0.0.1:1234"), enabled: true } },
  chats: [{ id, name: "two models", characterId: story.characters[0].id, providerId: "lmstudio", modelId: MODEL, updatedAt: "2026-01-01", messages: [],
    isGroup: true, memberIds: story.characters.map((c) => c.id), settings: { contextSize: 8192 } }],
});
store.getState().setMemberModel(id, who, { providerId: "lmstudio", modelId: OTHER });
const chat = () => store.getState().chats[0];
const save = async (upserts) => { const r = await real(`${BASE}/api/state`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ upserts }) }); if (!r.ok) throw new Error(`could not save: ${r.status}`); };
{ const { characters, personas } = store.getState(); await save({ characters, personas, chats: [chat()] }); }
if (story.opening) store.getState().addMessage(id, { chatId: id, role: "assistant", content: story.opening, characterId: story.characters[0].id });

const name = (cid) => story.characters.find((c) => c.id === cid)?.name;
let right = 0, wrong = 0, none = 0; const by = {};
for (let i = 0; i < turns; i++) {
  const l = typeof story.lines[i] === "string" ? { say: story.lines[i] } : story.lines[i];
  if (!l.say || l.dial || l.onCall || l.whisper || l.text) continue;
  await save({ chats: [chat()] });
  G.flushPendingExtraction();
  for (let w = 0; w < 480 && store.getState().isExtracting; w++) await new Promise((r) => setTimeout(r, 250));
  const from = chat().messages.length; calls = [];
  store.getState().addMessage(id, { chatId: id, role: "user", content: l.say });
  const t = Date.now();
  await G.replyToLine(id);
  const m = chat().messages.slice(from).find((x) => x.role === "assistant");
  if (!m || m.error) { none++; console.log(`${i} !! no reply${m ? `: ${m.content.slice(0, 120)}` : ""}`); continue; }
  const want = m.characterId === who ? OTHER : MODEL, c = calls[0];
  const ok = c?.asked === want && (c.answered ?? want) === want;
  if (ok) right++; else wrong++;
  (by[name(m.characterId)] ??= []).push(c?.answered ?? c?.asked);
  console.log(`${String(i).padStart(2)} ${ok ? "ok" : "!!"} ${name(m.characterId).padEnd(8)} asked ${c?.asked} answered ${c?.answered} ${((Date.now() - t) / 1000).toFixed(1)}s | ${m.content.replace(/\s+/g, " ").slice(0, 110)}`);
}
console.log(`\nright model: ${right} of ${right + wrong}${none ? `, ${none} without a reply` : ""}`);
for (const [n, ms] of Object.entries(by)) console.log(`  ${n}: ${Object.entries(ms.reduce((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {})).map(([k, v]) => `${k} x${v}`).join(", ")}`);
G.flushPendingExtraction();
for (let w = 0; w < 240 && store.getState().isExtracting; w++) await new Promise((r) => setTimeout(r, 250));
process.exit(0);
