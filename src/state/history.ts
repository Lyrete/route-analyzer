/** Undo/redo over immutable snapshots of the editable map content. */

export const HISTORY_LIMIT = 10

export interface History<T> {
  past: T[]
  future: T[]
}

/** Shallow equality: snapshots share unchanged arrays/objects by reference. */
function same<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as (keyof T)[]
  return keys.every((k) => a[k] === b[k])
}

/** Records `snapshot` (the state before an edit). Skips duplicates and keeps at most `limit` entries. */
export function pushSnapshot<T extends object>(past: T[], snapshot: T, limit = HISTORY_LIMIT): T[] {
  const last = past[past.length - 1]
  if (last && same(last, snapshot)) return past
  return [...past, snapshot].slice(-limit)
}

/** Steps back. Returns null when there is nothing to undo. */
export function undo<T extends object>(history: History<T>, current: T): (History<T> & { state: T }) | null {
  const past = [...history.past]
  // Entries equal to the current state (e.g. a checkpoint without a following change) are no-ops.
  while (past.length && same(past[past.length - 1], current)) past.pop()
  const state = past.pop()
  if (!state) return null
  return { past, future: [current, ...history.future].slice(0, HISTORY_LIMIT), state }
}

/** Steps forward again. Returns null when there is nothing to redo. */
export function redo<T extends object>(history: History<T>, current: T): (History<T> & { state: T }) | null {
  const [state, ...future] = history.future
  if (!state) return null
  return { past: pushSnapshot(history.past, current), future, state }
}
