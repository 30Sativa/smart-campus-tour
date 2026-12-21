import { describe, expect, it } from 'vitest'
import { nextSeen, unseenBadges, type NavCount } from './nav-badge-seen'

const counts = (pois: number, routes: number): Record<string, NavCount> => ({
  '/technical/pois': { value: pois, label: (n) => `${n} POI` },
  '/technical/route-tests': { value: routes, label: (n) => `${n} tuyến` },
})

describe('menu badges seen', () => {
  it('shows everything waiting before the page was ever opened', () => {
    expect(unseenBadges({}, counts(7, 1))['/technical/pois']).toEqual({ value: 7, label: '7 POI', tone: 'info' })
  })

  it('takes the badge off the page that is open, not the others', () => {
    const seen = nextSeen({}, counts(7, 1), '/technical/pois')
    expect(seen).toEqual({ '/technical/pois': 7, '/technical/route-tests': 0 })
    expect(unseenBadges(seen, counts(7, 1))['/technical/pois'].value).toBe(0)
    expect(unseenBadges(seen, counts(7, 1))['/technical/route-tests'].value).toBe(1)
  })

  it('shows only what was sent after the visit', () => {
    const seen = nextSeen({}, counts(7, 0), '/technical/pois')
    expect(unseenBadges(nextSeen(seen, counts(9, 0), null), counts(9, 0))['/technical/pois'].value).toBe(2)
  })

  it('remembers a queue that got shorter, so the next one sent shows', () => {
    const seen = nextSeen(nextSeen({}, counts(7, 0), '/technical/pois'), counts(5, 0), null)
    expect(seen['/technical/pois']).toBe(5)
    expect(unseenBadges(seen, counts(6, 0))['/technical/pois'].value).toBe(1)
  })
})
