import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { StudentLiveView } from './StudentLiveView'
import { AiChatPanel } from './StudentAiAssistant'
import { useStudentStore } from '../student-store'
import { buildLiveSnapshot } from '../invitation/student-tour-view'

vi.mock('./StudentVideoPlayer', () => ({ StudentVideoPlayer: () => <div>Hình ảnh buổi tham quan</div> }))

const snapshot = buildLiveSnapshot({ tourId: 'tour', tourName: 'Buổi tham quan', tourState: 'RUNNING',
  scheduledStartAt: '2026-11-05T08:00:00Z', invitationExpiresAt: '2026-11-06T08:00:00Z', rowType: 'INDIVIDUAL', hasFallbackVideo: false }, {
  stops: [{ order: 1, poiId: 'library', name: 'Thư viện', description: 'Không gian học tập.', narrationText: null, audioUrl: null, narrationSeconds: null, dwellSeconds: 60 }],
  progress: { step: 'OBSERVING', currentPoiId: 'library', lastArrivedPoiId: 'library', needsAssistance: false, isHeld: false },
})

afterEach(() => useStudentStore.setState({ activeTab: 'stream' }))

describe('Student live workspace navigation', () => {
  // Layout "Sân khấu": the picture comes first and the current-stop card under it pairs the stop with the journey.
  it('shows the video first, then the current stop and the journey in one card', () => {
    render(<StudentLiveView snapshot={snapshot} showMap={false} />)
    const journey = screen.getByRole('region', { name: 'Hành trình' })
    const video = screen.getByText('Hình ảnh buổi tham quan')
    expect(video.compareDocumentPosition(journey) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const stop = screen.getByRole('heading', { level: 2, name: 'Thư viện' })
    expect(stop.closest('.st-x-now')).toBe(journey.closest('.st-x-now'))
    const current = journey.querySelector('li[aria-current="step"]')
    expect(current).toHaveTextContent('1. Thư viện: Đang xem')
  })

  it('keeps the journey to the count, the progress, named metro stations and the next stop', () => {
    const twoStops = buildLiveSnapshot({ tourId: 'tour', tourName: 'Buổi tham quan', tourState: 'RUNNING',
      scheduledStartAt: '2026-11-05T08:00:00Z', invitationExpiresAt: '2026-11-06T08:00:00Z', rowType: 'INDIVIDUAL', hasFallbackVideo: false }, {
      stops: [
        { order: 1, poiId: 'library', name: 'Thư viện', description: null, narrationText: null, audioUrl: null, narrationSeconds: null, dwellSeconds: 120 },
        { order: 2, poiId: 'lab', name: 'Phòng thí nghiệm', description: null, narrationText: null, audioUrl: null, narrationSeconds: null, dwellSeconds: 180 },
      ],
      progress: { step: 'OBSERVING', currentPoiId: 'library', lastArrivedPoiId: 'library', needsAssistance: false, isHeld: false },
    })
    render(<StudentLiveView snapshot={twoStops} showMap={false} />)
    const journey = screen.getByRole('region', { name: 'Hành trình' })
    expect(journey).toHaveTextContent('1/2')
    expect(within(journey).getByText('Kế tiếp').closest('p')).toHaveTextContent('Kế tiếpPhòng thí nghiệm')
    // Half of the first of three legs (two stops and the way back): one sixth of the way.
    expect(within(journey).getByRole('progressbar', { name: 'Tiến độ hành trình' })).toHaveAttribute('aria-valuenow', '17')
    // Each stop and the finish remain available in the journey's reading order.
    expect(journey.querySelectorAll('ol > li')).toHaveLength(3)
    expect(within(journey).getByRole('button', { name: 'Điểm 2: Phòng thí nghiệm, Điểm tiếp theo' })).toHaveAttribute('aria-haspopup', 'dialog')
    expect(journey.querySelector('ol > li:nth-child(2)')).toHaveTextContent('2. Phòng thí nghiệm: Điểm tiếp theo')
  })

  it('uses voting states rather than treating every earlier numbered station as visited', () => {
    const pois = [
      { ...snapshot.pois[0], id: 'a', title: 'Sảnh', order: 1, progress: 'VISITED' as const },
      { ...snapshot.pois[0], id: 'b', title: 'Phòng Lab', order: 2, progress: 'REMAINING' as const },
      { ...snapshot.pois[0], id: 'c', title: 'Thư viện', order: 3, progress: 'CURRENT' as const },
      { ...snapshot.pois[0], id: 'd', title: 'Hội trường', order: 4, progress: 'REMAINING' as const, lockReason: 'Đang có lớp học' },
      { ...snapshot.pois[0], id: 'e', title: 'Sân thể thao', order: 5, progress: 'SKIPPED' as const },
    ]
    render(<StudentLiveView snapshot={{ ...snapshot, pois, currentPoi: pois[2], nextPoi: undefined }} showMap={false} />)
    const journey = screen.getByRole('region', { name: 'Hành trình' })
    for (const name of ['Điểm 1: Sảnh, Đã xem', 'Điểm 2: Phòng Lab, Sắp tới', 'Điểm 3: Thư viện, Đang xem', 'Điểm 4: Hội trường, Tạm khóa', 'Điểm 5: Sân thể thao, Đã bỏ qua']) {
      expect(within(journey).getByRole('button', { name })).toBeInTheDocument()
    }
    expect(journey).toHaveTextContent('Chưa chốt, theo bầu chọn')
    expect(journey.querySelector('li[aria-current="step"]')).toHaveTextContent('3. Thư viện: Đang xem')
  })

  it('marks the finish while returning and hides the metro when no stops are known', () => {
    const { rerender } = render(<StudentLiveView snapshot={{ ...snapshot, step: 'returning' }} showMap={false} />)
    const journey = screen.getByRole('region', { name: 'Hành trình' })
    expect(journey.querySelector('li[aria-current="step"]')).toHaveTextContent('Điểm kết thúcĐang về')
    expect(within(journey).getByRole('button', { name: 'Điểm 1: Thư viện, Đã xem' })).toBeInTheDocument()
    rerender(<StudentLiveView snapshot={{ ...snapshot, pois: [], currentPoi: undefined }} showMap={false} />)
    expect(screen.queryByRole('region', { name: 'Hành trình' })).not.toBeInTheDocument()
  })

  it('marks the guide tab while a ballot is open there and another tab is shown', () => {
    render(<StudentLiveView snapshot={snapshot} showMap={false} talk={<p>Kênh hướng dẫn viên</p>} talkVoteOpen />)
    expect(screen.getByRole('tab', { name: 'Hướng dẫn viên, đang mở bầu chọn' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: /Hướng dẫn viên/ }))
    expect(screen.getByRole('tab', { name: 'Hướng dẫn viên', selected: true })).toBeInTheDocument()
  })

  it('moves keyboard focus between available tabs and keeps the right panel associated', () => {
    render(<StudentLiveView snapshot={snapshot} showMap={false} />)
    const narration = screen.getByRole('tab', { name: 'Thuyết minh' })
    narration.focus()
    fireEvent.keyDown(narration, { key: 'ArrowRight' })
    const ai = screen.getByRole('tab', { name: 'Hỏi AI', selected: true })
    expect(ai).toHaveFocus()
    expect(screen.getByRole('tabpanel', { name: 'Hỏi AI' })).toHaveAttribute('id', ai.getAttribute('aria-controls'))
    fireEvent.keyDown(ai, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Lộ trình', selected: true })).toHaveFocus()
    expect(screen.queryByRole('tab', { name: 'Bản đồ 2D' })).not.toBeInTheDocument()
  })

  // The tabs run down the side panel on a desktop and along the bottom on a phone, so both arrow pairs move.
  it('moves between tabs with the up and down arrows too', () => {
    render(<StudentLiveView snapshot={snapshot} showMap={false} />)
    const narration = screen.getByRole('tab', { name: 'Thuyết minh' })
    narration.focus()
    fireEvent.keyDown(narration, { key: 'ArrowDown' })
    const ai = screen.getByRole('tab', { name: 'Hỏi AI', selected: true })
    expect(ai).toHaveFocus()
    fireEvent.keyDown(ai, { key: 'ArrowUp' })
    expect(screen.getByRole('tab', { name: 'Thuyết minh', selected: true })).toHaveFocus()
  })

  it('preserves the unsent AI question while viewing the route', () => {
    render(<StudentLiveView snapshot={snapshot} showMap={false} ai={<AiChatPanel messages={[]} isTyping={false} askAi={vi.fn()} contextLabel="Thông tin chung" suggestions={[]} />} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Hỏi AI' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Câu hỏi cho Trợ lý AI' }), { target: { value: 'Thư viện mở cửa lúc nào?' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Lộ trình' }))
    expect(screen.getByRole('tabpanel', { name: 'Lộ trình' })).toHaveTextContent('Thư viện')
    fireEvent.click(screen.getByRole('tab', { name: 'Hỏi AI' }))
    expect(screen.getByRole('textbox', { name: 'Câu hỏi cho Trợ lý AI' })).toHaveValue('Thư viện mở cửa lúc nào?')
  })
})
