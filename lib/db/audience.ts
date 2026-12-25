// ─── Who knows a memory ───────────────────────────────────────────────────────
// `known_to` on facts, cards, commitments and entities. [] means everyone (all
// direct-chat memory, what you type in by hand, and rows from before attendance
// was kept). Otherwise only the listed ids. "player" is in every group list,
// because you see every scene, so it never decides anything here.

export const knows = (knownTo: string[], id: string) => knownTo.length === 0 || knownTo.includes(id);

/** Does everyone in `who` already know something known to `knownTo`? */
export const covers = (knownTo: string[], who: string[]) =>
  knownTo.length === 0 || (who.length > 0 && who.every((id) => id === "player" || knownTo.includes(id)));

/** Is there a character who is in both lists? */
export const overlaps = (a: string[], b: string[]) =>
  a.length === 0 || b.length === 0 || a.some((id) => id !== "player" && b.includes(id));

/** Everyone in either list. Everyone and someone is everyone. */
export const union = (a: string[], b: string[]) => (a.length && b.length ? [...new Set([...a, ...b])] : []);

/** Said after something a character knows, so they know who does not: " (Elias was not there)", or nothing. */
export const notThere = (names: string[]) =>
  names.length ? ` (${names.join(" and ")} ${names.length > 1 ? "were" : "was"} not there)` : "";

/** Those in `from` who are not in `who`, as a list of its own, or null when nobody is left. */
export function without(from: string[], who: string[]): string[] | null {
  const left = who.length ? from.filter((id) => id !== "player" && !who.includes(id)) : [];
  return left.length ? [...left, "player"] : null;
}
