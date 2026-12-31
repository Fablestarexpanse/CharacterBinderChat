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
import { promptTemplate } from "@/lib/server/prompts";

// ─── Rewrite prompt ───────────────────────────────────────────────────────────

export function buildRewritePrompt(
  characterName: string,
  currentMemory: CoreMemory,
  recentMessages: Array<{ role: MessageRole; content: string; speaker?: string }>,
  userLabel = "User",
  characterAnchor = "",
  template = promptDef("memory.core-rewrite").template,
): string {
  const conversation = recentMessages
    .slice(-16)
    .map((m) => `${m.speaker ?? (m.role === "user" ? userLabel : characterName)}: ${m.content}`)
    .join("\n\n");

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
    conversation,
  });
}

// ─── Result shape ─────────────────────────────────────────────────────────────

// Optional throughout: this is parsed model output, and every consumer already
// falls back to the current document when a field is missing.
interface RewriteResult {
  persona?:          string;
  mood?:             { valence?: number; arousal?: number; dominance?: number };
  internal_thoughts?:string[] | string;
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
      persona:           said(result.persona) || current.data.persona,
      mood,
      internal_thoughts: thoughts.length ? thoughts : current.data.internal_thoughts,
      narrative_summary: said(result.narrative_summary) || current.data.narrative_summary,
    });

    return { ok: true, changed: result.persona_changed ?? false };
  } };
}
