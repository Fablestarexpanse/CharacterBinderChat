// Does a journal stay with what was said? (lib/chat/journal.ts, mode "journal" of the
// episode writer.) A played story from a database is cut into "days" of 30 lines; the
// real memory model writes an entry for each through the real writer. Counted: how many
// were written, their length, and the topic words in an entry that are in neither that
// day's lines nor the character's card (a rough sign of invention: read the entries).
//   node --import ./tests/unit/loader.mjs tests/memory-eval/journal.mjs <copy of .eval-db/far.db> [story ...]
import Database from "better-sqlite3";
process.env.FABLE_DB_PATH = ":memory:";
const { writeEpisode } = await import("../../lib/server/episodeWriter.ts");
const { getStore } = await import("../../lib/db/index.ts");
const { topicWords } = await import("../../lib/text/overlap.ts");
const { copiedShare } = await import("../../lib/chat/journal.ts");
const [file, ...want] = process.argv.slice(2);
const src = new Database(file, { readonly: true }), store = getStore();
const MODEL = process.env.MODEL ?? "qwen3:4b-instruct-2507-q4_K_M", PER_DAY = 30;
const you = src.prepare("select data from app_personas").all().map((r) => JSON.parse(r.data).name);
const people = Object.fromEntries(src.prepare("select id, data from app_characters").all().map((r) => [r.id, JSON.parse(r.data)]));
let entries = 0, asked = 0, looseAll = 0, wordsAll = 0;
for (const { id, data } of src.prepare("select id, data from app_chats").all()) {
  const chat = JSON.parse(data), who = people[chat.characterId];
  const msgs = src.prepare("select data from app_messages where chat_id = ? order by seq").all(id).map((r) => JSON.parse(r.data)).filter((m) => !m.error && m.content?.trim());
  if (!who || msgs.length < 60 || (want.length && !want.some((w) => id.includes(w)))) continue;
  console.log(`\n=== ${id}: ${who.name}, ${msgs.length} lines`);
  const sheet = `${who.description ?? ""} ${who.personality ?? ""}`.trim();
  for (let d = 0; d * PER_DAY < msgs.length; d++) {
    const lines = msgs.slice(d * PER_DAY, (d + 1) * PER_DAY), day = `2026-11-${String(d + 1).padStart(2, "0")}`;
    const task = { chatId: id, characterId: who.id, characterName: who.name, personaName: you.map((n) => n.split(" ")[0]).find((n) => msgs.some((m) => m.content.includes(n))) ?? "Robin", characterAnchor: sheet, mode: "journal", day,
      messages: lines.map((m) => ({ role: m.role, content: m.content })), providerType: "ollama", providerBaseUrl: "http://127.0.0.1:11434", modelId: MODEL };
    asked++;
    const t = Date.now(), r = await writeEpisode(task);
    if (!r.ok) { console.log(`${day} !! ${r.error}`); continue; }
    entries++;
    const said = new Set([...topicWords(lines.map((m) => m.content).join(" ")), ...topicWords(sheet), ...topicWords(who.name)]);
    const mine = [...topicWords(r.content)], loose = mine.filter((w) => !said.has(w));
    looseAll += loose.length; wordsAll += mine.length;
    console.log(`${day} (${((Date.now() - t) / 1000).toFixed(1)}s, ${r.content.length} letters, ${Math.round(copiedShare(r.content, lines.map((m) => m.content)) * 100)}% copied, new words: ${loose.join(", ") || "none"})\n  ${r.content}`);
    if (d === 0) { const again = await writeEpisode(task); console.log(`  the same day again: ${again.ok ? "!! WRITTEN TWICE" : `refused (${again.error})`}`); }
  }
  const kept = store.listMemoryCards(id).filter((c) => c.tags.includes("journal"));
  console.log(`cards kept: ${kept.length}, known only to the writer: ${kept.every((c) => c.knownTo.length === 1 && c.knownTo[0] === who.id)}`);
}
console.log(`\nwritten ${entries} of ${asked}; topic words not in the day's lines or the card: ${looseAll} of ${wordsAll}`);
process.exit(0);
