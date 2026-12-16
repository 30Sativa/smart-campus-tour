import { describe, expect, it } from 'vitest'

const SOURCES = import.meta.glob<string>(['../../**/*.tsx', '!../../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true })

/**
 * Placeholder text says what to type ("Nhập …", "Ghi …", "Tìm …"), never a sample value.
 * A sample like "Ví dụ: Phòng Cô Hương" reads as data that already exists and gets copied into the wrong record.
 */
describe('placeholder wording', () => {
  it('no input or dialog placeholder starts with "Ví dụ"', () => {
    const offenders: string[] = []
    const placeholder = /[pP]laceholder(?:=\{?|:\s*)[^\n]*?['"`]\s*(?:Ví dụ|VD:)/
    for (const [path, source] of Object.entries(SOURCES)) {
      source.split('\n').forEach((line, index) => { if (placeholder.test(line)) offenders.push(`${path}:${index + 1}`) })
    }
    expect(offenders).toEqual([])
  })
})
