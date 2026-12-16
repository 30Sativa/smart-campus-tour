import { describe, expect, it } from 'vitest'

const SOURCES = import.meta.glob<string>(['../../**/*.tsx', '!../../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true })

/**
 * Representative and Student have their own look (`Callout`, `st-session-error`, see their design.md),
 * and sign-in has `auth-alert`, so only the consoles (Admin, Staff, Technical, account) are held to `Notice`.
 */
const OWN_LOOK = /\/(features|routes)\/(representative|student)\/|\/auth\//

/** Files left out, each with why. */
const SKIPPED = [
  // Map retirement and the maps page are being reworked on another branch; converting them now would collide.
  'features/technical/MapAreaDialogs.tsx',
  'features/technical/RetireMapDialog.tsx',
  'routes/technical/TechnicalMapsPage.tsx',
  // A hint under one scan status line, sized to that line rather than a panel.
  'routes/technical/TechnicalMappingSessionPage.tsx',
  // The version list's own failed-load state: centred in the table like LoadErrorPanel, not a line in a panel.
  'features/technical/MapVersionTable.tsx',
]

/** The danger and warn fills of the status-tone scale and the older copies of them. */
const TINT = /bg-(\[#(fff1ef|fff4f2|fff6f4|fffaf0|fbeeec|fff8e6)\]|amber-50\b)/

function handMadeAlerts() {
  const found: string[] = []
  for (const [path, source] of Object.entries(SOURCES)) {
    if (OWN_LOOK.test(path) || path.endsWith('components/ui/Notice.tsx')) continue
    if (SKIPPED.some(file => path.endsWith(file))) continue
    source.split('\n').forEach((line, index) => {
      if (line.includes('role="alert"') && TINT.test(line)) found.push(`${path}:${index + 1}`)
    })
  }
  return found
}

describe('one inline notice in the consoles', () => {
  it('a tinted warning or error line inside a console panel or dialog is a Notice, not a hand-made box', () => {
    expect(handMadeAlerts()).toEqual([])
  })

  it('every skipped file still exists, so a stale entry does not hide a new box', () => {
    const paths = Object.keys(SOURCES)
    expect(SKIPPED.filter(file => !paths.some(path => path.endsWith(file)))).toEqual([])
  })
})
