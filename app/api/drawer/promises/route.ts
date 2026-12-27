import { NextRequest } from "next/server";
import { getStore } from "@/lib/db";
import { knows } from "@/lib/db/audience";
import { routeError, badRequest } from "@/lib/api/server";
import { setPromiseStatus } from "@/lib/server/coreMemory";
import type { DrawerPromise } from "@/lib/api/dto";

export const dynamic = "force-dynamic";

const STATUSES: DrawerPromise["status"][] = ["active", "fulfilled", "broken", "forgotten"];

// GET /api/drawer/promises?chatId=<id>&characterId=<id>
// Every promise this character knows of, open or not, newest first.
export async function GET(req: NextRequest) {
  try {
    const chatId = req.nextUrl.searchParams.get("chatId"), characterId = req.nextUrl.searchParams.get("characterId");
    if (!chatId || !characterId) return badRequest("chatId and characterId params required");
    const store = getStore();
    const promises: DrawerPromise[] = store.listAllCommitments(chatId).filter((c) => knows(c.knownTo, characterId)).map((c) => ({
      id: c.id, description: c.description, status: c.status, createdAt: c.createdAt, resolvedAt: c.resolvedAt,
      promisor: c.promisorId === "player" ? "You" : store.getEntity(chatId, c.promisorId)?.name ?? c.promisorId,
    }));
    return Response.json({ promises });
  } catch (err) {
    return routeError("[drawer/promises GET]", err);
  }
}

// PATCH /api/drawer/promises
// Body: { chatId, id, status } — your word on one promise. Reopen it with "active".
export async function PATCH(req: NextRequest) {
  try {
    const { chatId, id, status } = await req.json() as Record<string, unknown>;
    if (typeof chatId !== "string" || !chatId || !Number.isInteger(id)) return badRequest("chatId and an integer id are required");
    if (!STATUSES.includes(status as DrawerPromise["status"])) return badRequest(`status must be one of ${STATUSES.join(", ")}`);
    if (!setPromiseStatus(chatId, id as number, status as DrawerPromise["status"])) {
      return Response.json({ ok: false, error: `promise ${id} not found in this chat` }, { status: 404 });
    }
    return Response.json({ ok: true });
  } catch (err) {
    return routeError("[drawer/promises PATCH]", err);
  }
}
