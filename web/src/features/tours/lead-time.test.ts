import { describe, expect, it } from 'vitest'
import { LEAD_TIME_HINT, TOUR_LEAD_TIME_MS, firstBookableDay, leadTimeBoundaryDay } from './lead-time'

// 03/01/2099 campus time: Tours start 08:15 (01:15Z) and 13:15 (06:15Z).
const shifts = [{ tourStartsAt: '2099-01-03T01:15:00Z' }, { tourStartsAt: '2099-01-03T06:15:00Z' }]
const at = (iso: string) => new Date(iso).getTime()

describe('Tour lead time', () => {
  it('is the 72 hours the server checks, and says so', () => {
    expect(TOUR_LEAD_TIME_MS).toBe(72 * 3600_000)
    expect(LEAD_TIME_HINT).toBe('Cần đặt trước ít nhất 72 giờ')
  })

  it('ends on the campus day 72 hours from now, not the UTC one', () => {
    // 23:30Z on 30/12 is 06:30 on 31/12 campus time; 72 hours later is 03/01.
    expect(leadTimeBoundaryDay(at('2098-12-30T23:30:00Z'))).toBe('2099-01-03')
  })

  it('keeps the boundary day while one shift still starts at least 72 hours away, the exact edge included', () => {
    expect(firstBookableDay(at('2098-12-31T03:00:00Z'), shifts)).toBe('2099-01-03')
    expect(firstBookableDay(at('2098-12-31T06:15:00Z'), shifts)).toBe('2099-01-03')
  })

  it('moves to the next day once every shift of the boundary day starts inside 72 hours', () => {
    expect(firstBookableDay(at('2098-12-31T06:15:00.001Z'), shifts)).toBe('2099-01-04')
    expect(firstBookableDay(at('2098-12-31T03:00:00Z'), [])).toBe('2099-01-04')
    // Across a month end.
    expect(firstBookableDay(at('2099-01-28T10:00:00Z'), [{ tourStartsAt: '2099-01-31T06:15:00Z' }])).toBe('2099-02-01')
  })

  it('leaves the boundary day open until its shifts are known', () => {
    expect(firstBookableDay(at('2098-12-31T07:00:00Z'), undefined)).toBe('2099-01-03')
  })
})
