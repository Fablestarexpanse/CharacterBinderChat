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
