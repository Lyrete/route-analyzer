import { describe, expect, it } from 'vitest'
import { readPreference, resolveTheme, THEME_STORAGE_KEY } from '@/theme/theme'

const storageWith = (value: string | null) => ({ getItem: () => value, setItem: () => {} })

describe('resolveTheme', () => {
  it('follows the system until a theme is chosen', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
})

describe('readPreference', () => {
  it('reads a stored choice', () => {
    expect(readPreference(storageWith('dark'))).toBe('dark')
    expect(readPreference(storageWith('light'))).toBe('light')
  })

  it('falls back to the system theme when missing, invalid or unreadable', () => {
    expect(readPreference(storageWith(null))).toBe('system')
    expect(readPreference(storageWith('purple'))).toBe('system')
    expect(
      readPreference({
        getItem: () => {
          throw new Error('denied')
        },
        setItem: () => {},
      }),
    ).toBe('system')
    expect(THEME_STORAGE_KEY).toBe('route-analyzer:theme')
  })
})
