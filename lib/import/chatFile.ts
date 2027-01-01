// ─── Chats and presets from other apps ───────────────────────────────────────
// Reads a SillyTavern chat (.jsonl), FableChat's own chat export ("fablechat-chat")
// and a SillyTavern preset into this app's shapes. Pure: files from outside are
// untrusted, so sizes and counts are capped, only text is kept (no pictures, no
// scripts), and whatever is left out is counted and said, never dropped in silence.
// The store write is in applyCards.ts.

import type { Chat, GenerationParams, Message, Preset } from "@/lib/types";

export const CHAT_CAPS = { bytes: 30_000_000, lines: 20_000, chars: 100_000 };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v : "");
const key = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

export interface Person { id: string; name: string }
/** The one in the Library with this name; undefined when nobody, or more than one, has it */
export function byName<T extends Person>(name: string, people: T[]): T | undefined {
  const same = people.filter((p) => key(p.name) === key(name));
  return same.length === 1 ? same[0] : undefined;
}

// ── SillyTavern chat ─────────────────────────────────────────────────────────

/** SillyTavern writes "2024-05-01@14h32m10s", "May 1, 2024 2:32pm", ISO, or a number */
export function readDate(v: unknown): number | null {
  if (typeof v === "number" && v > 0) return v < 1e11 ? v * 1000 : v;
  const s = text(v).trim();
  if (!s) return null;
  const st = /^(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m\s*(\d{1,2})s/.exec(s);
  if (st) return new Date(+st[1], +st[2] - 1, +st[3], +st[4], +st[5], +st[6]).getTime();
  const t = Date.parse(s.replace(/(\d)(am|pm)$/i, "$1 $2"));
  return Number.isFinite(t) ? t : null;
}

export interface ParsedLine { isUser: boolean; name: string; text: string; time: number | null }
export interface ParsedChat { from: "sillytavern"; userName: string; characterName: string; lines: ParsedLine[]; skipped: number }

/** Is this text a SillyTavern chat file? Its first line is a header naming the two. */
export function isSillyTavernChat(content: string): boolean {
  try {
    const first = JSON.parse(content.slice(0, content.indexOf("\n") < 0 ? undefined : content.indexOf("\n")));
    return isObj(first) && ("chat_metadata" in first || "character_name" in first || "user_name" in first);
  } catch { return false; }
}

export function parseSillyTavernChat(content: string): ParsedChat | { error: string } {
  if (content.length > CHAT_CAPS.bytes) return { error: "the file is larger than 30 MB." };
  const rows = content.split(/\r?\n/).filter((l) => l.trim());
  if (rows.length - 1 > CHAT_CAPS.lines) return { error: `it has more than ${CHAT_CAPS.lines.toLocaleString("en")} lines.` };
  let header: Obj;
  try { const h = JSON.parse(rows[0] ?? ""); if (!isObj(h)) throw 0; header = h; } catch { return { error: "its first line is not a SillyTavern chat header." }; }
  const lines: ParsedLine[] = [];
  let skipped = 0;
  for (const row of rows.slice(1)) {
    let m: unknown;
    try { m = JSON.parse(row); } catch { skipped++; continue; }
    // `mes` is the reply that was chosen: the other swipes stay behind
    const said = isObj(m) ? text(m.mes).trim() : "";
    if (!isObj(m) || !said || m.is_system === true) { skipped++; continue; }
    lines.push({ isUser: m.is_user === true, name: text(m.name).trim(), text: said.slice(0, CHAT_CAPS.chars), time: readDate(m.send_date) });
  }
  if (!lines.length) return { error: "it has no messages." };
  const speakers = [...new Set(lines.filter((l) => !l.isUser).map((l) => key(l.name)).filter(Boolean))];
  if (speakers.length > 1) return { error: "it is a group chat (more than one character speaks). Group chats from SillyTavern are not read yet." };
  const characterName = text(header.character_name).trim() || lines.find((l) => !l.isUser)?.name || "";
  if (!characterName) return { error: "it does not say which character it is with." };
  return { from: "sillytavern", userName: text(header.user_name).trim() || lines.find((l) => l.isUser)?.name || "You", characterName, lines, skipped };
}

const newId = (rand = Math.random) => `chat-${Date.now()}-${Math.floor(rand() * 1e6).toString(36)}`;
/** Times that never go backwards: memory and export read lines in order of time as well as place */
function stamps(times: Array<number | null>, now: number): string[] {
  let last = (times.find((t) => t !== null) ?? now - times.length * 60_000) - 1000;
  return times.map((t) => { last = Math.max(last + 1000, t ?? 0); return new Date(last).toISOString(); });
}

/** A SillyTavern chat as a chat with a character from the Library */
export function chatFromSillyTavern(p: ParsedChat, characterId: string, model: Pick<Chat, "providerId" | "modelId">, now = Date.now()): Chat {
  const id = newId(), at = stamps(p.lines.map((l) => l.time), now);
  const messages: Message[] = p.lines.map((l, i) => ({
    id: `msg-${id}-${i}`, chatId: id, role: l.isUser ? "user" : "assistant", content: l.text, timestamp: at[i], ...(l.isUser ? {} : { characterId }),
  }));
  return { id, name: `${p.characterName} (from SillyTavern)`, characterId, messages, createdAt: at[0], updatedAt: new Date(now).toISOString(), contextUsed: 0, contextMax: 8192, ...model, imported: { from: "sillytavern" } };
}

// ── FableChat's own export ───────────────────────────────────────────────────

export const isFableChat = (json: unknown): json is Obj => isObj(json) && json.format === "fablechat-chat" && isObj(json.chat);

/**
 * Our export read back in as a NEW chat: its lines and who said them. Pictures, clips,
 * voice and calls are not in the file's text and are left out; memory is not read back
 * either (it is rebuilt with "Read this chat into memory").
 */
export function chatFromFable(json: Obj, library: Person[], model: Pick<Chat, "providerId" | "modelId">, now = Date.now()):
  { chat: Chat; skipped: number } | { error: string } {
  const src = json.chat as Obj, names = isObj(json.characters) ? json.characters : {};
  const rows = Array.isArray(src.messages) ? src.messages : [];
  if (rows.length > CHAT_CAPS.lines) return { error: `it has more than ${CHAT_CAPS.lines.toLocaleString("en")} lines.` };
  // Whoever is in the file is found here by id, else by name
  const map = new Map<string, string>(), missing: string[] = [];
  for (const [oldId, n] of Object.entries(names)) {
    const here = library.find((c) => c.id === oldId && key(c.name) === key(text(n))) ?? byName(text(n), library);
    if (here) map.set(oldId, here.id); else missing.push(text(n) || oldId);
  }
  if (missing.length) return { error: `${missing.join(", ")} ${missing.length > 1 ? "are" : "is"} not in your Library (or the name is there twice). Import and save the character first, then drop the chat again.` };
  const members = (Array.isArray(src.memberIds) ? src.memberIds : []).map((m) => map.get(text(m))).filter((m): m is string => !!m);
  const characterId = map.get(text(src.characterId)) ?? members[0];
  if (!characterId) return { error: "it does not say which character it is with." };
  const id = newId(), kept: Obj[] = [];
  let skipped = 0;
  for (const m of rows) {
    const ok = isObj(m) && (m.role === "user" || m.role === "assistant") && text(m.content).trim() && !m.error && !m.imageJobId && !m.comic && !m.callEvent
      && (m.role === "user" || map.has(text(m.characterId)) || !m.characterId);
    if (ok) kept.push(m as Obj); else skipped++;
  }
  if (!kept.length) return { error: "it has no messages." };
  const at = stamps(kept.map((m) => readDate(m.timestamp)), now);
  const channels = new Set(["text", "call", "whisper"]);
  const messages: Message[] = kept.map((m, i) => {
    const att = isObj(m.attendance) && Array.isArray(m.attendance.memberIds)
      ? { memberIds: m.attendance.memberIds.map((x) => map.get(text(x))).filter((x): x is string => !!x), personaId: null } : undefined;
    return {
      id: `msg-${id}-${i}`, chatId: id, role: m.role as Message["role"], content: text(m.content).slice(0, CHAT_CAPS.chars), timestamp: at[i],
      ...(m.role === "assistant" ? { characterId: map.get(text(m.characterId)) ?? characterId } : {}),
      ...(channels.has(text(m.channel)) ? { channel: m.channel as Message["channel"] } : {}),
      ...(att ? { attendance: att } : {}),
      ...(m.narrator === true ? { narrator: true as const } : {}),
    };
  });
  const chat: Chat = {
    id, name: `${text(src.name).slice(0, 120) || "Chat"} (imported)`, characterId, ...(members.length >= 2 ? { memberIds: members } : {}),
    messages, createdAt: at[0], updatedAt: new Date(now).toISOString(), contextUsed: 0, contextMax: 8192, ...model,
    ...(text(src.scenarioText) ? { scenarioText: text(src.scenarioText).slice(0, 20_000) } : {}),
    imported: { from: "fablechat" },
  };
  return { chat, skipped };
}

// ── SillyTavern preset ───────────────────────────────────────────────────────

/** Our setting ← the names SillyTavern's text- and chat-completion presets use, with the range we accept */
const PARAMS: Array<[keyof GenerationParams, string[], number, number]> = [
  ["temperature", ["temperature", "temp"], 0, 5],
  ["topP", ["top_p"], 0, 1],
  ["topK", ["top_k"], 0, 1000],
  ["repetitionPenalty", ["repetition_penalty", "rep_pen"], 0, 3],
  ["frequencyPenalty", ["frequency_penalty", "freq_pen"], -2, 2],
  ["presencePenalty", ["presence_penalty", "presence_pen"], -2, 2],
  ["maxTokens", ["openai_max_tokens", "genamt", "max_tokens", "max_length_tokens"], 16, 32_768],
  ["contextSize", ["openai_max_context", "max_context", "max_length"], 512, 2_000_000],
];
const USED = new Set([...PARAMS.flatMap((p) => p[1]), "prompts", "assistant_prefill", "name", "preset_name"]);

/** A settings file, not a card: it has a temperature and at least one more sampler or limit we know */
export function isSillyTavernPreset(json: unknown): json is Obj {
  if (!isObj(json) || "spec" in json || "data" in json || "entries" in json || "first_mes" in json || "format" in json) return false;
  const has = (names: string[]) => names.some((n) => typeof json[n] === "number");
  return has(PARAMS[0][1]) && PARAMS.slice(1).filter((p) => has(p[1])).length >= 1;
}

export interface ReadPreset { preset: Pick<Preset, "name" | "params" | "customPrompt" | "prefill">; leftOut: string[] }

/** The settings this app also has. Everything else in the file is named in `leftOut`. */
export function presetFromSillyTavern(json: Obj, fileName: string): ReadPreset {
  const params: Partial<GenerationParams> = {}, used = new Set<string>();
  for (const [ours, names, min, max] of PARAMS) {
    const n = names.find((x) => typeof json[x] === "number" && Number.isFinite(json[x] as number));
    if (!n) continue;
    used.add(n);
    const v = json[n] as number;
    // top_k 0 and a penalty of 1 mean "off" there: leave ours unset
    if ((ours === "topK" && v === 0) || (ours === "repetitionPenalty" && v === 1)) continue;
    (params as Record<string, number>)[ours] = Math.min(max, Math.max(min, ours === "maxTokens" || ours === "contextSize" || ours === "topK" ? Math.round(v) : v));
  }
  // Chat-completion presets keep their instructions as a list; "main" is the one every prompt starts with
  const main = (Array.isArray(json.prompts) ? json.prompts : []).find((p) => isObj(p) && p.identifier === "main" && p.enabled !== false);
  const customPrompt = isObj(main) ? text(main.content).trim().slice(0, 8000) : "";
  const prefill = text(json.assistant_prefill).trim().slice(0, 500);
  const leftOut = Object.keys(json).filter((k) => !USED.has(k) && !used.has(k)).sort();
  const others = (Array.isArray(json.prompts) ? json.prompts : []).filter((p) => isObj(p) && p.identifier !== "main" && text(p.content).trim()).length;
  if (others) leftOut.unshift(`${others} more prompt${others > 1 ? "s" : ""} in its list`);
  const name = (text(json.name) || text(json.preset_name) || fileName.replace(/\.[^.]+$/, "")).trim().slice(0, 80) || "Imported preset";
  return { preset: { name, params, ...(customPrompt ? { customPrompt } : {}), ...(prefill ? { prefill } : {}) }, leftOut };
}
