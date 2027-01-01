// ─── Start here: what the first-time guide needs to know ─────────────────────
// Pure, so the guide's "Ready" marks can be tested without a browser.

/** The part of GET /api/background the guide reads */
export interface BackgroundStatus {
  settings: { ollamaModel?: string };
  memoryModel: { id: string };
  ollama: { running: boolean; models: string[] };
  builtin: { installed: boolean };
}

/** Is there a local model that memory can run on? The same answer Settings → Memory gives. */
export function memoryReady(st: BackgroundStatus, utility?: string): boolean {
  const has = (m?: string) => !!m && st.ollama.models.some((h) => h === m || h === `${m}:latest`);
  return (st.ollama.running && [st.settings.ollamaModel, st.memoryModel.id, utility].some(has)) || st.builtin.installed;
}

/**
 * Have you sent a line of your own? The demo chats come with lines already in them,
 * all dated within the half hour after the chat's own start, so those do not count.
 */
export function hasChatted(chats: Array<{ id: string; createdAt: string; messages: Array<{ role: string; timestamp: string }> }>): boolean {
  return chats.some((c) => c.messages.some((m) => m.role === "user" &&
    (!c.id.startsWith("demo-") || Date.parse(m.timestamp) > Date.parse(c.createdAt) + 32 * 60_000)));
}

const SEEN = "fable-guide-seen";

/** True once per browser: the guide opens by itself the first time and never again. */
export function firstVisit(storage: Pick<Storage, "getItem" | "setItem">): boolean {
  try {
    if (storage.getItem(SEEN)) return false;
    storage.setItem(SEEN, "1");
    return true;
  } catch {
    return false; // storage refused: better no guide than one on every load
  }
}
