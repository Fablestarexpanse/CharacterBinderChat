// ─── Vectors for memories written before there were any ───────────────────────
// The embedding model may turn up in the middle of a story (or be off for a while).
// Until a row has a vector it is matched by words, so nothing is lost meanwhile.

import type { FableStore } from "@/lib/db/store";
import type { DbFact } from "@/lib/db/models";
import { embedTexts, vecToBuffer } from "@/lib/llm/embeddings";

/** What a fact's vector is made from. One wording everywhere, or equal facts look different */
export const factText = (f: Pick<DbFact, "subjectId" | "predicate" | "objectId" | "objectLiteral">) =>
  `${f.subjectId} ${f.predicate} ${f.objectId ?? f.objectLiteral ?? ""}`;

const AT_ONCE = 64;
const busy = new Set<string>();

/** Give this chat's live facts and scene cards the vectors they lack, a batch at a time. Never throws. */
export async function embedMissing(store: FableStore, chatId: string): Promise<number> {
  if (busy.has(chatId)) return 0;
  busy.add(chatId);
  let done = 0;
  try {
    const rows = () => [
      ...store.queryAllLiveFacts(chatId).map((f) => ({ table: "facts" as const, id: f.id, text: factText(f) })),
      ...store.listMemoryCards(chatId).filter((c) => !c.tags.includes("bond"))
        .map((c) => ({ table: "memory_cards" as const, id: c.id, text: `${c.title} ${c.content}` })),
    ];
    const all = rows();
    const have = (table: "facts" | "memory_cards") => store.getEmbeddings(chatId, table, all.filter((r) => r.table === table).map((r) => r.id));
    const held = { facts: have("facts"), memory_cards: have("memory_cards") };
    const missing = all.filter((r) => !held[r.table].has(r.id));
    for (let i = 0; i < missing.length; i += AT_ONCE) {
      const batch = missing.slice(i, i + AT_ONCE);
      const vecs = await embedTexts(batch.map((r) => r.text));
      if (!vecs) break;
      // A row edited, folded or deleted while the model worked keeps no vector of its old wording
      const now = new Set(rows().map((r) => `${r.table}:${r.id}:${r.text}`));
      batch.forEach((r, k) => {
        if (!now.has(`${r.table}:${r.id}:${r.text}`)) return;
        if (r.table === "facts") store.setFactEmbedding(chatId, r.id, vecToBuffer(vecs[k]));
        else store.setCardEmbedding(chatId, r.id, vecToBuffer(vecs[k]));
        done++;
      });
    }
  } catch (err) {
    console.warn("[embed missing]", err instanceof Error ? err.message : err);
  } finally {
    busy.delete(chatId);
  }
  return done;
}
