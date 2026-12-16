import { describe, expect, it } from 'vitest'

const SOURCES = import.meta.glob<string>(['../../**/*.tsx', '!../../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true })

/** Every placeholder string literal in the app source, with where it sits. */
function placeholders() {
  const found: { at: string; text: string }[] = []
  const attribute = /[pP]laceholder(?:=\{?|:\s*)([^\n]*)/
  const literal = /(['"`])((?:(?!\1).)*)\1/g
  for (const [path, source] of Object.entries(SOURCES)) {
    source.split('\n').forEach((line, index) => {
      const value = attribute.exec(line)?.[1]
      if (!value) return
      for (const [, , text] of value.matchAll(literal)) found.push({ at: `${path}:${index + 1}`, text })
    })
  }
  return found
}

/**
 * One wording for sample values: "Ví dụ: <mẫu>", no closing full stop. Samples stay generic
 * (Phòng thực hành A, Nguyễn Văn A, example.com) so they never read as a record that already exists.
 */
describe('placeholder wording', () => {
  it('every example placeholder is written "Ví dụ: …" without a closing full stop', () => {
    const examples = placeholders().filter(({ text }) => /^\s*(ví dụ|vd\b)/i.test(text))
    expect(examples.length).toBeGreaterThan(30)
    expect(examples.filter(({ text }) => !/^Ví dụ: \S.*[^.…\s]$/.test(text) && !text.includes('${')).map(({ at, text }) => `${at} ${text}`)).toEqual([])
  })

  it('no example names a real room, robot or date from the campus data', () => {
    const real = /Cô Hương|phòng \d{3}|\d{1,2}\/\d{1,2}|sảnh [A-Z]\b|amr_\d/i
    expect(placeholders().filter(({ text }) => real.test(text)).map(({ at, text }) => `${at} ${text}`)).toEqual([])
  })
})
