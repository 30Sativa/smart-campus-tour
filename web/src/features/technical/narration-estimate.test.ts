import { describe, expect, it } from 'vitest'
import { estimatedNarrationSeconds, narrationCharacters } from './narration-estimate'

describe('narration estimate (ADR-0076)', () => {
  it('rounds characters / pace up, at 10 characters per second by default', () => {
    expect(estimatedNarrationSeconds(300)).toBe(30)
    expect(estimatedNarrationSeconds(301)).toBe(31)
    expect(estimatedNarrationSeconds(301, 5)).toBe(61)
  })

  it('has no estimate without text', () => {
    expect(estimatedNarrationSeconds(0)).toBeNull()
    expect(estimatedNarrationSeconds(narrationCharacters('   '))).toBeNull()
    expect(estimatedNarrationSeconds(narrationCharacters(null))).toBeNull()
  })

  it('counts NFC characters without surrounding space, like the server', () => {
    expect(narrationCharacters('  Thư viện\n'.normalize('NFD'))).toBe(8)
  })
})
