import { parseMemoryTaskRequest, routeError, badRequest } from "@/lib/api/server";
import { discardTurn, forgetChat, settleTurn, StaleTurn, MemoryModelError } from "@/lib/server/settlement";
import type { MemorySource } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = parseMemoryTaskRequest(body);
    if (!parsed.ok) return parsed.response;
    const source: MemorySource = body.source;
    if (!source || typeof source.messageId !== "string" || !source.messageId ||
        !Number.isSafeInteger(source.exchanges) || source.exchanges < 1 ||
        !Array.isArray(source.lines) || source.lines.length > 16 ||
        !source.lines.every(line => Array.isArray(line) && line.length === 3) ||
        !Array.isArray(body.messages) || source.lines.length !== body.messages.length ||
        !body.messages.every((m: unknown) => m && typeof m === "object" && "content" in m && typeof m.content === "string") ||
        (body.participants !== undefined && (!Array.isArray(body.participants) ||
          !body.participants.every((p: { id?: unknown; name?: unknown }) =>
            p && typeof p.id === "string" && typeof p.name === "string")))) {
      return badRequest("Invalid memory source");
    }
    await settleTurn({ ...parsed.value, source }, req.signal);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof MemoryModelError) return Response.json({ ok: false, error: err.message }, { status: 502 });
    if (err instanceof StaleTurn) return Response.json({ ok: false, error: err.message }, { status: 409 });
    return routeError("[drawer/settle]", err);
  }
}

/** Body: { chatId, messageId }. A thrown-away reply: forget what was read from it. Without a messageId the chat was cleared: forget all of it. */
export async function DELETE(req: Request) {
  try {
    const body = await req.json();
    if (typeof body?.chatId !== "string" || !body.chatId || (body.messageId !== undefined && (typeof body.messageId !== "string" || !body.messageId))) {
      return badRequest("chatId is required, and messageId must be a line's id");
    }
    if (body.messageId === undefined) {
      await forgetChat(body.chatId);
      return Response.json({ ok: true, cleared: true });
    }
    return Response.json({ ok: true, undone: discardTurn(body.chatId, body.messageId) });
  } catch (err) {
    return routeError("[drawer/settle DELETE]", err);
  }
}
