// ─── The browser cache, when it is full ───────────────────────────────────────
// Browsers allow a site about 5 MB. Past that `setItem` throws, and because the
// store saves inside every change, the throw came out of every action: no reply
// could start, and one already going stuck on "Generating…". The cache is only a
// convenience (SQLite holds everything), so it must never stop the app.
//
// When it is full, chats make way: only the newest stays cached, then none. The
// rest (settings, the image list, which lives nowhere else) keeps being saved.
// Nothing is dropped while the server does not have it: then the old copy stays.

let chatsKept = Infinity;
let warned = false;

const newest = <C extends { updatedAt?: string }>(chats: C[]) =>
  [...chats].sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? ""))).slice(0, chatsKept);

/** The chats worth caching: all of them until the storage has been found full */
export const cachedChats = <C extends { updatedAt?: string }>(chats: C[]): C[] => (chatsKept === Infinity ? chats : newest(chats));

/** localStorage whose `setItem` cannot throw. `safeToTrim`: does the server hold the chats? */
export function cacheStorage(ls: Pick<Storage, "getItem" | "setItem" | "removeItem">, safeToTrim: () => boolean) {
  return {
    getItem: (k: string) => ls.getItem(k),
    removeItem: (k: string) => ls.removeItem(k),
    setItem(k: string, v: string) {
      try { ls.setItem(k, v); return; } catch { /* full */ }
      while (chatsKept > 0 && safeToTrim()) {
        chatsKept = chatsKept === Infinity ? 1 : 0;
        const d = JSON.parse(v) as { state: { chats?: Array<{ updatedAt?: string }> } };
        d.state.chats = newest(d.state.chats ?? []);
        try { ls.setItem(k, JSON.stringify(d)); return; } catch { /* still too big */ }
      }
      if (!warned) { warned = true; console.warn("[store] browser storage is full; the saved copy on the server is not affected"); }
    },
  };
}
