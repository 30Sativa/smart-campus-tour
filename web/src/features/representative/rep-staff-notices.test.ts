import { describe, expect, it } from 'vitest'
import { toRepStaffNotice, toRepStaffNotices, type RepStaffNotification } from './rep-staff-notices'

const n = (over: Partial<RepStaffNotification>): RepStaffNotification => ({ id: 7, occurredAt: '2026-12-01T03:00:00Z', action: 'INVITATION_REISSUE_REQUEST_DECIDED',
  resultCode: 'ACCEPTED', registrationId: 'reg-1', tourName: 'Buổi sáng', tourScheduledStartAt: '2026-12-10T02:00:00Z', groupName: 'Lớp 12A', rowName: 'Trần Bình', reason: null, ...over })

describe('toRepStaffNotice', () => {
  it('words every Staff decision the Representative hears, each linking to its registration', () => {
    const cases: [Partial<RepStaffNotification>, string, string][] = [
      [{}, 'ok', 'Staff đã duyệt yêu cầu cấp mã mới'],
      [{ resultCode: 'REJECTED', reason: 'CODE_STILL_VALID' }, 'bad', 'Yêu cầu cấp mã mới bị từ chối'],
      [{ action: 'INVITATION_REISSUE', resultCode: 'OK' }, 'info', 'Staff đã cấp mã mời mới'],
      [{ action: 'INVITATION_REVOKE', resultCode: 'OK' }, 'bad', 'Staff đã thu hồi mã mời'],
      [{ action: 'ROSTER_EMAIL_CHANGE_ACCEPTED', resultCode: 'SUCCESS' }, 'ok', 'Yêu cầu đổi email được chấp nhận'],
      [{ action: 'ROSTER_EMAIL_CHANGE_REJECTED', resultCode: 'SUCCESS' }, 'bad', 'Yêu cầu đổi email bị từ chối'],
    ]
    for (const [over, tone, title] of cases) {
      const notice = toRepStaffNotice(n(over))!
      expect(notice).toMatchObject({ id: 'staff-7', tone, title, subject: 'Buổi sáng, Lớp 12A', to: '/dai-dien/dang-ky/reg-1', at: '2026-12-01T03:00:00Z' })
      expect(notice.detail).toContain('Lời mời của Trần Bình')
    }
  })

  it('names the listed rejection reason, and falls back for an unknown one', () => {
    expect(toRepStaffNotice(n({ resultCode: 'REJECTED', reason: 'CODE_STILL_VALID' }))!.detail).toContain('Mã hiện tại vẫn dùng được.')
    expect(toRepStaffNotice(n({ resultCode: 'REJECTED', reason: 'NEW_CODE' }))!.detail).toContain('Lý do khác.')
  })

  it('words a Staff answer to a resend request (ADR-0088)', () => {
    const resend = { action: 'INVITATION_RESEND_REQUEST_DECIDED' }
    expect(toRepStaffNotice(n({ ...resend }))).toMatchObject({ tone: 'ok', title: 'Staff đã gửi lại email lời mời' })
    const rejected = toRepStaffNotice(n({ ...resend, resultCode: 'REJECTED', reason: 'ALREADY_SENT' }))!
    expect(rejected).toMatchObject({ tone: 'bad', title: 'Yêu cầu gửi lại bị từ chối' })
    expect(rejected.detail).toBe('Lời mời của Trần Bình: Email đã gửi, nhờ người nhận kiểm tra cả thư rác. Mã hiện tại vẫn dùng được.')
    expect(toRepStaffNotice(n({ ...resend, resultCode: 'REJECTED', reason: 'X' }))!.detail).toContain('Lý do khác.')
    expect(toRepStaffNotice(n({ ...resend, resultCode: 'WITHDRAWN' }))).toBeNull()
  })

  it('says "Một lời mời" when the row has no name, and leaves out what it does not know', () => {
    expect(toRepStaffNotice(n({ rowName: null }))!.detail).toMatch(/^Một lời mời:/)
    expect(toRepStaffNotice(n({ resultCode: 'PENDING' }))).toBeNull()
    expect(toRepStaffNotices([n({ action: 'INVITATION_ISSUE' }), n({ id: 8 })]).map((x) => x.id)).toEqual(['staff-8'])
  })
})
