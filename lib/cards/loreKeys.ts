// A lore entry keeps its keywords in one comma-separated field, as you type them.
// A keyword that has a comma itself ("Washington, D.C.") is written in quotes there.

export const splitKeys = (field: string): string[] =>
  [...field.matchAll(/\s*"([^"]*,[^"]*)"\s*(?=,|$)|[^,]+/g)].map((m) => (m[1] ?? m[0]).trim()).filter(Boolean);

export const joinKeys = (keys: string[]): string =>
  keys.map((k) => (k.includes(",") ? `"${k.replaceAll('"', "")}"` : k)).join(", ");

const norm = (s: string | undefined) => (s ?? "").trim();
type BookLike = { name: string; entries: Array<{ key: string; value: string }> };
const signature = (b: BookLike) =>
  b.entries.map((e) => `${norm(e.key).toLowerCase()}\u0000${norm(e.value)}`).sort().join("\u0001");

/** Which of `among` is this very book: the same name and entries, in any order. */
export function sameBook(book: BookLike, among: Array<BookLike & { id: string }>): string | undefined {
  const want = signature(book);
  return among.find((b) => norm(b.name) === norm(book.name) && b.entries.length === book.entries.length && signature(b) === want)?.id;
}
