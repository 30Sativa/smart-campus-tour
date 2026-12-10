import { describe, expect, it } from 'vitest'
import type { ReviewSummary, StaffEmailChange } from '../../administration/registrations/types'
import type { PendingReissueRequest, PendingResendRequest } from '../../registrations/invitations/api'
import { buildRegistrationAttention } from './registration-attention'

const HOUR = 3_600_000
const now = Date.parse('2026-12-05T03:00:00Z')
const at = (ms: number) => new Date(now + ms).toISOString()

const reg = (over: Partial<ReviewSummary> = {}): ReviewSummary => ({
  id: 'r1', tourId: 't1', tourName: 'Tour sáng', tourScheduledStartAt: at(30 * HOUR), tourState: 'SCHEDULED',
  schoolName: 'THPT A', groupName: 'Lớp 12A', state: 'SUBMITTED', rowCount: 3, representativeName: 'Đại diện A',
  submittedAt: at(-2 * HOUR), updatedAt: at(-2 * HOUR), ...over,
})
const change = (over: Partial<StaffEmailChange> = {}): StaffEmailChange => ({
  id: 'e1', registrationId: 'r9', rowNumber: 2, currentEmail: 'cu@example.com', proposedEmail: 'moi@example.com',
  createdAt: at(-HOUR), expiresAt: at(20 * HOUR), canReview: true, ...over,
} as StaffEmailChange)

const none = { pendingTotal: 0, newest: undefined, emailChanges: [], closing: [], now }

describe('buildRegistrationAttention', () => {
  it('stays empty when nothing waits, and while the total is unknown', () => {
    expect(buildRegistrationAttention(none)).toEqual([])
    expect(buildRegistrationAttention({ ...none, pendingTotal: null })).toEqual([])
  })

  it('counts waiting registrations and names the newest, linking to the newest-first queue', () => {
    const [item] = buildRegistrationAttention({ ...none, pendingTotal: 4, newest: reg() })
    expect(item).toMatchObject({ id: 'registrations-pending', tone: 'info', headline: '4 đăng ký chờ duyệt', to: '/staff/manage/registrations/pending?sort=-submittedAt' })
    expect(item.detail).toBe('Mới nhất: Lớp 12A (THPT A), gửi 2 giờ trước.')
  })

  it('counts email changes, points at the one expiring first, and turns urgent within three hours', () => {
    const later = change({ id: 'e2', registrationId: 'r-late', expiresAt: at(30 * HOUR) })
    const [calm] = buildRegistrationAttention({ ...none, emailChanges: [later, change()] })
    expect(calm).toMatchObject({ id: 'email-changes', tone: 'warn', headline: '2 yêu cầu đổi email chờ duyệt', to: '/staff/manage/registrations/pending?review=r9' })
    const [urgent] = buildRegistrationAttention({ ...none, emailChanges: [change({ expiresAt: at(2 * HOUR) })] })
    expect(urgent).toMatchObject({ tone: 'danger', headline: 'Một yêu cầu đổi email chờ duyệt' })
  })

  it('warns about a review closing 24 hours before its Tour, earliest first, urgent within three hours', () => {
    // Tour at +30 h closes at +6 h; Tour at +26 h closes at +2 h.
    const items = buildRegistrationAttention({ ...none, closing: [reg(), reg({ id: 'r2', groupName: 'Lớp 11B', tourScheduledStartAt: at(26 * HOUR) })] })
    expect(items[0]).toMatchObject({ id: 'registrations-closing', tone: 'danger', headline: '2 đăng ký sắp hết hạn duyệt', to: '/staff/manage/registrations/pending?review=r2' })
    expect(items[0].detail).toMatch(/^Gần nhất: Lớp 11B \(THPT A\), hạn duyệt /)
    expect(buildRegistrationAttention({ ...none, closing: [reg()] })[0].tone).toBe('warn')
  })

  it('leaves out a review that has already closed', () => {
    expect(buildRegistrationAttention({ ...none, closing: [reg({ tourScheduledStartAt: at(23 * HOUR) })] })).toEqual([])
  })

  it('orders the work: closing reviews, then email changes, then waiting registrations', () => {
    const ids = buildRegistrationAttention({ pendingTotal: 1, newest: reg(), emailChanges: [change()], closing: [reg()], now }).map(item => item.id)
    expect(ids).toEqual(['registrations-closing', 'email-changes', 'registrations-pending'])
  })
})

describe('new-code requests (ADR-0086)', () => {
  const ask = (over: Partial<PendingReissueRequest> = {}): PendingReissueRequest => ({
    requestId: 'q1', registrationId: 'r7', invitationId: 'i1', rowNumber: 3, displayName: 'Phòng A', reason: 'CODE_LEAKED',
    requestedAt: at(-HOUR), tourName: 'Tour sáng', tourStartAt: at(30 * HOUR), canReview: true, ...over,
  })

  it('counts requests and opens the one whose Tour starts first', () => {
    const later = ask({ requestId: 'q2', registrationId: 'r-late', tourStartAt: at(50 * HOUR) })
    const [item] = buildRegistrationAttention({ ...none, reissueRequests: [later, ask()] })
    expect(item).toMatchObject({ id: 'reissue-requests', tone: 'warn', headline: '2 yêu cầu cấp mã mới chờ duyệt', to: '/staff/manage/registrations/pending?review=r7' })
    expect(item.detail).toContain('dòng 3 (Phòng A), Mã bị lộ')
  })

  it('turns urgent when the Tour starts within three hours, and stays quiet with none', () => {
    const [urgent] = buildRegistrationAttention({ ...none, reissueRequests: [ask({ tourStartAt: at(2 * HOUR) })] })
    expect(urgent).toMatchObject({ tone: 'danger', headline: 'Một yêu cầu cấp mã mới chờ duyệt' })
    expect(buildRegistrationAttention({ ...none, reissueRequests: [] })).toEqual([])
  })
})

describe('resend requests (ADR-0089)', () => {
  const ask = (over: Partial<PendingResendRequest> = {}): PendingResendRequest => ({
    requestId: 'q1', registrationId: 'r8', invitationId: 'i1', rowNumber: 4, displayName: 'Nguyễn An',
    requestedAt: at(-HOUR), tourName: 'Tour sáng', tourStartAt: at(30 * HOUR), canReview: true, ...over,
  })

  it('counts requests, opens the one whose Tour starts first, and turns urgent within three hours', () => {
    const later = ask({ requestId: 'q2', registrationId: 'r-late', tourStartAt: at(50 * HOUR) })
    const [item] = buildRegistrationAttention({ ...none, resendRequests: [later, ask()] })
    expect(item).toMatchObject({ id: 'resend-requests', tone: 'warn', subject: 'Gửi lại email',
      headline: '2 yêu cầu gửi lại email lời mời', to: '/staff/manage/registrations/pending?review=r8' })
    expect(item.detail).toContain('dòng 4 (Nguyễn An)')
    expect(item.detail).toContain('Đại diện đã tự gửi lại 3 lần trong 24 giờ.')
    const [urgent] = buildRegistrationAttention({ ...none, resendRequests: [ask({ tourStartAt: at(2 * HOUR) })] })
    expect(urgent).toMatchObject({ tone: 'danger', headline: 'Một yêu cầu gửi lại email lời mời' })
    expect(buildRegistrationAttention({ ...none, resendRequests: [] })).toEqual([])
  })
})
