// ─── Stream start failures ────────────────────────────────────────────────────
// All three streaming providers reject the same way: a non-2xx response, or a
// 2xx with no body to read. The status alone is not enough to act on — the
// cause is in the body, and OpenRouter in particular returns quota, model and
// key failures as JSON there, so a bare 400 told the user nothing.

/** Read the error body and build the Error to throw when a stream won't start. */
export async function streamStartError(provider: string, res: Response): Promise<Error> {
  const body = (await res.text().catch(() => "")).trim().slice(0, 300);
  const detail = body ? `: ${body}` : res.body ? "" : " (empty response body)";
  return new Error(`${provider} error: HTTP ${res.status}${detail}`);
}

/** The reply stopped before the model was done. What was written so far stands; `message` says why it ends there. */
export class CutShort extends Error {}

export const OUT_OF_ROOM = "it reached Max tokens";
export const THOUGHT_ONLY = "The model only sent its thinking and no reply. Raise Max tokens, or turn its thinking off.";
export const DROPPED = "the connection ended early";

/** Each line of a streamed answer, the last one too when it has no newline. */
export async function* streamLines(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop() ?? "";
      for (const line of lines) if (line.trim()) yield line.trim();
      if (done) return;
    }
  } finally {
    // Not read to the end (an error, or [DONE]): let the server stop
    void reader.cancel().catch(() => {});
  }
}

/** What a server says went wrong part-way through an answer: a string, or { message } */
export function streamedError(provider: string, error: unknown): Error {
  const said = typeof error === "string" ? error : (error as { message?: unknown })?.message;
  return new Error(`${provider} error: ${typeof said === "string" ? said.slice(0, 300) : JSON.stringify(error).slice(0, 300)}`);
}

/**
 * A reply without the model's thinking. Some servers send it in the text, as
 * <think>…</think> before the reply, or only the closing tag when the model's own
 * template opened it. Unclosed, everything so far is thinking.
 */
export function withoutThinking(raw: string): string {
  const s = raw.trimStart();
  if (s && "<think>".startsWith(s.slice(0, 7).toLowerCase())) {
    const end = s.toLowerCase().indexOf("</think>");
    return end === -1 ? "" : s.slice(end + 8).trimStart();
  }
  const close = s.toLowerCase().indexOf("</think>");
  return close === -1 ? raw : s.slice(close + 8).trimStart();
}
