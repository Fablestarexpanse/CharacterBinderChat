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
 * The context size to fit a chat into: the preset's own, else what the provider says
 * the model takes, else a guess from its name. Ollama is told the size with every request
 * (num_ctx) and sets the memory aside for it, so there it is the default unless you
 * choose more. Untold, Ollama used its own smaller size and dropped the start of the prompt.
 */
export function contextSizeFor(providerId: ProviderId, modelId: string, chosen?: number, known?: number): number {
  if (chosen && chosen > 0) return chosen;
  if (known) return known;
  if (providerId === "ollama") return CONTEXT_DEFAULT;
  return MODEL_CONTEXT_MAP.find((e) => e.pattern.test(modelId))?.tokens ?? CONTEXT_DEFAULT;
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
 * Trim the oldest messages until system prompt + history + reserved output
 * fit the model's context window. The newest `keep` messages always stay, even
 * if they alone exceed the budget: two when a prefill follows your line.
 */
export function fitHistoryToBudget<M extends { content: string }>(
  systemPrompt:   string,
  messages:       M[],
  contextMax:     number,
  /** The reply's Max tokens. Never more than half the window, or there is no room to say what it answers. */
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

  return {
    messages:   kept,
    contextMax,
    usedTokens: systemTokens + historyTokens,
    dropped:    messages.length - kept.length,
  };
}
