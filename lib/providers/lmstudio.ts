/**
 * LM Studio provider adapter.
 * LM Studio exposes an OpenAI-compatible endpoint on port 1234 by default;
 * the SSE stream format matches OpenAI exactly. Reached through /api/lmstudio.
 */

import type { ChatProvider, GenerationParams, MessageRole, ModelInfo } from "@/lib/types";
import { buildRequestParams } from "./params";
import { parseOpenAIStream } from "./openaiStream";
import { streamStartError } from "./streamError";

/**
 * Muse reads how much to think from this line in its instructions, and LM Studio's own switch does not
 * reach a copy it does not know. 8 is its "low" (7 to 88 tokens); 0 it was not trained on (9 to 628).
 */
const MUSE = /muse-glimmer/i;
const MUSE_BRIEF = "Reasoning strength: 8.";

export function withoutThinkingFirst(messages: Array<{ role: MessageRole; content: string }>, modelId: string) {
  if (!MUSE.test(modelId) || /reasoning strength:/i.test(messages[0]?.content ?? "")) return messages;
  const [first, ...rest] = messages;
  return first?.role === "system"
    ? [{ ...first, content: `${first.content}\n\n${MUSE_BRIEF}` }, ...rest]
    : [{ role: "system" as MessageRole, content: MUSE_BRIEF }, ...messages];
}

export class LMStudioProvider implements ChatProvider {
  id = "lmstudio" as const;
  name = "LM Studio";
  private baseUrl: string;

  constructor(baseUrl = "http://127.0.0.1:1234") {
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  /** Through our own server: LM Studio refuses web pages unless its CORS switch is on */
  private url(path: string) {
    return `/api/lmstudio/${path}?base=${encodeURIComponent(this.baseUrl)}`;
  }

  async checkConnection(): Promise<boolean> {
    try {
      const res = await fetch(this.url("v1/models"), {
        signal: AbortSignal.timeout(3000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async listModels(): Promise<ModelInfo[]> {
    try {
      const res = await fetch(this.url("v1/models"), { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.data ?? []).map((m: { id: string }) => ({
        id: m.id,
        name: m.id,
        providerId: this.id,
      }));
    } catch {
      return [];
    }
  }

  /** The window the model was loaded with. Undefined while it is not loaded: LM Studio loads it on the first message */
  async contextLength(modelId: string): Promise<number | undefined> {
    try {
      const res = await fetch(this.url("api/v0/models"), { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return undefined;
      const { data } = await res.json() as { data?: Array<{ id: string; loaded_context_length?: number }> };
      return data?.find((m) => m.id === modelId)?.loaded_context_length || undefined;
    } catch {
      return undefined;
    }
  }

  async *streamChat(
    messages: Array<{ role: MessageRole; content: string }>,
    modelId: string,
    params?: Partial<GenerationParams>,
    signal?: AbortSignal
  ): AsyncIterable<string> {
    const { root } = buildRequestParams("lmstudio", params ?? {});
    const body = {
      model: modelId,
      messages: params?.thinking ? messages : withoutThinkingFirst(messages, modelId),
      stream: true,
      ...root,
      ...(params?.thinking ? {} : { reasoning_effort: "none" }),
    };

    const res = await fetch(this.url("v1/chat/completions"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok || !res.body) {
      throw await streamStartError("LM Studio", res);
    }

    yield* parseOpenAIStream(res.body, "LM Studio");
  }
}

// Shared SSE parser for OpenAI-compatible streams
