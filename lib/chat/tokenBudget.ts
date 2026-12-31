// ─── Token Budget Calculator ──────────────────────────────────────────────────
// Determines how many tokens remain for Drawer 2 retrieval after the fixed
// components (system prompt + core memory + chat history) are allocated.

import { estimateTokens } from "./promptBuilder";
import type { ProviderId } from "@/lib/types";

/** Approximate model context sizes by ID patterns */
const MODEL_CONTEXT_MAP: Array<{ pattern: RegExp; tokens: number }> = [
  { pattern: /128k|128000/i,           tokens: 128_000 },
  { pattern: /32k|32000/i,             tokens:  32_000 },
  { pattern: /claude-3/i,              tokens: 200_000 },
  { pattern: /gpt-4o/i,               tokens: 128_000 },
  { pattern: /gpt-4/i,                tokens:   8_192 },
  { pattern: /llama3\.[12]/i,         tokens:  32_000 },
  { pattern: /mistral/i,              tokens:  32_000 },
  { pattern: /gemini-flash/i,         tokens:  32_000 },
];

const CONTEXT_DEFAULT = 8_192; // conservative

/**
 * The context size to fit a chat into. LM Studio's window is fixed when the model loads, so
 * a preset can only ask for less than it. Otherwise: the preset's own, else what the provider says
 * the model takes, else a guess from its name. Ollama is told the size with every request
 * (num_ctx) and sets the memory aside for it, so there it is the default unless you
 * choose more. Untold, Ollama used its own smaller size and dropped the start of the prompt.
 */
export function contextSizeFor(providerId: ProviderId, modelId: string, chosen?: number, known?: number): number {
  if (providerId === "lmstudio" && known) return chosen && chosen > 0 ? Math.min(chosen, known) : known;
  if (chosen && chosen > 0) return chosen;
  if (known) return known;
  if (providerId === "ollama") return CONTEXT_DEFAULT;
  return MODEL_CONTEXT_MAP.find((e) => e.pattern.test(modelId))?.tokens ?? CONTEXT_DEFAULT;
}

/**
 * What is kept free for the reply. Max tokens is a ceiling most replies never come near
 * (Muse: about 200 of 2,048), so it may hold a quarter of the window, and half of it only
 * when the model thinks first. A longer reply is cut off, and says so.
 */
export function replyRoom(maxTokens: number, contextMax: number, thinking = false): number {
  return Math.min(maxTokens, contextMax / (thinking ? 2 : 4));
}

export interface FittedHistory<M> {
  /** Newest-first-preserved suffix of the input that fits the window */
  messages:   M[];
  /** Context window size for the model */
  contextMax: number;
  /** system + kept-history tokens (what the context meter should show) */
  usedTokens: number;
  /** How many old messages were dropped to fit */
  dropped:    number;
}

/**
 * Once full, the oldest lines go several at a time: letting go of one a turn moved the
 * start of the prompt every turn, and a local model then reads all of it again.
 * Trim the oldest messages until system prompt + history + reserved output
 * fit the model's context window. The newest `keep` messages always stay, even
 * if they alone exceed the budget: two when a prefill follows your line.
 */
export function fitHistoryToBudget<M extends { content: string }>(
  systemPrompt:   string,
  messages:       M[],
  contextMax:     number,
  /** Kept free for the reply (`replyRoom`). Never more than half the window, or there is no room to say what it answers. */
  maxTokens:      number,
  keep            = 1,
): FittedHistory<M> {
  const systemTokens     = estimateTokens(systemPrompt);
  const budgetForHistory = contextMax - systemTokens - Math.min(maxTokens, contextMax / 2);

  const kept: M[] = [];
  let historyTokens = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const t = estimateTokens(messages[i].content) + 4; // +4 ≈ role/format overhead
    if (kept.length >= keep && historyTokens + t > budgetForHistory) break;
    kept.unshift(messages[i]);
    historyTokens += t;
  }

  if (kept.length < messages.length) {
    const cost = (m: M) => estimateTokens(m.content) + 4;
    const gone = messages.slice(0, messages.length - kept.length).reduce((n, m) => n + cost(m), 0);
    // Counted from the start of the chat, so the next turns land on the same line
    const step = contextMax / 8, upTo = Math.ceil(gone / step) * step;
    for (let n = gone; kept.length > keep && n + cost(kept[0]) <= upTo; ) {
      const c = cost(kept.shift()!);
      n += c; historyTokens -= c;
    }
  }

  return {
    messages:   kept,
    contextMax,
    usedTokens: systemTokens + historyTokens,
    dropped:    messages.length - kept.length,
  };
}
