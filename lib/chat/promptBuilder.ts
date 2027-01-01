// ─── Prompt Builder ────────────────────────────────────────────────────────────
// Assembles the system prompt from character definition + Core Memory Block +
// retrieved facts/episodes/lore/shared language. Owned by generation.ts;
// mirrored by hand in tests/memory-eval/long-chat.mjs — keep the two in step.

import { expandMacros, formatExampleDialogue } from "@/lib/cards/tavern";
import type { Character, Persona } from "@/lib/types";
import { elsewhereBlock, type Elsewhere } from "./linkedChats";
import type { CoreMemory } from "@/lib/db/models";
import { normalizeText, topicWords } from "@/lib/text/overlap";

// ─── Token estimation ─────────────────────────────────────────────────────────

/**
 * Rough token count, for budget decisions only: about 4 plain letters a token, 2 of an
 * accented or Cyrillic word, and nearly one each for Chinese, Japanese and Korean.
 * Counted as English, a Japanese chat was four times longer than we thought, and the
 * model's server cut its start off without a word.
 */
export function estimateTokens(text: string): number {
  const wide = text.match(/[\u1100-\u11ff\u2e80-\uffef]/g)?.length ?? 0;
  const other = (text.match(/[^\x00-\x7f]/g)?.length ?? 0) - wide;
  return Math.ceil((text.length - wide - other) / 4 + other / 2 + wide * 0.9);
}

// ─── Core Memory formatter ────────────────────────────────────────────────────

/** The seven promises to show: any the conversation is about (two words in common), then as listed. */
function promisesToShow(promises: string[], recent: string): string[] {
  const said = topicWords(recent);
  const shared = (p: string) => {
    const n = [...topicWords(p)].filter((w) => said.has(w)).length;
    return n >= 2 ? n : 0;
  };
  return promises.map((p) => ({ p, n: shared(p) })).sort((a, b) => b.n - a.n).slice(0, 7).map(({ p }) => p);
}

/**
 * Feelings toward people who are here or were just named, five at most. Told about
 * anyone else, a small model brings them up whatever the scene is about.
 */
export function feelingsToShow(feelings: string[], here: string[], recent: string): string[] {
  // Not topicWords: it drops "Bo" for being short and "Will" for being a common word
  const words = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && w !== "the" && w !== "of");
  const near = new Set(words([...here, recent].join(" ")));
  return feelings.filter((f) => words(f.slice(0, f.lastIndexOf(":"))).some((w) => near.has(w))).slice(0, 5);
}

/**
 * Renders the Core Memory Block as a compact, LLM-readable text section.
 * Target budget: ~400-600 tokens.
 */
export function formatCoreMemoryBlock(cm: CoreMemory, recent = ""): string {
  const lines: string[] = [];

  // ── Mood ─────────────────────────────────────────────────────────────────
  const moodDesc = describeVAD(cm.mood.valence, cm.mood.arousal, cm.mood.dominance);
  lines.push(`[Current Mood] ${moodDesc}`);

  // ── Relationship with user ────────────────────────────────────────────────
  const rel = cm.relationship_with_user;
  const relParts: string[] = [];
  if (rel.affection  !== 50) relParts.push(`affection ${bandOf(rel.affection)}`);
  if (rel.trust      !== 50) relParts.push(`trust ${bandOf(rel.trust)}`);
  if (rel.connection !== 50) relParts.push(`connection ${bandOf(rel.connection)}`);
  if (rel.desire     !== 50) relParts.push(`desire ${bandOf(rel.desire)}`);
  if (relParts.length > 0) {
    lines.push(`[Relationship with User] ${relParts.join(", ")}`);
  }
  if (cm.relationship_note) {
    lines.push(`[Between You] ${cm.relationship_note}`);
  }

  // ── Story clock ───────────────────────────────────────────────────────────
  if (cm.story_time) {
    lines.push(`[Story Time] It is currently: ${cm.story_time}`);
  }

  // ── Active commitments ────────────────────────────────────────────────────
  if (cm.active_commitments.length > 0) {
    lines.push(`[Active Commitments]`);
    for (const c of promisesToShow(cm.active_commitments, recent)) {
      lines.push(`  - ${c}`);
    }
    // Prospective memory: with a story clock and standing promises, the
    // character should raise due ones unprompted — that's what remembering
    // a promise looks like from the other side.
    if (cm.story_time) {
      lines.push(`  If any commitment's moment is at hand or approaching, bring it up yourself, naturally.`);
    }
  }

  // ── Internal thoughts ─────────────────────────────────────────────────────
  if (cm.internal_thoughts.length > 0) {
    lines.push(`[Internal Thoughts]`);
    for (const t of cm.internal_thoughts.slice(0, 3)) {
      lines.push(`  - ${t}`);
    }
  }

  // ── Narrative summary ─────────────────────────────────────────────────────
  if (cm.narrative_summary && cm.narrative_summary !== "The story is just beginning.") {
    lines.push(`[Story So Far] ${cm.narrative_summary}`);
  }

  return lines.join("\n");
}

