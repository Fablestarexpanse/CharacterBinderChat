// Which open promises reach the prompt, on chats written by everyday.mjs:
//   node --import ./tests/unit/loader.mjs tests/memory-eval/everyday.mjs <folder> <model> [story id]
//   node --import ./tests/unit/loader.mjs tests/memory-eval/promises.mjs <folder>
// Counts the exchanges that are about a lasting promise or debt, and how often it is among
// the seven shown: as listed, and with the conversation deciding. Reads a copy, offline.
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "promises-"));
const { getStore, closeStore } = await import("../../lib/db/index.ts");
const { syncCommitmentsToCore } = await import("../../lib/server/coreMemory.ts");
const { formatCoreMemoryBlock } = await import("../../lib/chat/promptBuilder.ts");

for (const { id, turns, keep } of ["everyday", "everyday-2"].flatMap((f) => JSON.parse(readFileSync(`tests/memory-eval/${f}.json`, "utf8")).stories)) {
  const from = join(process.argv[2], `everyday-${id}-45.db`);
  if (!existsSync(from)) continue;
  copyFileSync(from, join(tmp, `${id}.db`));
  process.env.FABLE_DB_PATH = join(tmp, `${id}.db`);
  const store = getStore();
  store.ensureCoreMemory(id, "them", "them");
  syncCommitmentsToCore(id, "them");
  const cm = store.getCoreMemory(id, "them").data;
  const has = (text, k) => k.words.every((w) => text.toLowerCase().includes(w));
  const held = keep.filter((k) => /promised|owes/.test(k.fact) && cm.active_commitments.some((p) => has(p, k)));
  let about = 0, listed = 0, chosen = 0;
  for (let t = 8; t <= turns.length; t++) {
    const recent = turns.slice(t - 2, t).map((x) => `${x.user} ${x.reply}`).join(" ");
    const shown = (r) => formatCoreMemoryBlock(cm, r).split("\n").filter((l) => l.includes("promised: "));
    for (const k of held) if (has(recent, k)) {
      about++;
      listed += shown("").some((p) => has(p, k));
      chosen += shown(recent).some((p) => has(p, k));
    }
  }
  console.log(`${id}: ${cm.active_commitments.length} open | shown when talked about: as listed ${listed}, by topic ${chosen} of ${about}`);
  closeStore();
}
rmSync(tmp, { recursive: true, force: true });
