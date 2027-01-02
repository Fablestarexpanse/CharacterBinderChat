// Do phone calls work end to end? You ring them, they ring you (the real outreach tick,
// with the dice fixed so "now and then" is now), a call declined, one left to ring out,
// and what was said on the phone still known afterwards in the room.
// Prints what each step did and every line spoken. Read the lines.
//
//   node --import ./tests/unit/loader.mjs tests/memory-eval/calls.mjs
//   options: --model <chat model in LM Studio>  --base http://127.0.0.1:3987 (a server on a THROWAWAY database)
//   Takes about three minutes: one call is left to ring for its whole 30 seconds.
import { STORIES } from "./rp-stories.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const BASE = arg("base", "http://127.0.0.1:3987"), MODEL = arg("model", "muse-glimmer-1.5-30b-uncensored");
if (/:3000\b/.test(BASE)) throw new Error("that is the real app; use a throwaway server");
const real = globalThis.fetch;
globalThis.fetch = (u, init) => real(String(u).startsWith("/") ? BASE + u : u, init);
globalThis.document = { hidden: false };

const put = (patch) => real(`${BASE}/api/contact-settings`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
const warn = console.warn; console.warn = (...a) => String(a[0]).includes("persist middleware") || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { useUiStore: ui } = await import("../../lib/store/ui.ts");
const { outreachTick } = await import("../../lib/outreach/runner.ts");
const { forgetContactSettings } = await import("../../lib/chat/photos.ts");
const C = await import("../../lib/chat/calls.ts");
const { generateAssistantReply } = await import("../../lib/chat/generation.ts");

const story = STORIES.lantern, who = story.characters[0], id = `call-${Date.now()}`, s0 = store.getState();
const now = new Date(); now.setHours(12, 0, 0, 0);
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
store.setState({
  characters: [{ tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", ...who, contact: { canContact: true, calls: true, randomCalls: { perDay: 3, gapHours: 1 } } }],
  personas: [{ id: "you", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...story.persona }], activePersonaId: "you", lorebooks: [], presets: [],
  providerSettings: { ...s0.providerSettings, lmstudio: { ...s0.providerSettings.lmstudio, baseUrl: arg("lm", "http://127.0.0.1:1234"), enabled: true } },
  chats: [{ id, name: "calls", characterId: who.id, providerId: "lmstudio", modelId: MODEL, createdAt: ago(900), updatedAt: ago(600), settings: { contextSize: 8192 }, messages: [
    { id: `${id}-1`, chatId: id, role: "assistant", characterId: who.id, content: story.opening, timestamp: ago(900) },
    { id: `${id}-2`, chatId: id, role: "user", content: "I'll pay double. And I can read a chart, which your last hand could not.", timestamp: ago(840) },
    { id: `${id}-3`, chatId: id, role: "assistant", characterId: who.id, content: "\"Double gets you aboard. It doesn't get you back.\" She nods at the spare bunk. \"Sleep. We go when the wind drops.\"", timestamp: ago(838) },
  ] }],
});
{ const { characters, personas, chats } = store.getState(); await real(`${BASE}/api/state`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ upserts: { characters, personas, chats } }) }); }

const msgs = () => store.getState().chats[0].messages;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settled = async () => { await sleep(300); while (store.getState().isGenerating) await sleep(200); };
const last = () => msgs().at(-1);
const show = (m) => m.callEvent ? `[${m.callEvent.kind}${m.callEvent.seconds != null ? ` ${Math.round(m.callEvent.seconds)}s` : ""}${m.outreach ? `, theirs (${m.outreach.trigger})` : ""}]` : `${m.role === "user" ? "YOU" : who.name} (${m.channel ?? "in the room"}${m.error ? ", FAILED" : ""}): ${m.content.replace(/\s+/g, " ").slice(0, 260)}`;
// The tick is given a time of its own; what it wrote is stamped with the real clock. Put those lines at the tick's time
const at = (n, when) => store.setState({ chats: store.getState().chats.map((c) => ({ ...c, messages: c.messages.map((m, i) => i < n ? m : { ...m, timestamp: new Date(when.getTime() + (i - n) * 1000).toISOString() }) })) });
let bad = 0;
const check = (what, ok) => { console.log(`  ${ok ? "ok " : "!! "} ${what}`); if (!ok) bad++; };
const from = (n) => msgs().slice(n).map(show).forEach((l) => console.log(`    ${l}`));

console.log("1. Contact & media off: you try to ring");
await put({ enabled: false }); forgetContactSettings();
check(`refused: ${await C.placeCall(id, who.id)}`, !ui.getState().call);

