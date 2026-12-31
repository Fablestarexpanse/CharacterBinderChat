// ─── Write with AI: the pure half ─────────────────────────────────────────────
// What the character writer accepts back from a model (/api/cards/write), and how
// "Sort with AI" keeps your words: the text is cut into numbered pieces, the model
// only says which field each number belongs in, and the fields are put together
// here from the original pieces. So a sort can misplace a sentence but never drop,
// reword or invent one. Field names are the card format's, as in textParser.ts, so
// the same review list and the same apply step take a parse, a sort or a draft.

import type { CardField } from "./textParser";

/** The fields the AI may write */
export const WRITE_FIELDS = ["description", "personality", "scenario", "first_mes", "mes_example"] as const;
export type WriteField = (typeof WRITE_FIELDS)[number];
export const isWriteField = (v: unknown): v is WriteField => (WRITE_FIELDS as readonly unknown[]).includes(v);

export interface WrittenFields { fields: Partial<Record<CardField, string>>; tags: string[] }

/** Every field, with what it is for: the {{field_guide}} of the one-field prompt */
export const FIELD_GUIDE: Record<WriteField, string> = {
  description: "Who they are: age, looks, background, what they do, what they want and what they hide. Two or three short paragraphs in the third person.",
  personality: "How they behave: traits shown through habits, contradictions, likes, dislikes and what sets them off. One paragraph.",
  scenario: "Where things stand when the story opens: the place, the moment and why the two of them meet. Two or three sentences.",
  first_mes: "The character's opening message, in their own voice: what they do goes between *asterisks*, what they say stays outside them. It ends on something the other person can answer, and never says what the other person does, thinks or says.",
  mes_example: "Two short exchanges that show how the character talks, on two different subjects. Here \"text\" is a list: [{\"user\": \"what the other person says\", \"reply\": \"what the character does and says back\"}, …]. When it already holds exchanges, keep them all, improved.",
};

const MAX_FIELD = 8000;

/** A model's value as text: small models answer a paragraph as a list, or a trait table */
function asText(v: unknown): string {
  if (typeof v === "string") return v.replace(/\r\n/g, "\n").trim().slice(0, MAX_FIELD);
  if (Array.isArray(v)) return v.map(asText).filter(Boolean).join("\n").slice(0, MAX_FIELD);
  if (v && typeof v === "object") return Object.entries(v).map(([k, x]) => { const t = asText(x); return t && `${k}: ${t}`; }).filter(Boolean).join("\n").slice(0, MAX_FIELD);
  return "";
}

const START = /<\s*start\s*>/i;