// ─── Main system prompt builder ───────────────────────────────────────────────

/**
 * Everything that can go into a system prompt. An options object rather than
 * positionals: the list ran to eight arguments, five of them consecutive
 * `string[]`, so transposing lore and sharedLanguage was silently type-correct.
 */
export interface SystemPromptInput {
  character?:  Character | null;
  coreMemory?: CoreMemory | null;
  /** The last lines said: picks which open promises are shown */
  recent?:     string;
  persona?:    Persona | null;
  /** Drawer 2 retrieval */
  knownFacts?: string[];
  episodes?:   string[];
  insights?:   string[];
  /** Keyword-triggered lorebook entries */
  lore?:       string[];
  /** Shared language: nicknames, running jokes */
  sharedLanguage?: string[];
  /** How they feel about others in the story */
  feelings?:   string[];
  /** From chats linked to this one (lib/chat/linkedChats.ts) */
  elsewhere?:  Elsewhere[];
  /** Standing instructions from the active preset and the global settings */
  globalPrompt?:   string;
  customPrompt?:   string;
  forbiddenWords?: string[];
}

/**
 * Builds the full system prompt injected before every LLM call.
 * Without core memory: ~200-300 tokens.
 * With core memory:    ~600-900 tokens.
 * With known facts:    +~100-200 tokens.
 */
export function buildSystemPrompt(input: SystemPromptInput): string {
  const { card, now } = buildPromptParts(input);
  return [card, now].filter(Boolean).join("\n\n");
}

/**
 * The same prompt in two halves. `card` is who they are, the same every turn; `now` is
 * what they know and feel at this moment, and the reminders. `now` is sent after the
 * history (see `withNotes`): in front of it, every new memory made a local model read
 * the whole chat again before its first word.
 */
