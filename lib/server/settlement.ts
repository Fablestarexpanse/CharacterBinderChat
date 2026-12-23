import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { settledWindow } from "@/lib/chat/attendance";
import { getStore } from "@/lib/db";
import type { FableStore } from "@/lib/db/store";
import type { MemoryTaskRequest, MemorySource } from "@/lib/types";
import { withBackground } from "./backgroundModel";
import { prepareExtraction } from "./memoryExtractor";
import { prepareRewrite } from "./memoryRewriter";
import { prepareEpisode } from "./episodeWriter";

type Turn = MemoryTaskRequest & { source: MemorySource };
const queues = new Map<string, Promise<void>>();

export class MemoryModelError extends Error {}

export class StaleTurn extends Error {
  constructor(message = "Stale memory turn. The saved conversation changed or has not synced yet.") { super(message); }
}

// Clients can be ahead of debounced state sync. Compare actual saved evidence,
// never a chat-wide revision that changes on unrelated streaming or rating edits.
function matches(store: FableStore, task: Turn) {
  const { source, messages, participants, characterId } = task;
  const chat = store.memoryChat(task.chatId);
  if (!chat) return false;
  const batch = settledWindow(chat, source.messageId);
  if (!batch || batch.exchanges !== source.exchanges || batch.messages.length !== messages.length ||
      source.lines.length !== messages.length || batch.messages.at(-1)?.characterId !== characterId) return false;
  const expected = batch.roster ? [...batch.roster.memberIds, "player"] : [];
  if (expected.length !== (participants?.length ?? 0) ||
      expected.some((id, i) => participants?.[i]?.id !== id) ||
      batch.roster?.personaId !== source.personaId) return false;
  return batch.messages.every((m, i) => {
    const [id, actor, channel] = source.lines[i];
    const speaker = batch.roster
      ? participants?.find(p => p.id === (m.role === "user" ? "player" : m.characterId))?.name
      : undefined;
    return messages[i].speaker === speaker && id === m.id && actor === (m.characterId ?? null) && channel === (m.channel ?? "scene") &&
      messages[i].role === m.role && messages[i].content === m.content;
  });
}

async function run(task: Turn, signal?: AbortSignal) {
  const store = getStore();
  const { chatId, characterId, source } = task;
  const { messageId, exchanges } = source;
  const revision = createHash("sha256").update(JSON.stringify([
    source.lines, source.personaId, exchanges, characterId, task.participants?.map(p => p.id),
    task.messages.map(m => [m.role, m.content]),
  ])).digest("hex");

  // Give the existing browser-wins sync a bounded chance to save a just-finished reply.
  for (let i = 0; signal && i < 25 && !matches(store, task); i++) {
    await sleep(250, undefined, { signal });
  }
  const check = () => {
    if (signal?.aborted || store !== getStore() || !matches(store, task)) throw new StaleTurn();
    const receipt = store.memoryReceipt(chatId, messageId);
    if (receipt && receipt !== revision) throw new StaleTurn();
    if (receipt) return false;
    if (store.hasSettledPosition(chatId, messageId)) {
      throw new StaleTurn("This turn already settled. Memory from the previous reply remains. No second update was applied.");
    }
    if (store.hasLaterMemory(chatId, messageId)) throw new StaleTurn();
    return true;
  };
  if (!check()) return;
  // Resolve the local backend inside the queue. Model startup must never
  // let a later turn overtake an earlier one or run on an already accepted retry.
  const backend = await withBackground(task);
  if (backend instanceof Response) throw new MemoryModelError((await backend.json()).error);
  if (signal?.aborted || store !== getStore() || !matches(store, task)) throw new StaleTurn();
  const characterName = task.characterName ?? characterId;
  const core = store.ensureCoreMemory(chatId, characterId, characterName);
  // A skipped exchange is still evidence. Only mark lines through the
  // last receipt as context, leaving the episode and core windows intact.
  const contextCount = source.lines.findLastIndex(([id]) => store.memoryReceipt(chatId, id)) + 1;
  const plans = await Promise.all([
    prepareExtraction(backend, contextCount),
    prepareRewrite({ ...backend, characterName, recentMessages: task.messages }),
    ...(exchanges % 8 === 0 ? [prepareEpisode({ ...backend, mode: "episode" })] : []),
    ...(exchanges % 24 === 0 ? [prepareEpisode({ ...backend, mode: "reflect" })] : []),
  ]);
  const writes = plans.map(plan => {
    if (!plan.ok) throw new MemoryModelError(plan.error);
    return plan.apply;
  });
  store.commitMemoryTurn(chatId, messageId, revision, () => {
    if (!check() || store.getCoreMemory(chatId, characterId)?.version !== core.version) throw new StaleTurn();
    for (const write of writes) write();
  });
}

/** Queue before inference so every rewrite sees the previous committed state. */
export function settleTurn(task: Turn, signal?: AbortSignal): Promise<void> {
  const previous = queues.get(task.chatId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(() => run(task, signal));
  queues.set(task.chatId, next);
  return next.finally(() => {
    if (queues.get(task.chatId) === next) queues.delete(task.chatId);
  });
}
