import { describe, expect, it, vi } from 'vitest'
import { mapKey, recallScale, rememberScale } from '@/state/scaleMemory'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

describe('mapKey', () => {
  it('uses the PDF fingerprint, falling back to the file name', () => {
    expect(mapKey('abc123', 'sprint.pdf')).toBe('id:abc123')
    expect(mapKey(null, 'sprint.pdf')).toBe('name:sprint.pdf')
  })
})

describe('scale memory', () => {
  it('recalls by map identity, not by file name', () => {
    const storage = memoryStorage()
    rememberScale(mapKey('abc', 'sprint.pdf'), 5000, 'sprint.pdf', storage)
    // Renamed copy: same PDF ID.
    expect(recallScale(mapKey('abc', 'copy of sprint.pdf'), storage)).toBe(5000)
    // Another PDF that reuses the name.
    expect(recallScale(mapKey('def', 'sprint.pdf'), storage)).toBeNull()
  })

  it('ignores corrupt data and invalid scales', () => {
    const storage = memoryStorage()
    storage.setItem('route-analyzer:scales:v2', '{not json')
    expect(recallScale('id:a', storage)).toBeNull()
    storage.setItem('route-analyzer:scales:v2', JSON.stringify({ 'id:a': { scale: -1 }, 'id:b': 'x' }))
    expect(recallScale('id:a', storage)).toBeNull()
    expect(recallScale('id:b', storage)).toBeNull()
    rememberScale('id:c', Number.NaN, undefined, storage)
    expect(recallScale('id:c', storage)).toBeNull()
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
    expect(recallScale('id:a', broken)).toBeNull()
    expect(() => rememberScale('id:a', 4000, undefined, broken)).not.toThrow()
  })

  it('keeps the 100 most recently used maps', () => {
    const storage = memoryStorage()
    vi.useFakeTimers()
    for (let i = 0; i < 101; i++) {
      vi.setSystemTime(1000 + i)
      rememberScale(`id:${i}`, 4000, undefined, storage)
    }
    vi.useRealTimers()
    expect(recallScale('id:0', storage)).toBeNull()
    expect(recallScale('id:1', storage)).toBe(4000)
    expect(recallScale('id:100', storage)).toBe(4000)
  })
})