export function buildPromptParts({
  character, coreMemory, recent, persona,
  knownFacts, episodes, insights, lore, sharedLanguage, feelings, elsewhere,
  globalPrompt, customPrompt, forbiddenWords,
}: SystemPromptInput): { card: string; now: string } {
  if (!character) return { card: "You are a helpful assistant.", now: "" };

  const steady: string[] = [];
  let sections = steady;

  // ── Identity ──────────────────────────────────────────────────────────────
  sections.push(`You are ${character.name}. Stay in character throughout the entire conversation.`);

  // ── Standing instructions ─────────────────────────────────────────────────
  // Deliberately BELOW the identity line, not above it. The "You are X" anchor
  // is what the memory and anti-confabulation behaviour was tuned around; a
  // global instruction placed above it could outrank every character at once.
  // Global comes before preset so the preset reads as a refinement of it.
  if (globalPrompt?.trim()) {
    sections.push(`[Global Instructions]\n${globalPrompt.trim()}`);
  }
  if (customPrompt?.trim()) {
    sections.push(`[Preset Instructions]\n${customPrompt.trim()}`);
  }
  // The card's own instructions, after the app-wide ones so a global rule is
  // not outranked by a downloaded card, but ahead of the character sheet.
  if (character.systemPrompt?.trim()) {
    sections.push(`[Character Instructions]\n${character.systemPrompt.trim()}`);
  }

  if (character.description) sections.push(character.description);
  if (character.personality)  sections.push(`Personality: ${character.personality}`);
  if (character.scenario)     sections.push(`Current scenario: ${character.scenario}`);
  if (character.exampleDialogue?.trim()) {
    sections.push(
      `[Example Dialogue]\nHow ${character.name} speaks. These show voice and style, not events that happened:\n` +
      formatExampleDialogue(character.exampleDialogue)
    );
  }

  // ── User Persona ──────────────────────────────────────────────────────────
  if (persona) {
    const personaLines = [`The user is roleplaying as ${persona.name}.`];
    if (persona.description.trim()) personaLines.push(`About ${persona.name}: ${persona.description.trim()}`);
    personaLines.push(`Address and refer to the user as ${persona.name}, not "user".`);
    sections.push(`[User Persona]\n${personaLines.join("\n")}`);
  }

  // ── Core Memory Block (Drawer 1) ──────────────────────────────────────────
  // Everything from here on changes as the story goes
  const passing: string[] = [];
  sections = passing;

  if (coreMemory) {
    const persona = coreMemory.persona?.trim();
    if (persona && persona !== `${character.name} is a character in this story. Their personality and backstory will emerge through conversation.`) {
      sections.push(`[Core Persona]\n${persona}`);
    }

    const memBlock = formatCoreMemoryBlock(coreMemory, recent);
    if (memBlock.trim()) {
      sections.push(memBlock);
    }
  }

  if (feelings && feelings.length > 0) {
    sections.push(`[Feelings toward Others]\n${feelings.map((f) => `  - ${f}`).join("\n")}`);
  }

  // ── Known Facts (Drawer 2 retrieval) ─────────────────────────────────────
  const facts = knownFacts?.slice(0, 20) ?? [];
  if (facts.length > 0) {
    const factLines = facts.map((f) => `  - ${f}`).join("\n");
    sections.push(`[Known Facts]\n${factLines}`);
  }

  // ── World lore (keyword-triggered lorebook entries) ──────────────────────
  if (lore && lore.length > 0) {
    sections.push(
      `[World Lore]\nEstablished facts about this world, relevant to the current scene:\n` +
      lore.map((l) => `  - ${l}`).join("\n")
    );
  }

  // ── Episodic memory: scenes remembered as events ─────────────────────────
  if (episodes && episodes.length > 0) {
    sections.push(`[Memorable Scenes]\n${episodes.map((e) => `  - ${e}`).join("\n")}`);
  }

  // ── Reflective insights: patterns the character has come to understand ───
  if (insights && insights.length > 0) {
    sections.push(`[What You Have Come To Understand]\n${insights.map((i) => `  - ${i}`).join("\n")}`);
  }

  // ── Other conversations the person linked to this one ────────────────────
  const other = elsewhereBlock(elsewhere ?? []);
  if (other) sections.push(other);

  // ── Shared language: the texture of the relationship ─────────────────────
  if (sharedLanguage && sharedLanguage.length > 0) {
    sections.push(
      `[Shared Language]\nNicknames, running jokes and little rituals between you two — use them the way old friends do, without explaining them:\n` +
      sharedLanguage.map((b) => `  - ${b}`).join("\n")
    );
  }

  // ── Instructions ──────────────────────────────────────────────────────────
  // The anti-confabulation line exists because absence of a memory otherwise
  // reads as licence to invent one — observed as a fabricated fear ("afraid of
  // cages") and an invented shared history in the long-run soaks.
  // Forbidden words ride with the instructions rather than the prompts above:
  // negative constraints are the first thing a long prompt loses, and this
  // block is last precisely because behavioural rules survive better here.
  const banned = (forbiddenWords ?? []).filter((w) => w.trim());
  // Post-history instructions go last of the card-sourced text, closest to the
  // reply — which is what the field is for.
  if (character.postHistoryInstructions?.trim()) {
    sections.push(`[Reminder]\n${character.postHistoryInstructions.trim()}`);
  }
  sections.push(
    // "Write in first person" read as "narrate your actions with I", so replies switched to
    // "*I slide onto a stool*" mid-story. What it meant: speak AS the character, in their style.
    `Speak as {{char}}: their words in their own voice, and their actions narrated the way {{char}}'s earlier messages narrate them (in the third person, *she smiles*, when that is how they are written; never switch to "I" for actions because the other person writes that way). Be immersive and emotionally consistent with your current mood and relationship state. Do not break character or refer to yourself as an AI.\n` +
    `Your memory above is what you actually know. If asked about something not in your memory or this conversation, say you don't know or don't remember — do not invent specifics such as names, events, or promises.` +
    (banned.length > 0
      ? `\nNever use these words or phrases: ${banned.join(", ")}.`
      : "")
  );

  // Cards are written with {{char}} / {{user}} placeholders; the model must see
  // names. Expanded once over everything, so lore and persona text are covered too.
  const names = { char: character.name, user: persona?.name ?? "User" };
  return { card: expandMacros(steady.join("\n\n"), names), now: expandMacros(passing.join("\n\n"), names) };
}

