/**
 * Ollama provider adapter.
 * Ollama API docs: https://github.com/ollama/ollama/blob/main/docs/api.md
 */

import type { ChatProvider, GenerationParams, MessageRole, ModelInfo } from "@/lib/types";
import { buildRequestParams } from "./params";
import { CutShort, DROPPED, OUT_OF_ROOM, streamLines, streamStartError, streamedError, THOUGHT_ONLY } from "./streamError";

export class OllamaProvider implements ChatProvider {
  id = "ollama" as const;
  name = "Ollama";
  private baseUrl: string;

  constructor(baseUrl = "http://127.0.0.1:11434") {
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  async checkConnection(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  async listModels(): Promise<ModelInfo[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.models ?? []).map((m: { name: string }) => ({
        id: m.name,
        name: m.name,
        providerId: this.id,
      }));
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
    const { options } = buildRequestParams("ollama", params ?? {});
    const body = {
      model: modelId,
      messages,
      stream: true,
      options,
      // Models that cannot think accept false, and refuse true
      ...(params?.thinking ? {} : { think: false }),
    };

    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok || !res.body) {
      throw await streamStartError("Ollama", res);
    }

    let done: string | null = null, thought = false, wrote = false;
    for await (const line of streamLines(res.body)) {
      let json;
      try { json = JSON.parse(line); } catch { continue; } // malformed chunk
      if (json?.error) throw streamedError("Ollama", json.error);
      if (json?.message?.thinking) thought = true;
      if (json?.message?.content) { wrote = true; yield json.message.content; }
      if (json?.done) done = json.done_reason ?? "stop";
    }
    if (!wrote && thought) throw new Error(THOUGHT_ONLY);
    if (done === "length") throw new CutShort(OUT_OF_ROOM);
    if (!done) throw new CutShort(DROPPED);
  }
}
