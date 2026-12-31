// ─── The model that writes characters ─────────────────────────────────────────
// Server-only. The one you chose in the character editor (kept with the chat-model
// settings as `writer`), else the background model on this computer. A cloud model
// is only ever used because you picked it: there is no falling back to one.

import { isProviderType, parseProviderBase, type LlmBackend } from "@/lib/llm/callers";
import { backgroundModel, ensureOllama, ollamaModels } from "@/lib/server/backgroundModel";
import { openRouterKey } from "@/lib/server/vision";

export async function writerModel(body: Record<string, unknown>): Promise<LlmBackend> {
  const text = (k: string) => (typeof body[k] === "string" ? body[k] as string : undefined);
  const w = (body.writer && typeof body.writer === "object" ? body.writer : {}) as Record<string, unknown>;
  const model = typeof w.model === "string" ? w.model.trim().slice(0, 300) : "";
  if (!model || !isProviderType(w.provider)) return backgroundModel({ ollamaBaseUrl: text("ollamaBaseUrl"), utilityModel: text("utilityModel") }, null);

  if (w.provider === "openrouter") return { providerType: "openrouter", providerBaseUrl: "", modelId: model, apiKey: openRouterKey() ?? undefined };
  const base = parseProviderBase((w.provider === "ollama" ? text("ollamaBaseUrl") : text("lmstudioBaseUrl")) ?? "");
  if (!base) throw new Error(`the address of ${w.provider === "ollama" ? "Ollama" : "LM Studio"} is not usable (Settings → Chat models)`);
  if (w.provider === "ollama") {
    if (!(await ensureOllama(base))) throw new Error("Ollama is not answering");
    if (!(await ollamaModels(base))?.some((m) => m === model || m === `${model}:latest`)) throw new Error(`Ollama no longer has ${model}: pick another model`);
  }
  return { providerType: w.provider, providerBaseUrl: base, modelId: model };
}
