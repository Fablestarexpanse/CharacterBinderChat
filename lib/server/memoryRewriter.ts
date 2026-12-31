// ─── Memory Rewriter (Drawer 1 Sleep Consolidation) ──────────────────────────
// Calls a local LLM to reflect on recent events and rewrite the Core Memory
// Block — persona, mood, narrative summary, internal thoughts.
// Server-side only — the directory says so; it reaches SQLite directly.
// Called after a batch of messages.

import { getStore } from "@/lib/db";
import { callLLM, parseLLMJson, type ProviderType } from "@/lib/llm/callers";
import type { MessageRole } from "@/lib/types";
import type { CoreMemory } from "@/lib/db/models";
import { promptDef } from "@/lib/prompts/defaults";
import { renderTemplate } from "@/lib/prompts/render";
import { topicWords } from "@/lib/text/overlap";
import { promptTemplate } from "@/lib/server/prompts";

// ─── Rewrite prompt ───────────────────────────────────────────────────────────

export function buildRewritePrompt(
  characterName: string,
  currentMemory: CoreMemory,
  recentMessages: Array<{ role: MessageRole; content: string; speaker?: string }>,
  userLabel = "User",
  characterAnchor = "",
  template = promptDef("memory.core-rewrite").template,
  newLines = 2,
): string {
  const lines = recentMessages.slice(-Math.max(16, newLines))
    .map((m) => `${m.speaker ?? (m.role === "user" ? userLabel : characterName)}: ${m.content}`);
  const at = Math.max(0, lines.length - Math.max(1, newLines));

  // The anchor is the authored character definition. Without it the persona is
  // rewritten every turn with nothing tying it back to who the character IS,
  // and it slowly drifts (measured: shrank 433c → 272c over one long run).
  const anchorBlock = characterAnchor
    ? `\nWHO THIS CHARACTER FUNDAMENTALLY IS (fixed — persona may grow from this, never contradict it):\n${characterAnchor}\n`
    : "";

  return renderTemplate(template, {
    character_name:    characterName,
    character_anchor:  anchorBlock,
    persona:           currentMemory.persona,
    mood_valence:      String(currentMemory.mood.valence),
    mood_arousal:      String(currentMemory.mood.arousal),
    mood_dominance:    String(currentMemory.mood.dominance),
    narrative_summary: currentMemory.narrative_summary,
    earlier:           lines.slice(0, at).join("\n\n") || "(none)",
    conversation:      lines.slice(at).join("\n\n"),
  });
}

