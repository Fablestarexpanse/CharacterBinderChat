// ─── Roleplay soak: the app's own reply engine on a real chat model ───────────
// Plays a written story (rp-stories.mjs) through generateAssistantReply, the memory
// routes and LM Studio, exactly as the app does, and measures what the engine does
// with the model: seconds to the first word, thinking, tokens guessed against
// tokens really read, what falls out of the window, answers to planted questions,
// repetition, and whether it speaks for you.
//
//   node --import ./tests/unit/loader.mjs tests/memory-eval/rp-soak.mjs --story lantern --turns 34 --out run1
//   options: --model <LM Studio id>  --base http://127.0.0.1:3987 (a server on a THROWAWAY database)
//            --lm http://127.0.0.1:1234  --thinking on  --context 8192
//
//   --recall 4   story recall on (lib/chat/recall.ts); "echo" is then how much of a reply is an old line shown again
//
// Needs a FableChat server: FABLE_DB_PATH=<temp>.db npx next start -p 3987. Never point it at your own.

import fs from "node:fs";
import path from "node:path";
import { STORIES } from "./rp-stories.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]?.startsWith("--") || !process.argv[i + 1] ? true : process.argv[i + 1]; };
const BASE = arg("base", "http://127.0.0.1:3987"), MODEL = arg("model", "muse-glimmer-1.5-30b-uncensored");
const story = STORIES[arg("story", "lantern")], turns = Math.min(Number(arg("turns", 99)), story.lines.length);
const dir = path.resolve("tests/memory-eval/.eval-db"); fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `rp-${arg("out", "run")}.json`);
if (/:3000\b/.test(BASE)) throw new Error("that is the real app; use a throwaway server");

// Relative addresses go to the server; the chat request is watched on its way
let calls = [];
const real = globalThis.fetch;
globalThis.fetch = async (u, init = {}) => {
  const url = String(u).startsWith("/") ? BASE + u : String(u);
  if (!url.includes("v1/chat/completions")) return real(url, init);
  const body = JSON.parse(init.body);
  const seen = { started: Date.now(), body, usage: null, firstWord: null, thought: 0 };
  calls.push(seen);
  const res = await real(url, { ...init, body: JSON.stringify({ ...body, stream_options: { include_usage: true } }) });
  if (!res.ok || !res.body) return res;
  const dec = new TextDecoder(); let buf = "";
  return new Response(res.body.pipeThrough(new TransformStream({ transform(chunk, c) {
    buf += dec.decode(chunk, { stream: true }); const rows = buf.split("\n"); buf = rows.pop();
    for (const r of rows) if (r.startsWith("data: {")) {
      const j = JSON.parse(r.slice(6)); const d = j.choices?.[0]?.delta;
      if (d?.reasoning_content) seen.thought++;
      if (d?.content) seen.firstWord ??= Date.now();
      if (j.usage) seen.usage = j.usage;
    }
    c.enqueue(chunk);
  } })), { status: res.status, headers: res.headers });
};

// The browser cache does not exist here, and says so on every token
const warn = console.warn; console.warn = (...a) => String(a[0]).includes("persist middleware") || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const G = await import("../../lib/chat/generation.ts");
if (arg("recall")) Object.assign((await import("../../lib/chat/recall.ts")).RECALL, { on: true, places: Number(arg("recall")) });
const C = await import("../../lib/chat/calls.ts");
const { useUiStore: ui } = await import("../../lib/store/ui.ts");
const { privateTo } = await import("../../lib/chat/attendance.ts");
const { estimateTokens } = await import("../../lib/chat/promptBuilder.ts");
const id = `rp-${Date.now()}`;
const s0 = store.getState();
store.setState({
  characters: story.characters.map((c) => ({ tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", ...c })),
  personas: [{ id: "you", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...story.persona }], activePersonaId: "you", lorebooks: story.lorebooks ?? [], presets: [],
  providerSettings: { ...s0.providerSettings, lmstudio: { ...s0.providerSettings.lmstudio, baseUrl: arg("lm", "http://127.0.0.1:1234"), enabled: true } },
  chats: [{ id, name: "soak", characterId: story.characters[0].id, providerId: "lmstudio", modelId: MODEL, updatedAt: "2026-01-01", messages: [],
    ...(story.characters.length > 1 ? { isGroup: true, chimeIn: !!story.chimeIn, memberIds: story.characters.map((c) => c.id) } : {}),
    ...(arg("thinking") || arg("context") ? { settings: { ...(arg("thinking") ? { thinking: arg("thinking") === "on" } : {}), ...(arg("context") ? { contextSize: Number(arg("context")) } : {}) } } : {}) }],
});
const chat = () => store.getState().chats[0];
// StateSync's part: memory refuses a turn whose lines the server has not been sent
const save = async (upserts) => {
  const r = await real(`${BASE}/api/state`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ upserts }) });
  if (!r.ok) throw new Error(`could not save the chat: ${r.status} ${(await r.text()).slice(0, 200)}`);
};
{ const { characters, personas, lorebooks } = store.getState(); await save({ characters, personas, lorebooks, chats: [chat()] }); }
// Saved as it changes, as the app does: a second reply settles the first while it is still being written
let saver; store.subscribe((n, p) => { if (n.chats !== p.chats) saver ??= setTimeout(() => { saver = undefined; void save({ chats: [chat()] }); }, 800); });
const add = (m) => store.getState().addMessage(id, { chatId: id, ...m });
if (story.lines.some((l) => l.dial)) await real(`${BASE}/api/contact-settings`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true }) });
if (story.opening) add({ role: "assistant", content: story.opening, characterId: story.characters[0].id });

