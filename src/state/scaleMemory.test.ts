import { describe, expect, it, vi } from 'vitest'
import { recallScale, rememberScale } from './scaleMemory'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

describe('scale memory', () => {
  it('recalls a remembered scale by file name', () => {
    const storage = memoryStorage()
    rememberScale('sprint.pdf', 5000, storage)
    expect(recallScale('sprint.pdf', storage)).toBe(5000)
    expect(recallScale('other.pdf', storage)).toBeNull()
  })

  it('ignores corrupt data and invalid scales', () => {
    const storage = memoryStorage()
    storage.setItem('route-analyzer:scales', '{not json')
    expect(recallScale('a.pdf', storage)).toBeNull()
    storage.setItem('route-analyzer:scales', JSON.stringify({ 'a.pdf': { scale: -1 }, 'b.pdf': 'x' }))
    expect(recallScale('a.pdf', storage)).toBeNull()
    expect(recallScale('b.pdf', storage)).toBeNull()
    rememberScale('c.pdf', Number.NaN, storage)
    expect(recallScale('c.pdf', storage)).toBeNull()
  })

  it('never throws when storage fails', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('quota')
      },
    }
    expect(recallScale('a.pdf', broken)).toBeNull()
    expect(() => rememberScale('a.pdf', 4000, broken)).not.toThrow()
  })

  it('keeps the 100 most recently used maps', () => {
    const storage = memoryStorage()
    vi.useFakeTimers()
    for (let i = 0; i < 101; i++) {
      vi.setSystemTime(1000 + i)
      rememberScale(`map-${i}.pdf`, 4000, storage)
    }
    vi.useRealTimers()
    expect(recallScale('map-0.pdf', storage)).toBeNull()
    expect(recallScale('map-1.pdf', storage)).toBe(4000)
    expect(recallScale('map-100.pdf', storage)).toBe(4000)
  })
})
