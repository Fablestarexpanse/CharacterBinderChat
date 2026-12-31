/**
 * The fields of `after` that differ from `before`. An editor saves these and nothing
 * else: writing every field back would undo what an agent or another device changed
 * in the meantime.
 */
export function changedFields<T extends object>(before: T, after: T): Partial<T> {
  return Object.fromEntries(Object.entries(after).filter(([k, v]) =>
    JSON.stringify(v) !== JSON.stringify((before as Record<string, unknown>)[k]))) as Partial<T>;
}
