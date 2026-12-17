import { describe, expect, it } from 'vitest'
import { errorMessage } from '@/lib/utils'

describe('errorMessage', () => {
  it('uses an Error’s message and stringifies anything else', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom')
    expect(errorMessage('plain')).toBe('plain')
    expect(errorMessage(42)).toBe('42')
  })
})