/** What a new character starts with (`ensureCoreMemory`): nothing to build on */
const UNWRITTEN = /is a character in this story\. Their personality|^The story is just beginning\.$/;
const sentences = (t: string) => t.split(/(?<=[.!?…]["”']?)\s+/).filter(Boolean);
/** Longer than `max` letters, notes are shortened to about half of it, once, by the model */
const ROOM = { story: 1800, self: 600 };

/**
 * Adds one line to notes that only grow. The model used to write all of them again after
 * every reply, from its own last version: a dry boat mechanic was a mystic of wind and
 * silence within ten turns, on 4,500 letters, and the first facts were gone.
 */
async function noted(opts: RewriteOptions, before: string, line: string, max: number): Promise<string> {
  const old = UNWRITTEN.test(before.trim()) ? "" : before.trim();
  const told = topicWords(old);
  // Only the sentences that were not told before, near enough
  const fresh = sentences(line).filter((s) => { const w = [...topicWords(s)]; return w.filter((x) => told.has(x)).length < w.length * 0.8; }).join(" ");
  if (!fresh) return before;
  const all = `${old} ${/[.!?…"”]$/.test(fresh) ? fresh : `${fresh}.`}`.trim();
  if (all.length <= max) return all;
  // The older two thirds are shortened; what just happened stays as it was written
  const parts = sentences(all);
  let cut = 0;
  for (let n = 0; cut < parts.length - 1 && n < all.length * 0.66; cut++) n += parts[cut].length + 1;
  const early = parts.slice(0, cut).join(" "), late = parts.slice(cut).join(" ");
  try {
    const raw = await callLLM(opts, renderTemplate(promptTemplate("memory.shorten"), { character_name: opts.characterName, notes: early, words: String(Math.round(early.length / 12)) }));
    const short = parseLLMJson<{ notes?: unknown } | null>(raw, null)?.notes;
    // Far too short is notes lost, longer is notes invented
    if (typeof short === "string" && short.length > early.length / 6 && short.length < early.length * 0.9) return `${short.trim()} ${late}`;
  } catch { /* the same */ }
  // Never without end: each thing worth keeping is also a fact of its own
  return all.length > max * 1.5 ? parts.slice(Math.ceil(parts.length / 4)).join(" ") : all;
}

// ─── Result shape ─────────────────────────────────────────────────────────────

// Optional throughout: this is parsed model output, and every consumer already
// falls back to the current document when a field is missing.
interface RewriteResult {
  persona?:          string;
  mood?:             { valence?: number; arousal?: number; dominance?: number };
  /** What the new lines add to the story */
  happened?:         string;
  internal_thoughts?:string[] | string;
  /** The whole story again: only from a prompt you edited before `happened` */
  narrative_summary?:string;
  persona_changed?:  boolean;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface RewriteOptions {
  chatId:          string;
  characterId:     string;
  characterName:   string;
  personaName?:    string;
  /** Authored character definition — the drift anchor for persona rewrites */
  characterAnchor?: string;
  recentMessages:  Array<{ role: MessageRole; content: string; speaker?: string }>;
  /** Now and then only: asked after every reply, a small model finds a turning point in a cup of tea */
  selfToo?:        boolean;
  /** How many of the last lines have not been read before (default: one exchange) */
  newLines?:       number;
  providerType:    ProviderType;
  providerBaseUrl: string;
  modelId:         string;
  apiKey?:         string;
}

export async function rewriteCoreMemory(opts: RewriteOptions) {
  const prepared = await prepareRewrite(opts);
  return prepared.ok ? prepared.apply() : prepared;
}

export async function prepareRewrite(opts: RewriteOptions) {
  const store   = getStore();
  const current = store.getCoreMemory(opts.chatId, opts.characterId);
  if (!current) {
    return { ok: false as const, changed: false, error: "No core memory found for character" };
  }

  const prompt = buildRewritePrompt(
    opts.characterName,
    current.data,
    opts.recentMessages,
    opts.personaName ?? "User",
    opts.characterAnchor ?? "",
    promptTemplate("memory.core-rewrite"),
    opts.newLines,
  );

  let rawText: string;
  try {
    rawText = await callLLM(opts, prompt);
  } catch (err) {
    return { ok: false as const, changed: false, error: String(err) };
  }

  const result = parseLLMJson<RewriteResult | null>(rawText, null);
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return { ok: false as const, changed: false, error: "LLM returned unparseable JSON" };
  }

  // Model output: a field can be any shape. An object stored as the persona once
  // stopped every later prompt for that character from being built at all.
  const said = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const raw: unknown = result.internal_thoughts;
  const thoughts = (Array.isArray(raw) ? raw : [raw]).map(said).filter(Boolean);

  const before = current.data;
  const story = said(result.happened) ? await noted(opts, before.narrative_summary, said(result.happened), ROOM.story)
    : said(result.narrative_summary) || before.narrative_summary;
  const changed = opts.selfToo !== false && result.persona_changed === true && !!said(result.persona);
  const self = changed ? await noted(opts, before.persona, said(result.persona), ROOM.self) : before.persona;

  return { ok: true as const, apply() {
    // Mood homeostasis: blend the LLM's reading with the prior instead of
    // replacing it wholesale. Wholesale replacement pinned valence at ±1.0 under
    // sustained tone and produced 0.99 → 0.00 → 1.00 whiplash at scene changes
    // (measured in the 200-exchange soak). The blend gives mood inertia in both
    // directions while still letting sustained scenes move it.
    const blend = (llm: number | undefined, prior: number, lo: number, hi: number) =>
      Math.max(lo, Math.min(hi, llm === undefined || !Number.isFinite(llm)
        ? prior
        : 0.6 * llm + 0.4 * prior));
    const mood = {
      valence:   blend(result.mood?.valence,   current.data.mood.valence,   -1, 1),
      arousal:   blend(result.mood?.arousal,   current.data.mood.arousal,    0, 1),
      dominance: blend(result.mood?.dominance, current.data.mood.dominance,  0, 1),
    };

    // While a rupture's refractory window is open, mood can't be euphoric: the
    // Tilly soak hit valence 0.99 during "cold aftermath" with trust at 28,
    // which reads as emotional amnesia. Warm scenes may still lift valence to
    // mildly positive; genuine sunshine has to wait until the wound closes.
    if (store.isRecentlyRuptured(opts.chatId, opts.characterId, "player")) {
      mood.valence = Math.min(mood.valence, 0.35);
    }

    store.patchCoreMemory(opts.chatId, opts.characterId, {
      persona:           self,
      mood,
      internal_thoughts: thoughts.length ? thoughts.slice(0, 3) : current.data.internal_thoughts,
      narrative_summary: story,
    });

    return { ok: true, changed };
  } };
}
