import { NextRequest } from "next/server";
import { getStore } from "@/lib/db";
import { routeError, badRequest } from "@/lib/api/server";
import type { PresenceChange } from "@/lib/db/presence";

export const dynamic = "force-dynamic";

const ids = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

// POST /api/drawer/presence
// Body:     { chatId, lines: [{ id, was: string[] | null, now: string[] }] }
// Response: { ok, memories } — how many memories now have other people on them.
// The lines themselves are chat state: the tab changes those once this is done.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const lines = body?.lines as PresenceChange[];
    if (typeof body?.chatId !== "string" || !Array.isArray(lines) ||
        !lines.every((l) => l && typeof l.id === "string" && ids(l.now) && (l.was === null || ids(l.was)))) {
      return badRequest("chatId and lines [{ id, was, now }] required");
    }
    const memories = getStore().correctPresence(body.chatId, lines);
    if (memories === null) return Response.json({ ok: false, error: "This group chat is not saved yet. Try again in a moment." }, { status: 404 });
    return Response.json({ ok: true, memories });
  } catch (err) {
    return routeError("[drawer/presence POST]", err);
  }
}
