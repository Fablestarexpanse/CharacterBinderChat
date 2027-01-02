import { NextRequest } from "next/server";
import { getStore } from "@/lib/db";
import { routeError, badRequest } from "@/lib/api/server";

export const dynamic = "force-dynamic";

// GET /api/drawer/chapters?chatId=
// Response: { scenes, snaps }: the chat's scene cards and what each settled reply's
// snapshot held, which lib/chat/chapters.ts turns into chapters. The owner's view:
// every scene, whoever was there.
export async function GET(req: NextRequest) {
  try {
    const chatId = req.nextUrl.searchParams.get("chatId");
    if (!chatId) return badRequest("chatId required");
    return Response.json(getStore().chapterRows(chatId));
  } catch (err) {
    return routeError("[drawer/chapters GET]", err);
  }
}
