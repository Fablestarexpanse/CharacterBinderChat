// Memory carried into a chat the sync had not saved yet was deleted by the next save.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server.js";

process.env.FABLE_DB_PATH = ":memory:";
const { getStore } = await import("../../lib/db/index.ts");
const { POST } = await import("../../app/api/drawer/transfer/route.ts");
const post = (body) => POST(new NextRequest("http://localhost/api/drawer/transfer", { method: "POST", body: JSON.stringify(body) }));

test("the new chat is saved with its memory, so an unrelated save cannot purge it", async () => {
  const s = getStore();
  s.patchAppState({ upserts: { chats: [{ id: "old", name: "old", messages: [] }] } });
  s.ensureEntity("old", "june", "character", "June");
  s.assertFact("old", { subjectId: "june", predicate: "fears", objectLiteral: "bees" });

  assert.equal((await post({ fromChatId: "old", toChatId: "new" })).status, 400, "refused without the chat");
  assert.equal((await post({ fromChatId: "old", toChatId: "new", chat: { id: "other", messages: [] } })).status, 400);
  const r = await post({ fromChatId: "old", toChatId: "new", chat: { id: "new", name: "new", messages: [] } });
  assert.equal((await r.json()).copied.facts, 1);
  assert.deepEqual(s.purgeOrphanedChatMemory(), []);
  assert.equal(s.chatExists("new"), true);
});
