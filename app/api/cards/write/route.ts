import { NextRequest } from "next/server";
import { badRequest, guard, routeError } from "@/lib/api/server";
import { readJsonCapped } from "@/lib/server/assets";
import { patientFetch } from "@/lib/server/patientFetch";
import { callLLM, parseLLMJson } from "@/lib/llm/callers";
import { writerModel } from "@/lib/server/writerModel";
import { promptTemplate } from "@/lib/server/prompts";
import { renderTemplate } from "@/lib/prompts/render";
import { CHARACTER_FIELD_LABELS } from "@/lib/cards/textParser";
import {
  DRAFT_SCHEMA, FIELD_GUIDE, MAX_PIECES, SORT_SCHEMA, WRITE_FIELDS, assembleSort, cleanDraft, cleanField, fieldSchema, isWriteField, numberPieces, splitPieces,
} from "@/lib/cards/writer";

export const dynamic = "force-dynamic";

// ─── POST /api/cards/write ────────────────────────────────────────────────────
// The character editor's AI: nothing is saved here, the editor shows the answer
// and you choose what to keep.
//   task "draft": idea (+ what is already written) → a whole character
//   task "field": one field written, or improved when it already holds something
//   task "sort":  pasted text → fields, in its own words (lib/cards/writer.ts)
// Body: { task, idea?, field?, text?, character?: { name, description, … },
//         writer?: { provider, model }, ollamaBaseUrl?, lmstudioBaseUrl?, utilityModel? }

// LM Studio loads a model on the first request, and a big one can take minutes; many of
// its models also think before they answer, which counts toward the length
const LIMITS = { local: { timeoutMs: 180_000, maxTokens: 3000 }, lmstudio: { timeoutMs: 360_000, maxTokens: 8000 } };
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(req: NextRequest) {
  try {
    const denied = guard(req);
    if (denied) return denied;
    const body = (await readJsonCapped(req, 256 * 1024, "the request").catch(() => null)) as Record<string, unknown> | null;
    if (!body) return badRequest("the body must be a JSON object");

    const c = (body.character && typeof body.character === "object" ? body.character : {}) as Record<string, unknown>;
    const name = str(c.name, 100);
    // What is already on the card, so the writing fits it
    const written = (except?: string) => [
      name && `Name: ${name}`,
      ...WRITE_FIELDS.filter((f) => f !== except).map((f) => { const t = str(c[f], 3000); return t && `${CHARACTER_FIELD_LABELS[f]}: ${t}`; }),
    ].filter(Boolean).join("\n\n") || "(nothing yet)";
    const idea = str(body.idea, 4000);

    let prompt: string, schema: object;
    let finish: (raw: unknown) => object | null;
    if (body.task === "draft") {
      if (!idea) return badRequest("Say who they are first: a sentence is enough.");
      prompt = renderTemplate(promptTemplate("character.draft"), { idea, written: written(), user_tag: "{{user}}" });
      schema = DRAFT_SCHEMA;
      finish = cleanDraft;
    } else if (body.task === "field") {
      const field = body.field;
      if (!isWriteField(field)) return badRequest(`field must be one of ${WRITE_FIELDS.join(", ")}`);
      const current = str(c[field], 8000);
      if (!current && !idea && written() === "(nothing yet)") return badRequest("Write a name or a description first, so there is something to go on.");
      prompt = renderTemplate(promptTemplate("character.field"), {
        field: CHARACTER_FIELD_LABELS[field], field_guide: FIELD_GUIDE[field], written: written(field),
        current: current || "(empty)", idea: idea || "(none)", user_tag: "{{user}}",
      });
      schema = fieldSchema(field);
      finish = (raw) => { const text = cleanField(field, (raw as { text?: unknown } | null)?.text, name); return text ? { text } : null; };
    } else if (body.task === "sort") {
      const pieces = splitPieces(typeof body.text === "string" ? body.text : "");
      if (!pieces.length) return badRequest("Paste some text first.");
      if (pieces.length > MAX_PIECES || str(body.text, 20_001).length > 20_000) {
        return badRequest("That is too long for the AI to sort in one go. Use Sort into fields, or paste it in parts.");
      }
      prompt = renderTemplate(promptTemplate("character.sort"), { pieces: numberPieces(pieces) });
      schema = SORT_SCHEMA;
      finish = (raw) => assembleSort(raw, pieces);
    } else return badRequest('task must be "draft", "field" or "sort"');

    let raw: string, model: string;
    try {
      const backend = await writerModel(body);
      model = backend.modelId;
      raw = await callLLM(backend, prompt, { ...(backend.providerType === "lmstudio" ? LIMITS.lmstudio : LIMITS.local), signal: req.signal, schema, fetcher: patientFetch });
    } catch (e) {
      const slow = e instanceof Error && e.name === "TimeoutError";
      return Response.json({ ok: false, error: slow ? "The model took too long and was stopped. Try again (it may have been loading), or pick a smaller one." : `The model could not run: ${e instanceof Error ? e.message : String(e)}` }, { status: 502 });
    }
    const out = finish(parseLLMJson<unknown>(raw.replace(/<think>[\s\S]*?<\/think>/g, ""), null));
    if (!out) return Response.json({ ok: false, error: "The model's answer could not be used. Try again, or pick another model." }, { status: 502 });
    return Response.json({ ok: true, model, ...out });
  } catch (err) {
    return routeError("[cards/write POST]", err);
  }
}
