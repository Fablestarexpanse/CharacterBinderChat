/**
 * OpenRouter provider adapter.
 * OpenRouter exposes an OpenAI-compatible API at https://openrouter.ai/api/v1
 * Docs: https://openrouter.ai/docs
 */

import { parseOpenAIStream } from "./openaiStream";
import type { ChatProvider, GenerationParams, MessageRole, ModelInfo } from "@/lib/types";
import { buildRequestParams } from "./params";
import { streamStartError } from "./streamError";

const OPENROUTER_BASE = "https://openrouter.ai/api/v1";

const contextLengths = new Map<string, number>();

export class OpenRouterProvider implements ChatProvider {
  id = "openrouter" as const;
  name = "OpenRouter";
  private apiKey: string;

  constructor(apiKey = "") {
    this.apiKey = apiKey;
  }

  async checkConnection(): Promise<boolean> {
    if (!this.apiKey) return false;
    try {
      const res = await fetch(`${OPENROUTER_BASE}/models`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        signal: AbortSignal.timeout(5000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** How much this model really takes in, from the catalogue (asked for once per tab); undefined when it cannot say. */
  async contextLength(modelId: string): Promise<number | undefined> {
    if (!contextLengths.size) await this.listModels();
    return contextLengths.get(modelId);
  }

  async listModels(): Promise<ModelInfo[]> {
    if (!this.apiKey) return [];
    try {
      const res = await fetch(`${OPENROUTER_BASE}/models`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return [];
      const data = await res.json();
      // Return the full catalogue (OpenRouter lists hundreds) sorted by id, so
      // the selector's type-ahead can find any vendor. Previously capped at 50,
      // which silently hid most models.
      for (const m of data.data ?? []) if (m.context_length > 0) contextLengths.set(m.id, m.context_length);
      return (data.data ?? [])
        .map((m: { id: string; name: string; context_length?: number; supported_parameters?: string[] }) => ({
          id: m.id,
          name: m.name ?? m.id,
          contextLength: m.context_length,
          // Which sampler args this model's upstream actually honours — the
          // advanced controls hide themselves when it doesn't list them.
          supportedParameters: m.supported_parameters,
          providerId: this.id,
        }))
        .sort((a: ModelInfo, b: ModelInfo) => a.id.localeCompare(b.id));
    } catch {
      return [];
    }
  }

  async *streamChat(
    messages: Array<{ role: MessageRole; content: string }>,
    modelId: string,
    params?: Partial<GenerationParams>,
    signal?: AbortSignal
  ): AsyncIterable<string> {
    if (!this.apiKey) throw new Error("OpenRouter API key not set");

    const { root } = buildRequestParams("openrouter", params ?? {});
    const body = {
      model: modelId,
      messages,
      stream: true,
      ...root,
    };

    const res = await fetch(`${OPENROUTER_BASE}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "FableChat",
      },
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok || !res.body) {
      throw await streamStartError("OpenRouter", res);
    }

    yield* parseOpenAIStream(res.body, "OpenRouter");
  }
}
