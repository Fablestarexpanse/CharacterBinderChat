import { CutShort, DROPPED, OUT_OF_ROOM, streamLines, streamedError, THOUGHT_ONLY } from "./streamError";

// ─── OpenAI-style SSE ─────────────────────────────────────────────────────────
// The wire format LM Studio and OpenRouter both speak. It lived inside
// lmstudio.ts, so openrouter.ts imported a sibling adapter to reach it — which
// says LM Studio owns the format when neither does.

export async function* parseOpenAIStream(body: ReadableStream<Uint8Array>, provider = "Provider"): AsyncIterable<string> {
  let ended = false, thought = false, wrote = false;
  let finish: string | null = null;
  for await (const line of streamLines(body)) {
    // LM Studio names the event on a line of its own; the data line carries the error
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") { ended = true; break; }
    let json;
    try { json = JSON.parse(data); } catch { continue; } // malformed chunk
    if (json?.error) throw streamedError(provider, json.error);
    const choice = json?.choices?.[0];
    if (choice?.error) throw streamedError(provider, choice.error);
    if (choice?.delta?.reasoning_content || choice?.delta?.reasoning) thought = true;
    if (choice?.delta?.content) { wrote = true; yield choice.delta.content; }
    if (choice?.finish_reason) finish = choice.finish_reason;
  }
  if (!wrote && thought) throw new Error(THOUGHT_ONLY);
  if (finish === "length") throw new CutShort(OUT_OF_ROOM);
  if (!ended && !finish) throw new CutShort(DROPPED);
}
