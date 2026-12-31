import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { settledWindow } from "@/lib/chat/attendance";
import { memoryContent } from "@/lib/chat/channel";
import { getStore } from "@/lib/db";
import type { FableStore, MemoryTurn } from "@/lib/db/store";
import type { MemoryTaskRequest, MemorySource, Message } from "@/lib/types";
import { withBackground } from "./backgroundModel";
import { prepareExtraction } from "./memoryExtractor";
import { prepareRewrite } from "./memoryRewriter";
import { prepareEpisode } from "./episodeWriter";

type Turn = MemoryTaskRequest & { source: MemorySource };
const queues = new Map<string, Promise<void>>();
// Replies thrown away while they may still be being read. Message ids are never
// reused. Keyed by store because a restored backup may bring one back.
const discarded = new WeakMap<FableStore, Set<string>>();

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
      messages[i].role === m.role && messages[i].content === memoryContent(m);
  });
}

/** What a turn was read from. Ids are left out so a branch's copy keeps its digest. */
function digest(lines: Message[]): string {
  return createHash("sha256").update(JSON.stringify(
    lines.map(m => [m.role, m.characterId ?? null, m.channel ?? "scene", m.content])
  )).digest("hex");
}

/** Does the saved chat still say what this turn was read from? Receipts older than the journal cannot tell. */
function intact(store: FableStore, chatId: string, turn: MemoryTurn): boolean {
  const byId = new Map(store.memoryChat(chatId)?.messages.map(m => [m.id, m]));
  const lines = turn.lines?.flatMap(id => byId.get(id) ?? []);
  return !!lines && lines.length === turn.lines!.length && digest(lines) === turn.revision;
}

/** Forget a reply that was thrown away. False when it left nothing that can be undone. */
export function discardTurn(chatId: string, messageId: string): boolean {
  const store = getStore();
  if (!discarded.has(store)) discarded.set(store, new Set());
  discarded.get(store)!.add(messageId);
  return store.undoLastTurn(chatId, messageId);
}

async function run(task: Turn, signal?: AbortSignal) {
  const store = getStore();
  const { chatId, characterId, source } = task;
  const { messageId, exchanges } = source;
  const current = () => !signal?.aborted && store === getStore() &&
    !discarded.get(store)?.has(messageId) && matches(store, task);

  // Give the existing browser-wins sync a bounded chance to save a just-finished reply.
  for (let i = 0; signal && i < 25 && !matches(store, task); i++) {
    await sleep(250, undefined, { signal });
  }
  if (!current()) throw new StaleTurn();
  // Already read, and what it read has not changed: a retry has nothing to do.
  const receipt = store.memoryReceipt(chatId, messageId);
  if (receipt && intact(store, chatId, receipt)) return;
  // Resolve the local backend inside the queue. Model startup must never
  // let a later turn overtake an earlier one or run on an already accepted retry.
  const backend = await withBackground(task);
  if (backend instanceof Response) throw new MemoryModelError((await backend.json()).error);
  if (!current()) throw new StaleTurn();

  // Take back the newest turns whose lines were since edited or removed. Those
  // lines then have no receipt, so this turn reads them afresh. An older edit is
  // left alone: undoing it would mean replaying everything that followed.
  for (let last = store.lastTurn(chatId); last && !intact(store, chatId, last); last = store.lastTurn(chatId)) {
    if (!store.undoLastTurn(chatId, last.messageId)) break;
  }
  const check = () => {
    if (!current() || store.memoryReceipt(chatId, messageId) || store.hasLaterMemory(chatId, messageId)) throw new StaleTurn();
    if (store.hasSettledPosition(chatId, messageId)) {
      throw new StaleTurn("This turn already settled. Memory from the previous reply remains. No second update was applied.");
    }
  };
  check();
  const characterName = task.characterName ?? characterId;
  const core = store.ensureCoreMemory(chatId, characterId, characterName);
  // A skipped exchange is still evidence. Only mark lines through the
  // last receipt as context, leaving the episode and core windows intact.
  const contextCount = source.lines.findLastIndex(([id]) => store.memoryReceipt(chatId, id)) + 1;
  const evidence = settledWindow(store.memoryChat(chatId)!, messageId)!.messages.slice(contextCount);
  // A whisper read on its own is not one more exchange, or its scene would be written twice
  // Due when this turn reaches or passes a multiple of n: a turn that failed on the 8th
  // exchange leaves its lines to the next one, and the card with them.
  const replies = evidence.filter(m => m.role === "assistant").length;
  const every = (n: number) => evidence.at(-1)?.role === "assistant" &&
    Math.floor(exchanges / n) > Math.floor((exchanges - Math.max(1, replies)) / n);
  const plans = await Promise.all([
    prepareExtraction(backend, contextCount),
    prepareRewrite({ ...backend, characterName, recentMessages: task.messages, newLines: evidence.length, selfToo: every(8) }),
    ...(every(8) ? [prepareEpisode({ ...backend, mode: "episode" })] : []),
    ...(every(24) ? [prepareEpisode({ ...backend, mode: "reflect" })] : []),
  ]);
  const writes = plans.map(plan => {
    if (!plan.ok) throw new MemoryModelError(plan.error);
    return plan.apply;
  });
  store.commitMemoryTurn(chatId, messageId, digest(evidence), evidence.map(m => m.id), () => {
    check();
    if (store.getCoreMemory(chatId, characterId)?.version !== core.version) throw new StaleTurn();
    for (const write of writes) write();
  });
}

/** A cleared chat starts again from nothing. Queued, so a turn already being read cannot write after it. */
export function forgetChat(chatId: string): Promise<void> {
  const previous = queues.get(chatId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(() => getStore().purgeChatMemory(chatId));
  queues.set(chatId, next);
  return next.finally(() => {
    if (queues.get(chatId) === next) queues.delete(chatId);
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