/** [{ user, reply }] as the card format writes it; anything else is left as it came */
function exchanges(v: unknown): unknown {
  if (!Array.isArray(v)) return v;
  const said = (x: unknown) => asText(x).replace(/^\s*(?:\{\{(?:user|char)\}\}|user|reply)\s*:\s*/i, "");
  const pairs = v.filter((x): x is { user?: unknown; reply: unknown } => !!x && typeof x === "object" && !!said((x as { reply?: unknown }).reply));
  if (!pairs.length) return v;
  return pairs.map((p) => ["<START>", said(p.user) && `{{user}}: ${said(p.user)}`, `{{char}}: ${said(p.reply)}`].filter(Boolean).join("\n")).join("\n");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * One field's text, cleaned for that field ("" when there is nothing usable). Example
 * exchanges get the card format's marks: <START> on a line of its own, and {{char}}
 * where the model wrote the character's name as the speaker. Asked for as a list of
 * { user, reply }, because small models lose track of who is speaking in one string.
 */
export function cleanField(field: WriteField, v: unknown, name = ""): string {
  if (field !== "mes_example") return asText(v);
  const text = asText(exchanges(v)).replace(/<\s*\/\s*start\s*>/gi, "");
  if (!text) return "";
  const names = [name.trim(), name.trim().split(/\s+/)[0]].filter(Boolean).map(escape);
  const spoken = names.length ? text.replace(new RegExp(`^([ \\t]*(?:<\\s*start\\s*>)?[ \\t]*)(?:${names.join("|")})[ \\t]*:`, "gim"), "$1{{char}}:") : text;
  const marked = spoken.replace(/\s*<\s*start\s*>\s*/gi, "\n<START>\n").trim();
  return START.test(marked) ? marked : `<START>\n${marked}`;
}

const cleanTags = (v: unknown): string[] => {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  const tags = raw.filter((t): t is string => typeof t === "string").map((t) => t.trim().replace(/^#/, "").toLowerCase()).filter((t) => t && t.length <= 40);
  return [...new Set(tags)].slice(0, 12);
};

/** A whole drafted character, or null when the answer holds nothing to use */
export function cleanDraft(raw: unknown): WrittenFields | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const fields: WrittenFields["fields"] = {};
  let name = typeof r.name === "string" ? r.name.replace(/\s+/g, " ").trim().slice(0, 100) : "";
  // Small models sometimes answer a name in lower case
  if (name === name.toLowerCase()) name = name.replace(/(^|[\s-])\p{Ll}/gu, (m) => m.toUpperCase());
  for (const f of WRITE_FIELDS) { const t = cleanField(f, r[f], name); if (t) fields[f] = t; }
  if (!Object.keys(fields).length) return null;
  if (name) fields.name = name;
  return { fields, tags: cleanTags(r.tags) };
}

// ── The shape asked for ──────────────────────────────────────────────────────
// Sent to Ollama and LM Studio, which then cannot leave a field out; OpenRouter gets the shape
// from the prompt alone, so everything above still has to cope with a bad answer.

const TEXT = { type: "string" };
const listOf = (items: object) => ({ type: "array", items });
const shape = (properties: Record<string, object>) => ({ type: "object", properties, required: Object.keys(properties) });
const EXCHANGES = listOf(shape({ user: TEXT, reply: TEXT }));

export const DRAFT_SCHEMA = shape({ name: TEXT, description: TEXT, personality: TEXT, scenario: TEXT, first_mes: TEXT, mes_example: EXCHANGES, tags: listOf(TEXT) });
export const fieldSchema = (field: WriteField) => shape({ text: field === "mes_example" ? EXCHANGES : TEXT });
export const SORT_SCHEMA = shape({ name: TEXT, ...Object.fromEntries(WRITE_FIELDS.map((f) => [f, listOf({ type: "integer" })])), tags: listOf(TEXT) });

// ── Sorting ──────────────────────────────────────────────────────────────────

export interface Piece { text: string; line: number }

/** The most pieces a sort asks about at once: more than this and a small model loses count */
export const MAX_PIECES = 120;

/** Lines, and the sentences of a long line, in order. Nothing but blank space is lost. */
export function splitPieces(text: string): Piece[] {
  const out: Piece[] = [];
  text.replace(/\r\n/g, "\n").split("\n").forEach((raw, line) => {
    const t = raw.trim();
    if (!t) return;
    const parts = t.length > 160 ? t.split(/(?<=[.!?]["”*)]*)\s+(?=["“*(A-Z])/) : [t];
    for (const p of parts) out.push({ text: p, line });
  });
  return out;
}

export const numberPieces = (pieces: Piece[]) => pieces.map((p, i) => `${i + 1}. ${p.text}`).join("\n");

/**
 * The fields, rebuilt from the original pieces. A piece nobody claimed goes to the
 * description; one claimed twice stays with the first field that claimed it. Null
 * when the model placed nothing at all, which is a failed sort and not an answer.
 */
export function assembleSort(raw: unknown, pieces: Piece[]): (WrittenFields & { unplaced: number }) | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const place = new Map<number, WriteField>();
  for (const f of WRITE_FIELDS) for (const n of Array.isArray(r[f]) ? r[f] as unknown[] : []) {
    const i = Number(n) - 1;
    if (Number.isInteger(i) && pieces[i] && !place.has(i)) place.set(i, f);
  }
  if (!place.size) return null;
  const fields: WrittenFields["fields"] = {};
  const last: Partial<Record<WriteField, number>> = {};
  pieces.forEach((p, i) => {
    const f = place.get(i) ?? "description";
    const had = fields[f];
    fields[f] = had === undefined ? p.text : `${had}${last[f] === p.line ? " " : "\n"}${p.text}`;
    last[f] = p.line;
  });
  // A name is only taken when the text says it
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 100) : "";
  if (name && pieces.some((p) => p.text.toLowerCase().includes(name.toLowerCase()))) fields.name = name;
  return { fields, tags: cleanTags(r.tags), unplaced: pieces.length - place.size };
}
