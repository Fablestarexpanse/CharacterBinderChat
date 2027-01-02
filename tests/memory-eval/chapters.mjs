// Chapters of the four told far-recall stories, from the real store method and the real grouping
const { FableStore } = await import("../../lib/db/store.ts");
const { chaptersOf } = await import("../../lib/chat/chapters.ts");
const store = new FableStore(process.argv[2]);
const db = store.db;
for (const { id } of db.prepare("select id from app_chats").all()) {
  const ids = db.prepare("select id from app_messages where chat_id = ? order by seq").all(id).map((r) => r.id);
  const rows = store.chapterRows(id);
  const ch = chaptersOf(ids, rows);
  if (!rows.scenes.length) continue;
  console.log(`\n${id}: ${ids.length} lines, ${rows.scenes.length} scenes, ${rows.snaps.length} snapshots -> ${ch.length} chapters`);
  for (const c of ch) console.log(`  ${String(c.from).padStart(3)}-${String(c.to).padEnd(3)} (${c.to - c.from + 1}) ${c.title}`);
}
