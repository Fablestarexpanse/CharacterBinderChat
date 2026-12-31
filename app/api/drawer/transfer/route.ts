import { NextRequest } from "next/server";
import { getStore } from "@/lib/db";
import { routeError, badRequest } from "@/lib/api/server";
import type { Chat } from "@/lib/types";

export const dynamic = "force-dynamic";

// ─── GET /api/drawer/transfer?characterId=X ───────────────────────────────────
// Lists chats that hold memories involving this character, so the client can
// offer "continue with memories from …" when starting a new chat. Returns
// newest-first.

export async function GET(req: NextRequest) {
  try {
    const characterId = req.nextUrl.searchParams.get("characterId");
    if (!characterId) {
      return badRequest("characterId param required");
    }
    const store = getStore();
    const sources = store.listMemorySources(characterId);
    return Response.json({ sources });
  } catch (err) {
    return routeError("[drawer/transfer GET]", err);
  }
}

// ─── POST /api/drawer/transfer ────────────────────────────────────────────────
// Body: { fromChatId, toChatId, chat }
// Copies one chat's entire memory into another. This is the ONLY way memories
// cross chats — each chat is otherwise a fresh start.
//
// `chat` is the new chat's row, written here when the state sync has not saved it
// yet: memory for a chat not in app_chats is what purgeOrphanedChatMemory deletes,
// so any save landing first would destroy what was just carried over.

export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as { fromChatId?: string; toChatId?: string; chat?: Partial<Chat> | null };
    const { fromChatId, toChatId, chat } = body;

    if (!fromChatId || !toChatId) {
      return badRequest("fromChatId and toChatId are required");
    }
    if (fromChatId === toChatId) {
      return badRequest("fromChatId and toChatId must be different");
    }

    const store  = getStore();
    if (!store.chatExists(toChatId) && (chat?.id !== toChatId || !Array.isArray(chat.messages))) {
      return badRequest("that chat is not saved yet: send it as `chat`, with its id and messages");
    }
    const copied = store.transaction(() => {
      if (!store.chatExists(toChatId)) store.patchAppState({ upserts: { chats: [chat as Chat & { id: string }] } });
      return store.transferMemory(fromChatId, toChatId);
    });
    return Response.json({ ok: true, copied });
  } catch (err) {
    return routeError("[drawer/transfer POST]", err);
  }
}