/**
 * What a character has said or done more than once in their last eight replies, whole
 * sentences, most used first. Models copy their own past lines until every reply is made
 * of them: 19% of a looping chat's phrases were old, and naming the worn-out lines made
 * that 2%, where repeat and frequency penalties changed nothing.
 */
export function wornOut(replies: string[]): string[] {
  const uses = new Map<string, { said: string; n: number }>();
  for (const reply of replies.slice(-8)) {
    const seen = new Set<string>();
    for (const s of reply.split(/(?<=[.!?…]["”*']*)\s+|(?<=[。！？])|\n+/)) {
      const words = normalizeText(s), said = s.replace(/^[\s*"“”]+|[\s*"“”]+$/g, "");
      // Three words, or as much in a language written without spaces
      if ((words.split(" ").length < 3 && !/[\u2e80-\uffef]{6}/.test(words)) || seen.has(words)) continue;
      seen.add(words);
      const u = uses.get(words) ?? { said, n: 0 };
      u.n++; uses.set(words, u);
    }
  }
  return [...uses.values()].filter((u) => u.n > 1).sort((a, b) => b.n - a.n).slice(0, 8).map((u) => u.said);
}

/**
 * Puts the notes in front of the newest line from the other side. Not a system message
 * of their own: several models' templates refuse one in the middle of a chat.
 */
export function withNotes<M extends { role: string; content: string }>(messages: M[], notes: string, name: string): M[] {
  const at = messages.findLastIndex((m) => m.role === "user");
  if (!notes || at < 0) return messages;
  return messages.map((m, i) => i !== at ? m : { ...m, content:
    `[Notes for ${name} alone. Nobody in the story says or hears them]\n${notes}\n[End of notes. The story goes on here]\n\n${m.content}` });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Where a 0..100 feeling sits, in words a model can use */
export function bandOf(v: number): string {
  const delta = v - 50;
  if (delta > 20)  return "high";
  if (delta > 5)   return "above avg";
  if (delta < -20) return "low";
  if (delta < -5)  return "below avg";
  return "neutral";
}

function describeVAD(valence: number, arousal: number, dominance: number): string {
  const v = valence;   // -1 to 1
  const a = arousal;   // 0 to 1
  const d = dominance; // 0 to 1

  const mood =
    v >  0.5 ? "happy"      :
    v >  0.1 ? "content"    :
    v > -0.1 ? "neutral"    :
    v > -0.5 ? "melancholy" :
               "distressed";

  const energy =
    a > 0.7 ? "highly energised" :
    a > 0.4 ? "alert"            :
    a > 0.2 ? "calm"             :
              "very calm";

  const control =
    d > 0.7 ? "assertive"  :
    d > 0.4 ? "balanced"   :
              "deferential";

  return `${mood}, ${energy}, ${control}`;
}
