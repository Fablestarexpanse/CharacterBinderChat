// ─── Reading an imported chat into memory: is it as good as having played it? ──
// A far-recall story is written out as a SillyTavern chat file with the app's own
// exporter, read back with the importer, and read into memory with readChatIntoMemory
// (the button in the inspector). Then the story's questions are checked the way
// far-recall.mjs checks them: is the answer stored, and does it reach the prompt?
// Compare with the same story played live (far-recall's own numbers, printed beside).
//
//   node --import ./tests/unit/loader.mjs tests/memory-eval/read-import.mjs --db <the server's database> [--story harbour] [--every 1]
//   options: --base http://127.0.0.1:3987 (a server on a THROWAWAY database)  --context 4096  --live <a far-*.json of the live run>
//   Needs the memory model (Ollama). No chat model.

import fs from "node:fs";
import { createRequire } from "node:module";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const BASE = arg("base", "http://127.0.0.1:3987"), DB = arg("db"), EVERY = Number(arg("every", 1));
if (/:3000\b/.test(BASE)) throw new Error("that is the real app; use a throwaway server");
if (!DB) throw new Error("--db <the server's database> is needed");
const story = JSON.parse(fs.readFileSync(new URL(`./far-recall/${arg("story", "harbour")}.json`, import.meta.url), "utf8")), who = story.character;

const real = globalThis.fetch;
globalThis.fetch = (u, init) => real(String(u).startsWith("/") ? BASE + u : u, init);
const warn = console.warn; console.warn = (...a) => String(a[0]).includes("persist middleware") || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { useUiStore: ui } = await import("../../lib/store/ui.ts");
const G = await import("../../lib/chat/generation.ts");
const X = await import("../../lib/chat/chatExport.ts"), F = await import("../../lib/import/chatFile.ts");

// The story as a chat, out through the exporter and back through the importer
const t0 = Date.UTC(2026, 0, 1, 9), said = [...(story.opening ? [["assistant", story.opening]] : []), ...story.lines.flatMap((l) => [["user", l.say], ["assistant", l.reply]])];
const original = { id: "orig", name: "played", characterId: who.id, createdAt: new Date(t0).toISOString(), updatedAt: new Date(t0).toISOString(),
  messages: said.map(([role, content], i) => ({ id: `o${i}`, chatId: "orig", role, content, timestamp: new Date(t0 + i * 60_000).toISOString(), ...(role === "assistant" ? { characterId: who.id } : {}) })) };
const character = { tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01", ...who };
const ctx = { chat: original, characters: [character], imageJobs: [], userName: story.persona.name };
const parsed = F.parseSillyTavernChat(X.toSillyTavern(ctx, X.transcript(ctx, { pictures: false, clips: false })));
if ("error" in parsed) throw new Error(parsed.error);
const chat0 = { ...F.chatFromSillyTavern(parsed, F.byName(parsed.characterName, [character]).id, { providerId: "lmstudio", modelId: "none" }), settings: { contextSize: Number(arg("context", 4096)) } };
if (chat0.messages.length !== said.length || chat0.messages.some((m, i) => m.content !== said[i][1].trim())) throw new Error("the file did not come back line for line");
const id = chat0.id;
store.setState({ characters: [character], personas: [{ id: "you", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...story.persona }], activePersonaId: "you", lorebooks: [], presets: [], chats: [chat0] });
const chat = () => store.getState().chats[0];
const save = async (upserts) => { const r = await real(`${BASE}/api/state`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ upserts }) }); if (!r.ok) throw new Error(`could not save: ${r.status}`); };
{ const { characters, personas } = store.getState(); await save({ characters, personas, lorebooks: [], chats: [chat()] }); }

G.READ.every = EVERY;
const began = Date.now();
const tick = setInterval(() => { const s = ui.getState().memoryReading; if (s) process.stdout.write(`\r${s.done} of ${s.total} replies read, ${Math.round((Date.now() - began) / 1000)} s   `); }, 5000);
await G.readChatIntoMemory(id);
clearInterval(tick);
const end = ui.getState().memoryReading;
console.log(`\nread ${end.done} of ${end.total} replies, one request for every ${EVERY}, in ${Math.round((Date.now() - began) / 1000)} s${end.error ? `  STOPPED: ${end.error}` : ""}`);
await save({ chats: [chat()] });

const db = createRequire(import.meta.url)("better-sqlite3")(DB, { readonly: true });
const all = (sql) => db.prepare(sql).all(id).map((r) => Object.values(r).join(" ")).join("\n");
const stored = [all("SELECT subject_id, predicate, object_id, object_literal FROM facts WHERE chat_id = ? AND t_valid_end IS NULL"), all("SELECT title, content FROM memory_cards WHERE chat_id = ?"),
  all("SELECT description FROM commitments WHERE chat_id = ?"), all("SELECT data FROM core_memory WHERE chat_id = ?"), all("SELECT name, description FROM entities WHERE chat_id = ?")].join("\n").replace(/_/g, " ");
const n = (t) => db.prepare(`SELECT COUNT(*) FROM ${t} WHERE chat_id = ?`).pluck().get(id);
console.log(`memory: ${n("facts")} facts, ${n("memory_cards")} cards, ${n("commitments")} promises, ${n("memory_receipts")} turns saved`);
db.close();

const told = chat().messages, rows = [];
for (const [i, p] of story.probes.entries()) {
  if (p.kind === "never") continue;
  store.getState().addMessage(id, { chatId: id, role: "user", content: p.say });
  const h = (await G.assemblePrompt(id, who.id)).history, ask = new RegExp(p.ask, "i");
  const cut = h.at(-1).content.split("[End of notes. The story goes on here]");
  rows.push({ n: i, stored: ask.test(stored), inPrompt: ask.test(h[0].content + "\n" + (cut.length > 1 ? cut[0] : "")), inHistory: ask.test(h.slice(1, -1).map((x) => x.content).join("\n")) });
  store.setState({ chats: [{ ...chat(), messages: told }] });
}
const far = rows.filter((r) => !r.inHistory), c = (a, f) => `${a.filter(f).length} of ${a.length}`;
console.log(`imported and read: out of view ${far.length}; stored ${c(far, (r) => r.stored)}, in the prompt ${c(far, (r) => r.inPrompt)}`);
if (arg("live")) {
  const live = JSON.parse(fs.readFileSync(arg("live"), "utf8")).filter((r) => r.kind !== "never"), one = live.filter((r) => r.model === live[0].model && !r.inHistory);
  console.log(`played live:       out of view ${one.length}; stored ${c(one, (r) => r.stored)}, in the prompt ${c(one, (r) => r.inPrompt)}`);
}
process.exit(0);
