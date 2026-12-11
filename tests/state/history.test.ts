import { describe, expect, it } from 'vitest'
import { type History, pushSnapshot, redo, undo } from '@/state/history'

interface Snap {
  items: number[]
}

const snap = (...items: number[]): Snap => ({ items })

describe('pushSnapshot', () => {
  it('keeps at most 10 entries', () => {
    let past: Snap[] = []
    for (let i = 0; i < 12; i++) past = pushSnapshot(past, snap(i))
    expect(past).toHaveLength(10)
    expect(past[0].items).toEqual([2])
  })

  it('skips a snapshot equal to the last one', () => {
    const s = snap(1)
    const past = pushSnapshot([s], { items: s.items })
    expect(past).toHaveLength(1)
  })
})

describe('undo / redo', () => {
  it('steps back and forth', () => {
    const a = snap()
    const b = snap(1)
    const c = snap(1, 2)
    // Edits: a → b → c
    let h: History<Snap> = { past: [a, b], future: [] }
    const u1 = undo(h, c)!
    expect(u1.state).toBe(b)
    const u2 = undo(u1, u1.state)!
    expect(u2.state).toBe(a)
    expect(undo(u2, u2.state)).toBeNull()

    const r1 = redo(u2, u2.state)!
    expect(r1.state).toBe(b)
    const r2 = redo(r1, r1.state)!
    expect(r2.state).toBe(c)
    expect(redo(r2, r2.state)).toBeNull()
    h = r2
    expect(h.past.map((s) => s.items)).toEqual([[], [1]])
  })

  it('skips no-op checkpoints equal to the current state', () => {
    const a = snap()
    const b = snap(1)
    const u = undo({ past: [a, b], future: [] }, b)!
    expect(u.state).toBe(a)
  })

  it('a new edit after undo clears what could be redone', () => {
    const a = snap()
    const b = snap(1)
    const u = undo({ past: [a], future: [] }, b)!
    expect(u.future).toEqual([b])
    // The store clears `future` when recording a new edit.
    const after: History<Snap> = { past: pushSnapshot(u.past, u.state), future: [] }
    expect(redo(after, snap(9))).toBeNull()
  })
})