const rows = [];
const words = (t) => t.toLowerCase().match(/[\p{L}']+/gu) ?? [];
const grams = (t, n = 5) => { const w = words(t); return new Set(w.slice(0, -n + 1 || undefined).map((_, i) => w.slice(i, i + n).join(" "))); };
for (let i = 0; i < turns; i++) {
  const l = typeof story.lines[i] === "string" ? { say: story.lines[i] } : story.lines[i];
  await save({ chats: [chat()] });
  G.flushPendingExtraction();
  const wait = async (busy) => { for (let w = 0; w < 480 && busy(); w++) await new Promise((r) => setTimeout(r, 250)); };
  const from = chat().messages.length;
  if (l.say && !l.onCall) add({ role: "user", content: l.say, ...(l.whisper ? { channel: "whisper", ...privateTo(l.whisper) } : l.text ? { channel: "text", ...(chat().isGroup ? privateTo(l.text) : {}) } : {}) });
  // As a person would: memory is read while they type their next line
  if (i) await wait(() => store.getState().isExtracting);
  const t = Date.now(); calls = [];
  // `dial` rings them (they speak first), `onCall` is said on the line, `hang` ends it afterwards
  if (l.dial) { const no = await C.placeCall(id, l.dial); if (no) throw new Error(no); await wait(() => ui.getState().call?.phase === "calling" || !store.getState().isGenerating && chat().messages.at(-1).callEvent); await wait(() => store.getState().isGenerating); }
  else if (l.onCall) await C.sayOnCall(l.say);
  else await G.replyToLine(id);
  // `again`: write it again at once; `late`: only after memory has read the first take
  const takes = [];
  for (let k = 0; k < (l.again ?? l.late ?? 0); k++) {
    takes.push(chat().messages.at(-1).content);
    if (l.late) { await save({ chats: [chat()] }); G.flushPendingExtraction(); await wait(() => store.getState().isExtracting); }
    calls.pop(); await G.regenerateLastReply(id);
  }
  if (l.hang) C.hangUp();
  const replies = chat().messages.slice(from).filter((m) => m.role === "assistant" && !m.callEvent);
  if (!replies.length) console.log(`${i} !! no reply`);
  if (l.two !== undefined && l.two !== replies.length > 1) console.log(`${i} !! ${replies.length} answered, expected ${l.two ? "two" : "one"}: ${l.say}`);
  for (const [k, m] of replies.entries()) {
  const c = calls.at(k - replies.length), at = chat().messages.indexOf(m);
  const before = chat().messages.slice(0, at).filter((x) => x.role === "assistant" && x.characterId === m.characterId).slice(-8).map((x) => grams(x.content));
  const mine = grams(m.content), again = [...mine].filter((g) => before.some((b) => b.has(g)));
  const cut = c?.body.messages.at(-1).content.split("[End of notes. The story goes on here]") ?? [""];
  const sys = c ? c.body.messages[0].content + (cut.length > 1 ? "\n\n" + cut[0] : "") : "";
  const row = {
    i, ...(k ? { second: true } : {}), channel: m.channel ?? "scene", takes, who: story.characters.find((x) => x.id === m.characterId)?.name, say: l.say, reply: m.content, error: m.error, cutOff: m.cutOff,
    secs: +((Date.now() - t) / 1000).toFixed(1), firstWord: c?.firstWord ? +((c.firstWord - c.started) / 1000).toFixed(1) : null, thought: c?.usage?.completion_tokens_details?.reasoning_tokens ?? c?.thought,
    read: c?.usage?.prompt_tokens, guessed: c ? c.body.messages.reduce((n, x) => n + estimateTokens(x.content) + 4, 0) : null, wrote: c?.usage?.completion_tokens,
    kept: c ? c.body.messages.length - 1 : 0, had: at, sys: sys.length, repeated: mine.size ? +(again.length / mine.size).toFixed(2) : 0, again: again.slice(0, 4),
    ...(l.ask ? { ask: l.ask.source, right: l.ask.test(m.content), inPrompt: l.ask.test(sys), inHistory: l.ask.test(c?.body.messages.slice(1, -1).map((x) => x.content).join("\n") ?? "") } : {}),
    // Written as a scene where only words can travel
    ...(m.channel === "text" || m.channel === "call" ? { narrated: /\*[^*]+\*/.test(m.content) || /^\s*[([]/.test(m.content) } : {}),
    sameTake: Math.max(0, ...takes.map((x) => { const g = grams(x); return +([...mine].filter((y) => g.has(y)).length / (mine.size || 1)).toFixed(2); })),
    ...(l.not ? { leaked: l.not.test(m.content) } : {}),
    // Their own reply, with a line or a turn of somebody else's in it
    others: story.characters.filter((x) => x.id !== m.characterId).map((x) => x.name).concat(story.persona.name).filter((n) => new RegExp(`^\\W*${n}\\W*:`, "m").test(m.content)),
    memoryError: store.getState().lastExtractionError,
  };
  // Story recall: the old lines shown, and how much of the reply is them said again
  row.recalled = (sys.split("[Said earlier in this story")[1] ?? "").split("\n\n")[0];
  const shown = grams(row.recalled); row.echo = mine.size ? +([...mine].filter((g) => shown.has(g)).length / mine.size).toFixed(2) : 0;
  rows.push({ ...row, prompt: sys });
  fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  console.log(`${String(i).padStart(2)}${k ? "+" : " "}${row.who} ${row.channel} ${row.secs}s first ${row.firstWord}s think ${row.thought} read ${row.read}/${row.guessed} kept ${row.kept}/${row.had} wrote ${row.wrote} rep ${row.repeated}` +
    (l.ask ? `  ${row.right ? "KNEW" : "MISSED"} ${row.ask} (prompt ${row.inPrompt}, history ${row.inHistory})` : "") + (row.leaked ? "  LEAKED THE SECRET" : "") + (row.narrated ? "  NARRATED" : "") + (takes.length ? `  take ${takes.length + 1}, ${row.sameTake} the same` : "") + (row.others.length ? `  wrote for ${row.others}` : "") + (row.error || row.cutOff ? `  !! ${row.cutOff ?? row.reply.slice(0, 120)}` : "") + (row.memoryError ? `  mem: ${row.memoryError.slice(0, 80)}` : ""));
  }
}
const mid = (k) => rows.map((r) => r[k]).filter((x) => x != null).sort((a, b) => a - b)[rows.length >> 1];
const asked = rows.filter((r) => r.ask);
console.log(`\nmedian: ${mid("secs")} s a reply, first word ${mid("firstWord")} s, thinking ${mid("thought")}, repeated ${mid("repeated")}; knew ${asked.filter((r) => r.right).length} of ${asked.length}; failed ${rows.filter((r) => r.error).length}, cut off ${rows.filter((r) => r.cutOff).length}` +
  `\nrepeated over a fifth: ${rows.filter((r) => r.repeated > 0.2).length} of ${rows.length}; lines in view at the end ${rows.at(-1)?.kept} of ${rows.at(-1)?.had}` +
  (arg("recall") ? `; old lines shown on ${rows.filter((r) => r.recalled).length} replies, echoed (over a tenth) in ${rows.filter((r) => r.echo > 0.1).length}` : "") + `\n${out}`);
process.exit(0);