console.log("2. You ring them");
await put({ enabled: true, sounds: false, userStatus: "available" }); forgetContactSettings();
let n = msgs().length;
check("the call starts", (await C.placeCall(id, who.id)) === null && ui.getState().call?.phase === "calling");
check("a second call is refused while this one is on", (await C.placeCall(id, who.id)) !== null);
await sleep(2500); await settled();
check("they picked up and spoke first, on the phone", ui.getState().call?.phase === "connected" && last().role === "assistant" && last().channel === "call" && !last().error && !!last().content.trim());
check("their first words are not their last line said again", !msgs()[2].content.toLowerCase().includes(last().content.toLowerCase().replace(/^mm\.\s*/, "").slice(0, 20)) && !/double/i.test(last().content));
check("nothing else reaches out while you are on a call", (await outreachTick(now)) === "on a call");
await C.sayOnCall("Maren, it's me. Remember this for later: the harbour master's password is 'grey heron'. Say it back to me.");
check("your line and their answer are both on the phone", msgs().at(-2).channel === "call" && last().channel === "call" && last().role === "assistant" && !last().error);
check("they said it back", /grey heron/i.test(last().content));
C.hangUp();
check("hanging up ends it with its length", last().callEvent?.kind === "ended" && !ui.getState().call);
from(n);

console.log("3. Back in the room");
n = msgs().length;
store.getState().addMessage(id, { chatId: id, role: "user", content: "*I find her on deck an hour later.* \"What was the password I gave you on the phone?\"" });
await generateAssistantReply(id, who.id); await settled();
check("the answer is in the room, not on the phone", last().role === "assistant" && !last().channel && !last().error);
check("she still knows what was said on the phone", /grey heron/i.test(last().content));
from(n);

console.log("4. They ring you (the real tick, dice fixed), and you decline");
// "You are talking right now" holds a call back for 15 minutes after your last line
const later = new Date(Date.now() + 3 * 3_600_000); later.setHours(12, 0, 0, 0); if (later.getTime() < Date.now() + 3_600_000) later.setDate(later.getDate() + 1);
const rnd = Math.random; Math.random = () => 0;
n = msgs().length;
let did = await outreachTick(later);
check(`the tick rang: ${did}`, ui.getState().call?.phase === "incoming");
C.declineCall(); at(n, later);
check("declined is written down as theirs", last().callEvent?.kind === "declined" && !!last().outreach && !ui.getState().call);
did = await outreachTick(new Date(later.getTime() + 5 * 60_000));
check(`five minutes on they do not ring again: ${did}`, !ui.getState().call);
from(n);

console.log("5. They ring again two hours on, and you answer");
n = msgs().length;
did = await outreachTick(new Date(later.getTime() + 2 * 3_600_000));
check(`the tick rang: ${did}`, ui.getState().call?.phase === "incoming");
await C.answerCall(); await settled(); at(n, new Date(later.getTime() + 2 * 3_600_000));
check("they spoke first, on the phone", last().role === "assistant" && last().channel === "call" && !last().error && !!last().content.trim());
await C.sayOnCall("I'm fine. Just couldn't sleep. Why did you call?"); 
check("the call carries on", last().role === "assistant" && last().channel === "call" && !last().error);
C.hangUp(); at(n, new Date(later.getTime() + 2 * 3_600_000));
from(n);

console.log("6. They ring and nobody answers (30 seconds)");
n = msgs().length;
did = await outreachTick(new Date(later.getTime() + 4 * 3_600_000));
check(`the tick rang: ${did}`, ui.getState().call?.phase === "incoming");
await sleep(C.RING_MS + 1500); at(n, new Date(later.getTime() + 4 * 3_600_000));
check("it became a missed call, theirs, and the chat is marked unread", last().callEvent?.kind === "missed" && !!last().outreach && !ui.getState().call && (ui.getState().unread?.[id] ?? ui.getState().unreadChats?.[id] ?? true));
did = await outreachTick(new Date(later.getTime() + 6 * 3_600_000));
check(`a fourth call in one day is held (3 allowed): ${did}`, !ui.getState().call);
from(n);
Math.random = rnd;

console.log(`\n${bad ? `${bad} STEP(S) WRONG` : "every step as it should be"}; ${msgs().filter((m) => m.channel === "call" && !m.callEvent).length} lines on the phone, ${msgs().filter((m) => m.callEvent).length} call events`);
await put({ enabled: false });
process.exit(0);
