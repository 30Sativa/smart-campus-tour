import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { RegistrationTrack } from './RegistrationTrack'

const steps = () => screen.getAllByRole('listitem').map(item => ({ text: item.textContent, status: item.className.replace(/.*rep-track-step--/, ''), current: item.getAttribute('aria-current') }))

describe('RegistrationTrack', () => {
  it('marks review done and the visit day current once a row is approved', () => {
    render(<RegistrationTrack state="APPROVED" tourState="SCHEDULED" submittedAt="2026-11-20T03:00:00Z" reviewedAt="2026-11-22T03:00:00Z" scheduledStartAt="2026-12-06T02:00:00Z" />)
    expect(screen.getByRole('list', { name: 'Tiến trình đăng ký' })).toBeInTheDocument()
    expect(steps()).toEqual([
      { text: 'Đã gửi20/11/2026', status: 'done', current: null },
      { text: 'Có dòng đã duyệt22/11/2026', status: 'done', current: null },
      { text: 'Ngày tham quan06/12/2026', status: 'current', current: 'step' },
    ])
  })
  it('keeps the review current while Đại học FPT is still reviewing', () => {
    render(<RegistrationTrack state="SUBMITTED" tourState="SCHEDULED" />)
    expect(steps().map(step => step.status)).toEqual(['done', 'current', 'todo'])
    expect(screen.getByText('Đại học FPT đang xét')).toBeInTheDocument()
  })
  it('stops at the refusal or a cancelled Tour instead of implying the visit goes ahead', () => {
    const { unmount } = render(<RegistrationTrack state="REJECTED" tourState="SCHEDULED" />)
    expect(steps().map(step => step.status)).toEqual(['done', 'stopped', 'todo'])
    unmount()
    render(<RegistrationTrack state="APPROVED" tourState="CANCELLED" />)
    expect(steps().map(step => step.status)).toEqual(['done', 'done', 'stopped'])
    expect(screen.getByText('Buổi đã hủy')).toBeInTheDocument()
  })
})
