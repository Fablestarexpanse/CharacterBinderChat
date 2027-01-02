// Does a set time send a text, once? (contact.wakeUps, decideWakeUp, the step in
// lib/outreach/runner.ts.) A short chat, a character with a time set for this minute,
// and the real tick run at that minute, again five minutes on, and at the same time
// the next day. Prints what each tick did and the text that was written.
//
//   node --import ./tests/unit/loader.mjs tests/memory-eval/set-time.mjs
//   options: --model <chat model in LM Studio>  --base http://127.0.0.1:3987 (a server on a THROWAWAY database)
import { STORIES } from "./rp-stories.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const BASE = arg("base", "http://127.0.0.1:3987"), MODEL = arg("model", "qwen/qwen3-1.7b");
if (/:3000\b/.test(BASE)) throw new Error("that is the real app; use a throwaway server");
const real = globalThis.fetch;
globalThis.fetch = (u, init) => real(String(u).startsWith("/") ? BASE + u : u, init);
globalThis.document = { hidden: false };            // announce() asks whether the tab is showing

const put = (patch) => real(`${BASE}/api/contact-settings`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
const warn = console.warn; console.warn = (...a) => String(a[0]).includes("persist middleware") || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { outreachTick } = await import("../../lib/outreach/runner.ts");
const { forgetContactSettings } = await import("../../lib/chat/photos.ts");

const story = STORIES.lantern, who = story.characters[0], id = `wake-${Date.now()}`, s0 = store.getState();
// Noon, so quiet hours never decide it whenever this is run
const now = new Date(); now.setHours(12, 0, 0, 0);
const ago = (min) => new Date(now.getTime() - min * 60_000).toISOString();
store.setState({
  characters: [{ tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", ...who, contact: { canContact: true, wakeUps: [{ at: 12 * 60, note: "ask whether they slept, the storm was loud" }] } }],
  personas: [{ id: "you", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...story.persona }], activePersonaId: "you", lorebooks: [], presets: [],
  providerSettings: { ...s0.providerSettings, lmstudio: { ...s0.providerSettings.lmstudio, baseUrl: "http://127.0.0.1:1234", enabled: true } },
  chats: [{ id, name: "set time", characterId: who.id, providerId: "lmstudio", modelId: MODEL, createdAt: ago(900), updatedAt: ago(600), settings: { contextSize: 8192 }, messages: [
    { id: `${id}-1`, chatId: id, role: "assistant", characterId: who.id, content: story.opening, timestamp: ago(900) },
    { id: `${id}-2`, chatId: id, role: "user", content: "I'll pay double. And I can read a chart, which your last hand could not.", timestamp: ago(840) },
    { id: `${id}-3`, chatId: id, role: "assistant", characterId: who.id, content: "\"Double gets you aboard. It doesn't get you back.\" She nods at the spare bunk. \"Sleep. We go when the wind drops.\"", timestamp: ago(838) },
  ] }],
});
{ const { characters, personas, chats } = store.getState(); const r = await real(`${BASE}/api/state`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ upserts: { characters, personas, chats } }) }); if (!r.ok) throw new Error(`could not save: ${r.status}`); }

const texts = () => store.getState().chats[0].messages.filter((m) => m.outreach);
const tick = async (label, at) => { const did = await outreachTick(at); console.log(`${label}: ${did} (texts so far: ${texts().length})`); return did; };
await put({ enabled: false }); forgetContactSettings();
await tick("the master switch off", now);
await put({ enabled: true, sounds: false, userStatus: "dnd" }); forgetContactSettings();
await tick("Do not disturb", now);
await put({ userStatus: "available" }); forgetContactSettings();
await tick("before the time (11:58)", new Date(now.getTime() - 2 * 60_000));
await tick("at the time (12:00)", now);
const t = texts()[0];
console.log(t ? `  marked ${t.outreach.trigger}, channel ${t.channel}, failed: ${!!t.error}\n  reason given: ${t.outreach.reason}\n  TEXT: ${t.content}` : "  !! no text");
await tick("five minutes on (12:05)", new Date(now.getTime() + 5 * 60_000));
await tick("next day, 12:10", new Date(now.getTime() + (24 * 60 + 10) * 60_000));
console.log(`texts in all: ${texts().length} (2 expected: one each day)`);
await put({ enabled: false });
process.exit(0);
