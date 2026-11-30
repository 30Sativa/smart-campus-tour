import { describe, expect, it } from 'vitest'
import type { RegistrationSummary } from './api/types'
import { nearTime, openTourDeadline, overviewTodos, recentlyEnded, upcomingAgenda, visitCountdown } from './overview'

// 30/11/2026 10:00 on campus (UTC+7).
const now = Date.parse('2026-11-30T03:00:00Z')
const hours = (h: number) => new Date(now + h * 3_600_000).toISOString()
function registration(id: string, startInHours: number, changes: Partial<RegistrationSummary> = {}): RegistrationSummary {
  return { id, tourId: `tour-${id}`, tourName: `Buổi ${id}`, tourScheduledStartAt: hours(startInHours), tourState: 'SCHEDULED',
    schoolName: 'Trường A', groupName: `Đoàn ${id}`, state: 'SUBMITTED', rowCount: 2, submittedAt: hours(-100), updatedAt: hours(-1), ...changes }
}
const ids = (list: { id: string }[]) => list.map(r => r.id)

describe('overview to-dos', () => {
  it('asks for fixes the Representative can still make, then approved visits starting within a day', () => {
    const todos = overviewTodos([
      registration('soon', 5, { state: 'APPROVED', tourState: 'READY' }),
      registration('fix-later', 96, { state: 'REJECTED', rejectionReason: 'Thiếu email' }),
      registration('fix-first', 50, { state: 'REJECTED', rejectionReason: null }),
      registration('tomorrow-plus', 30, { state: 'APPROVED' }),
      registration('waiting', 5),
    ], now)
    expect(todos.map(todo => `${todo.kind}:${todo.registration.id}`)).toEqual(['fix:fix-first', 'fix:fix-later', 'soon:soon'])
  })
  it('never asks to fix a review expiry or a refusal whose Tour no longer takes changes', () => {
    expect(overviewTodos([
      registration('expired', 10, { state: 'REJECTED', rejectionReason: 'Hết hạn duyệt trước giờ tham quan 24 giờ.' }),
      registration('locked', 10, { state: 'REJECTED', tourState: 'READY', rejectionReason: 'Thiếu email' }),
      registration('started', -1, { state: 'APPROVED', tourState: 'RUNNING' }),
    ], now)).toEqual([])
  })
})

describe('overview agenda', () => {
  it('lists open registrations still ahead or running, earliest first, and leaves closed ones to the ended list', () => {
    const active = [
      registration('later', 72),
      registration('running', -1, { state: 'APPROVED', tourState: 'RUNNING' }),
      registration('next', 20, { state: 'APPROVED' }),
      registration('past', -30, { state: 'APPROVED' }),
      registration('done', -30, { state: 'APPROVED', tourState: 'COMPLETED' }),
      registration('cancelled-tour', 40, { state: 'APPROVED', tourState: 'CANCELLED' }),
      registration('self-cancelled', 40, { state: 'CANCELLED' }),
    ]
    expect(ids(upcomingAgenda(active, now))).toEqual(['running', 'next', 'later'])
    expect(ids(recentlyEnded(active))).toEqual(['done', 'cancelled-tour', 'self-cancelled'])
  })
})

describe('overview wording', () => {
  it('counts whole campus days, not 24-hour spans', () => {
    expect(visitCountdown('2026-11-30T10:00:00Z', now)).toBe('Hôm nay')
    // 01/12 00:30 on campus is tomorrow although it is still 30/11 in UTC.
    expect(visitCountdown('2026-11-30T17:30:00Z', now)).toBe('Ngày mai')
    expect(visitCountdown('2026-12-06T02:00:00Z', now)).toBe('Còn 6 ngày')
    expect(nearTime('2026-11-30T10:00:00Z', now)).toBe('17:00 hôm nay')
    expect(nearTime('2026-12-01T01:00:00Z', now)).toBe('08:00 ngày mai')
    expect(nearTime('2026-12-03T01:00:00Z', now)).toBe('03/12/2026 08:00')
  })
  it('flags an open Tour whose registration closes within a day, using the server deadline when sent', () => {
    expect(openTourDeadline({ scheduledStartAt: hours(60) }, now)).toEqual({ urgent: true, text: 'Đóng đăng ký lúc 22:00 hôm nay' })
    expect(openTourDeadline({ scheduledStartAt: hours(20), registrationClosesAt: hours(18) }, now)).toEqual({ urgent: true, text: 'Đóng đăng ký lúc 04:00 ngày mai' })
    expect(openTourDeadline({ scheduledStartAt: '2026-12-07T01:00:00Z' }, now)).toEqual({ urgent: false, text: 'Hạn đăng ký 05/12/2026 08:00' })
  })
})
