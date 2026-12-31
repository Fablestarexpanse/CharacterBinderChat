import { NextRequest } from "next/server";
import { getStore } from "@/lib/db";
import { routeError, badRequest } from "@/lib/api/server";

export const dynamic = "force-dynamic";

// POST /api/drawer/entities/merge
// Body: { fromId: string, toId: string }
// Rewrites all facts/stats/commitments from fromId → toId, then deletes fromId.
// This is intentionally destructive and irreversible — caller must confirm before invoking.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as { chatId?: string; fromId?: string; toId?: string };
    const { chatId, fromId, toId } = body;

    if (!chatId || !fromId || !toId) {
      return badRequest("chatId, fromId and toId are required");
    }
    if (fromId === toId) {
      return badRequest("fromId and toId must be different");
    }

    const store = getStore();

    // Verify both entities exist before merging
    if (!store.getEntity(chatId, fromId)) {
      return Response.json({ ok: false, error: `Entity not found: ${fromId}` }, { status: 404 });
    }
    if (!store.getEntity(chatId, toId)) {
      return Response.json({ ok: false, error: `Entity not found: ${toId}` }, { status: 404 });
    }

    // The app looks these up by id, so merged away they would lose their whole memory
    if (store.castIds(chatId).includes(fromId)) {
      return badRequest("You and the characters in this chat can be merged into, but not away. Swap the two.");
    }

    store.mergeEntity(chatId, fromId, toId);

    return Response.json({ ok: true, merged: { from: fromId, into: toId } });
  } catch (err) {
    return routeError("[entities/merge]", err);
  }
}
