import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ApiError } from '../../../api/client'
import { VOTE_PAUSED_TEXT, type BallotPhase, type StopTwinView } from '../../tour-vote/vote'
import type { PoiDetail } from '../student-types'
import { StopCard } from './StopCard'

const poi: PoiDetail = { id: 'b', title: 'Thư viện', order: 2, description: 'Năm tầng sách.', stopId: 'sb' }
const votable: StopTwinView = { state: 'VOTABLE', votes: 3, mine: false, lockReason: null }

function show(overrides: Partial<Parameters<typeof StopCard>[0]> = {}, phase: BallotPhase = 'OPEN') {
  const props = { poi, view: votable, phase, mine: false, pending: false, error: null, onVote: vi.fn(), shared: false, onClose: vi.fn(), ...overrides }
  render(<StopCard {...props} />)
  return props
}

describe('StopCard (ADR-0091)', () => {
  it('votes for a stop the open ballot takes votes for', () => {
    const props = show()
    expect(screen.getByRole('dialog', { name: 'Thư viện' })).toHaveFocus()
    expect(screen.getByText('3 phiếu')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Bầu điểm này' }))
    expect(props.onVote).toHaveBeenCalledOnce()
    expect(screen.queryByText('Một phiếu cho cả phòng')).not.toBeInTheDocument()
  })

  it('offers no vote outside OPEN or on a stop that is not a candidate', () => {
    show({}, 'CLOSING')
    expect(screen.queryByRole('button', { name: /Bầu/ })).not.toBeInTheDocument()
    document.body.innerHTML = ''
    show({ view: { state: 'NEXT', votes: null, mine: false, lockReason: null } })
    expect(screen.queryByRole('button', { name: /Bầu/ })).not.toBeInTheDocument()
    expect(screen.getByText('Điểm tiếp theo')).toBeInTheDocument()
  })

  it('says the vote is paused while the fallback video plays', () => {
    show({}, 'PAUSED')
    expect(screen.getByText(VOTE_PAUSED_TEXT)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Bầu/ })).not.toBeInTheDocument()
  })

  it('speaks for the whole room on a shared row and marks the room vote', () => {
    show({ shared: true, mine: true })
    expect(screen.getByText('Một phiếu cho cả phòng')).toBeInTheDocument()
    expect(screen.getByText(/Phòng đã bầu điểm này/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Đã bầu điểm này' })).toBeDisabled()
  })

  it('shows a refused vote in the viewer words', () => {
    show({ error: new ApiError(409, JSON.stringify({ errors: { code: 'VOTE_CLOSED' } })) })
    expect(screen.getByRole('alert')).toHaveTextContent('Đã hết giờ bầu chọn ở điểm này')
  })

  it('asks the AI only when offered, and closes on Esc giving focus back', () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const onAskAi = vi.fn()
    const props = { poi, view: { ...votable, state: 'LOCKED' as const, lockReason: 'Có lớp học' }, phase: 'OPEN' as const, mine: false, pending: false, error: null, onVote: vi.fn(), shared: false, onClose: vi.fn(), onAskAi }
    const { unmount } = render(<StopCard {...props} />)
    expect(screen.getByText('Tạm khóa: Có lớp học')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi AI về điểm này' }))
    expect(onAskAi).toHaveBeenCalledOnce()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(props.onClose).toHaveBeenCalledOnce()
    unmount()
    expect(opener).toHaveFocus()
    opener.remove()
  })

  it('only describes the stop in preview', () => {
    show({ preview: true })
    expect(screen.getByText('Năm tầng sách.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Bầu/ })).not.toBeInTheDocument()
    expect(screen.queryByText('3 phiếu')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Hỏi AI/ })).not.toBeInTheDocument()
  })
})
