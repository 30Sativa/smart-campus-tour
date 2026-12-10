import { describe, expect, it } from 'vitest'
import { defaultDwellSeconds, estimatedNarrationSeconds, narrationCharacters } from './narration-estimate'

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

  it('starts a ticked stop with its narration plus a margin, between 30 seconds and the maximum dwell', () => {
    expect(defaultDwellSeconds(null, false, 300)).toBe(30)
    expect(defaultDwellSeconds(null, true, 300)).toBe(30)
    expect(defaultDwellSeconds(10, false, 300)).toBe(30)
    expect(defaultDwellSeconds(45, false, 300)).toBe(60)
    expect(defaultDwellSeconds(45, true, 300)).toBe(65)
    expect(defaultDwellSeconds(290, false, 300)).toBe(300)
    expect(defaultDwellSeconds(320, false, 300)).toBe(300)
  })
})
