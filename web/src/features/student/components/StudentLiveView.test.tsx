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

  it('keeps the journey to one line of count, next stop and progress over a thin bar of named stops', () => {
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
    expect(journey.querySelector('ol > li:nth-child(2)')).toHaveTextContent('2. Phòng thí nghiệm: Điểm tiếp theo')
    expect(journey.querySelector('ol > li:nth-child(2)')).toHaveClass('is-next')
    // The bar is no row of buttons any more: the whole route sits one tap away in its own tab.
    expect(within(journey).getAllByRole('button')).toHaveLength(1)
    fireEvent.click(within(journey).getByRole('button', { name: 'Xem lộ trình' }))
    expect(useStudentStore.getState().activeTab).toBe('route')
    expect(screen.getByRole('tab', { name: 'Lộ trình', selected: true })).toBeInTheDocument()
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
    const stops = [...journey.querySelectorAll('ol > li')]
    expect(stops.map(stop => stop.textContent)).toEqual(['1. Sảnh: Đã xem', '2. Phòng Lab: Sắp tới', '3. Thư viện: Đang xem',
      '4. Hội trường: Tạm khóa', '5. Sân thể thao: Đã bỏ qua', 'Điểm kết thúc: Sau tham quan'])
    expect(stops.slice(0, 5).map(stop => stop.className)).toEqual(['is-done', 'is-later', 'is-now', 'is-locked', 'is-skipped'])
    expect(journey).toHaveTextContent('Chưa chốt, theo bầu chọn')
    expect(journey.querySelector('li[aria-current="step"]')).toHaveTextContent('3. Thư viện: Đang xem')
  })

  it('marks the finish while returning and hides the journey when no stops are known', () => {
    const { rerender } = render(<StudentLiveView snapshot={{ ...snapshot, step: 'returning' }} showMap={false} />)
    const journey = screen.getByRole('region', { name: 'Hành trình' })
    expect(journey.querySelector('li[aria-current="step"]')).toHaveTextContent('Điểm kết thúc: Đang về')
    expect(journey.querySelector('ol > li:first-child')).toHaveTextContent('1. Thư viện: Đã xem')
    rerender(<StudentLiveView snapshot={{ ...snapshot, pois: [], currentPoi: undefined }} showMap={false} />)
    expect(screen.queryByRole('region', { name: 'Hành trình' })).not.toBeInTheDocument()
  })

  it('lays the ballot over the picture in "Xem nhẹ" and puts the mode switch above it (ADR-0091)', () => {
    render(<StudentLiveView snapshot={snapshot} showMap={false} stageVote={<section aria-label="Bầu chọn điểm tiếp theo" />}
      modeSwitch={<div role="group" aria-label="Chế độ xem" />} />)
    const vote = screen.getByRole('region', { name: 'Bầu chọn điểm tiếp theo' })
    const stage = screen.getByText('Hình ảnh buổi tham quan').closest('.st-x-stage')
    expect(stage).not.toBeNull()
    expect(vote.closest('.st-x-vote')?.parentElement).toBe(stage)
    const modes = screen.getByRole('group', { name: 'Chế độ xem' })
    expect(modes.compareDocumentPosition(stage!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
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

// Between stops the narration tab previews the stop ahead instead of an idle line.
describe('Student live view while the robot drives to a stop', () => {
  const driving = buildLiveSnapshot({ tourId: 'tour', tourName: 'Buổi tham quan', tourState: 'RUNNING',
    scheduledStartAt: '2026-11-05T08:00:00Z', invitationExpiresAt: '2026-11-06T08:00:00Z', rowType: 'INDIVIDUAL', hasFallbackVideo: false }, {
    stops: [
      { order: 1, poiId: 'library', name: 'Thư viện', description: 'Không gian học tập.', narrationText: null, audioUrl: null, narrationSeconds: null, dwellSeconds: 60 },
      { order: 2, poiId: 'lab', name: 'Phòng thí nghiệm', description: 'Nơi sinh viên thực hành.', narrationText: null, audioUrl: null, narrationSeconds: null, dwellSeconds: 180 },
    ],
    progress: { step: 'NAVIGATING', currentPoiId: 'lab', lastArrivedPoiId: 'library', needsAssistance: false, isHeld: false },
  })

  it('names the stop ahead in the status line', () => {
    render(<StudentLiveView snapshot={driving} showMap={false} />)
    expect(screen.getByText('Đang di chuyển tới Phòng thí nghiệm')).toBeInTheDocument()
  })

  it('previews the stop ahead with its approved description and how long the robot stays', () => {
    render(<StudentLiveView snapshot={driving} showMap={false} />)
    const card = screen.getByRole('region', { name: 'Điểm sắp tới' })
    expect(within(card).getByRole('heading', { name: 'Phòng thí nghiệm' })).toBeInTheDocument()
    expect(card).toHaveTextContent('Robot đang đi tới, Điểm 2 / 2')
    expect(card).toHaveTextContent('Nơi sinh viên thực hành.')
    expect(card).toHaveTextContent('Robot dừng ở đây khoảng 3 phút. Thuyết minh sẽ phát khi robot tới nơi.')
  })

  it('asks the AI about the stop ahead on an individual invitation', () => {
    const onAskAi = vi.fn()
    render(<StudentLiveView snapshot={driving} showMap={false} onAskAi={onAskAi} />)
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi AI về Phòng thí nghiệm' }))
    expect(onAskAi).toHaveBeenCalledWith(expect.objectContaining({ id: 'lab', title: 'Phòng thí nghiệm' }))
  })

  it('offers no AI shortcut on a shared screen, which has no private Q&A', () => {
    render(<StudentLiveView snapshot={driving} showMap={false} />)
    expect(screen.getByRole('region', { name: 'Điểm sắp tới' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Hỏi AI về/ })).not.toBeInTheDocument()
  })

  it('keeps the narration at a stop', () => {
    render(<StudentLiveView snapshot={snapshot} showMap={false} onAskAi={vi.fn()} />)
    expect(screen.queryByRole('region', { name: 'Điểm sắp tới' })).not.toBeInTheDocument()
  })
})

// ADR-0091 Twin-first: the Twin is the stage, the camera floats in a lens and the ballot sits above the tabs.
describe('Student live Twin-first layout', () => {
  const stage = vi.fn((onRobotScreen: (point: { x: number; y: number } | null) => void) => <div data-testid="twin" onClick={() => onRobotScreen({ x: 900, y: 400 })} />)

  it('puts the Twin first, floats the camera in a lens and leaves out the 2D map tab', () => {
    render(<StudentLiveView snapshot={snapshot} showMap stage={stage} />)
    const twin = screen.getByTestId('twin')
    const lens = screen.getByRole('region', { name: 'Video trực tiếp từ camera robot' })
    expect(twin.parentElement).toHaveClass('st-tw__main')
    expect(lens).toHaveClass('st-tw__lens')
    expect(within(lens).getByText('Hình ảnh buổi tham quan')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /Bản đồ 2D/ })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Thư viện' })).toBeInTheDocument()
  })

  it('swaps the camera and the Twin in place without remounting either', () => {
    render(<StudentLiveView snapshot={snapshot} stage={stage} />)
    const twin = screen.getByTestId('twin')
    const video = screen.getByText('Hình ảnh buổi tham quan')
    fireEvent.click(screen.getByRole('button', { name: 'Đổi chỗ video và bản đồ' }))
    expect(screen.getByTestId('twin')).toBe(twin)
    expect(screen.getByText('Hình ảnh buổi tham quan')).toBe(video)
    expect(twin.parentElement).toHaveClass('st-tw__lens')
    expect(screen.getByRole('region', { name: 'Video trực tiếp từ camera robot' })).toHaveClass('st-tw__main')
    // The video is the main view now, so there is nothing to fold.
    expect(screen.queryByRole('button', { name: 'Thu nhỏ video' })).not.toBeInTheDocument()
  })

  // Owner request 10/12/2026: "Xem 3D / Xem nhẹ" sits with the camera, not in the stop card.
  it('keeps the mode switch with the camera, also once it is folded', () => {
    render(<StudentLiveView snapshot={snapshot} stage={stage} modeSwitch={<div role="group" aria-label="Chế độ xem" />} />)
    const modes = screen.getByRole('group', { name: 'Chế độ xem' })
    expect(modes.parentElement).toHaveClass('st-tw__mode')
    expect(modes.closest('.st-tw__now')).toBeNull()
    const lens = screen.getByRole('region', { name: 'Video trực tiếp từ camera robot' })
    expect(lens.nextElementSibling).toBe(modes.parentElement)
    fireEvent.click(screen.getByRole('button', { name: 'Thu nhỏ video' }))
    expect(screen.getByRole('group', { name: 'Chế độ xem' }).parentElement?.nextElementSibling).toBe(screen.getByRole('button', { name: 'Hiện camera robot' }))
  })

  it('folds the camera to one button that brings it back', () => {
    const { container } = render(<StudentLiveView snapshot={snapshot} stage={stage} />)
    fireEvent.click(screen.getByRole('button', { name: 'Thu nhỏ video' }))
    expect(container.querySelector('.st-tw')).toHaveAttribute('data-folded', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Hiện camera robot' }))
    expect(container.querySelector('.st-tw')).not.toHaveAttribute('data-folded')
    expect(screen.getByRole('button', { name: 'Thu nhỏ video' })).toBeInTheDocument()
  })

  it('puts the tabs on top of the panel, then the stop and the ballot, and a call that opens the sheet on a phone', () => {
    const { container } = render(<StudentLiveView snapshot={snapshot} stage={stage} talk={<p>Kênh hướng dẫn viên</p>} talkVoteOpen vote={<p>Phiếu bầu</p>} />)
    const panel = screen.getByRole('region', { name: 'Thông tin buổi tham quan' })
    const tablist = within(panel).getByRole('tablist')
    const stop = within(panel).getByRole('heading', { level: 2, name: 'Thư viện' })
    const ballot = within(panel).getByText('Phiếu bầu')
    expect(tablist.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(stop.compareDocumentPosition(ballot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(panel).toHaveAttribute('data-tab', 'stream')
    // With "Thuyết minh" the ballot is on show, so there is no jump back to it.
    expect(screen.queryByRole('button', { name: /Xem phiếu bầu/ })).not.toBeInTheDocument()
    // The guide tab carries no ballot mark: the ballot is already on show.
    expect(screen.getByRole('tab', { name: 'Hướng dẫn viên' })).toBeInTheDocument()
    expect(container.querySelector('.st-tw')).toHaveAttribute('data-sheet', 'peek')
    // The ballot call opens the sheet half way, enough for the ballot, and goes once the sheet is open.
    fireEvent.click(screen.getByRole('button', { name: /Mở phiếu bầu/ }))
    expect(container.querySelector('.st-tw')).toHaveAttribute('data-sheet', 'half')
    expect(screen.getByRole('button', { name: 'Thu gọn bảng thông tin' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('button', { name: /Mở phiếu bầu/ })).not.toBeInTheDocument()
  })

  it('gives another tab the panel and offers a jump back to the open ballot', () => {
    render(<StudentLiveView snapshot={snapshot} stage={stage} talk={<p>Kênh hướng dẫn viên</p>} talkVoteOpen vote={<p>Phiếu bầu</p>} />)
    const panel = screen.getByRole('region', { name: 'Thông tin buổi tham quan' })
    fireEvent.click(screen.getByRole('tab', { name: 'Hướng dẫn viên' }))
    expect(panel).toHaveAttribute('data-tab', 'talk')
    expect(screen.getByText('Kênh hướng dẫn viên')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /Xem phiếu bầu/ }))
    expect(panel).toHaveAttribute('data-tab', 'stream')
    expect(screen.getByRole('tab', { name: 'Thuyết minh' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('button', { name: /Xem phiếu bầu/ })).not.toBeInTheDocument()
  })

  // ADR-0091 viewer layout: no journey column; the panel carries the progress, the strip under the Twin the activity.
  it('shows the event strip with the viewer activity under the Twin and the progress in the panel', () => {
    const { rerender } = render(<StudentLiveView snapshot={snapshot} stage={stage} polledAt={0} />)
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Hành trình' })).not.toBeInTheDocument()
    const panel = screen.getByRole('region', { name: 'Thông tin buổi tham quan' })
    expect(within(panel).getByRole('progressbar', { name: 'Tiến độ hành trình' })).toBeInTheDocument()
    const feed = screen.getByRole('region', { name: 'Dòng sự kiện' })
    const mine = within(feed).getByRole('list', { name: 'Hoạt động của bạn' })
    expect(within(mine).getByText('điểm đã xem').previousSibling).toHaveTextContent('1')
    expect(within(mine).getByText('lần bầu chọn').previousSibling).toHaveTextContent('0')
    // No AI assistant on this page, so no question count.
    expect(within(mine).queryByText('câu hỏi AI')).not.toBeInTheDocument()
    // The view has not answered yet, so the strip waits.
    expect(within(feed).getAllByRole('list')[0]!.children).toHaveLength(0)
    rerender(<StudentLiveView snapshot={snapshot} stage={stage} polledAt={Date.parse('2026-11-05T08:05:00Z')} questions={2} />)
    const events = within(feed).getAllByRole('list')[0]!
    expect(within(events).getByRole('listitem')).toHaveTextContent('Bạn đã vào xem buổi tham quan')
    expect(within(events).getByRole('listitem').querySelector('time')).toHaveAttribute('dateTime', '2026-11-05T08:05:00.000Z')
    expect(within(mine).getByText('câu hỏi AI').previousSibling).toHaveTextContent('2')
    expect(screen.getByRole('button', { name: 'Nghe thuyết minh' })).toBeInTheDocument()
  })

  // Owner update 09/12/2026: the phone sheet has three heights, the stop only, half and all of the screen.
  it('opens the phone sheet all the way for a conversation or the route and half way for the narration', () => {
    const { container } = render(<StudentLiveView snapshot={snapshot} stage={stage} />)
    const root = container.querySelector('.st-tw')
    fireEvent.click(screen.getByRole('tab', { name: 'Lộ trình' }))
    expect(root).toHaveAttribute('data-sheet', 'full')
    // Back on the narration a full sheet stays full; from the stop only it opens half way.
    fireEvent.click(screen.getByRole('tab', { name: 'Thuyết minh' }))
    expect(root).toHaveAttribute('data-sheet', 'full')
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn bảng thông tin' }))
    expect(root).toHaveAttribute('data-sheet', 'peek')
    fireEvent.click(screen.getByRole('tab', { name: 'Thuyết minh' }))
    expect(root).toHaveAttribute('data-sheet', 'half')
  })

  it('moves the sheet between the stop only and half way with a tap on its handle', () => {
    const { container } = render(<StudentLiveView snapshot={snapshot} stage={stage} />)
    const root = container.querySelector('.st-tw')
    fireEvent.click(screen.getByRole('button', { name: 'Mở bảng thông tin' }))
    expect(root).toHaveAttribute('data-sheet', 'half')
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn bảng thông tin' }))
    expect(root).toHaveAttribute('data-sheet', 'peek')
    expect(screen.getByRole('button', { name: 'Mở bảng thông tin' })).toHaveAttribute('aria-expanded', 'false')
  })

  // Owner update 09/12/2026: from a tablet up the side panel folds to a rail of tab icons, and a tab opens it again.
  it('folds the side panel to a rail and opens it again from a tab', () => {
    const { container } = render(<StudentLiveView snapshot={snapshot} stage={stage} />)
    const root = container.querySelector('.st-tw')
    expect(root).not.toHaveAttribute('data-panel')
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn bảng bên' }))
    expect(root).toHaveAttribute('data-panel', 'rail')
    expect(screen.getByRole('button', { name: 'Mở rộng bảng bên' })).toHaveAttribute('aria-expanded', 'false')
    // The tabs stay in the rail.
    fireEvent.click(screen.getByRole('tab', { name: 'Hỏi AI' }))
    expect(root).not.toHaveAttribute('data-panel')
    expect(screen.getByRole('tab', { name: 'Hỏi AI' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: 'Thu gọn bảng bên' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('hands the Twin how far the floating parts cover it, and nothing once it is in the lens', () => {
    // jsdom lays nothing out: a 1000x600 window with the panel along the right and the event strip along the bottom.
    const boxes: Record<string, [number, number, number, number]> = {
      'st-tw__stage': [0, 0, 1000, 600], 'st-tw__panel': [600, 84, 988, 588], 'st-tw__feed': [12, 540, 576, 588],
    }
    const layout = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const [left, top, right, bottom] = Object.entries(boxes).find(([name]) => this.classList.contains(name))?.[1] ?? [0, 0, 0, 0]
      return { left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) } as DOMRect
    })
    try {
      const insets: unknown[] = []
      render(<StudentLiveView snapshot={snapshot} stage={(_onRobotScreen, inset) => { insets.push(inset); return <div>Twin</div> }} />)
      expect(insets.at(-1)).toEqual({ top: 0, right: 400, bottom: 60, left: 0 })
      // Swapped, the Twin is in the lens and nothing covers it.
      fireEvent.click(screen.getByRole('button', { name: 'Đổi chỗ video và bản đồ' }))
      expect(insets.at(-1)).toBeNull()
    } finally {
      layout.mockRestore()
    }
  })
})

// Owner update 10/12/2026: from 1200px the Twin-first page is a console of three columns, nothing over the Twin.
describe('Student live Twin-first console', () => {
  const stage = vi.fn(() => <div data-testid="twin" />)
  const wide = (query: string) => ({ matches: query === '(min-width: 1200px)', media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false })

  afterEach(() => vi.unstubAllGlobals())

  it('puts the stop, the route and the event log in a left column and leaves the route tab out', () => {
    vi.stubGlobal('matchMedia', wide)
    const { container } = render(<StudentLiveView snapshot={snapshot} stage={stage} polledAt={Date.parse('2026-11-05T08:05:00Z')} />)
    expect(container.querySelector('.st-tw')).toHaveAttribute('data-layout', 'console')
    const side = screen.getByRole('complementary', { name: 'Hành trình buổi tham quan' })
    expect(within(side).getByRole('heading', { level: 2, name: 'Thư viện' })).toBeInTheDocument()
    expect(within(side).getByRole('progressbar', { name: 'Tiến độ hành trình' })).toBeInTheDocument()
    const route = within(side).getByRole('region', { name: 'Lộ trình' })
    expect(within(route).getByText('Bạn đang ở đây')).toBeInTheDocument()
    expect(within(side).getByRole('region', { name: 'Dòng sự kiện' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Lộ trình' })).not.toBeInTheDocument()
    // The panel keeps the tabs and the narration, but not the stop: that heads the left column.
    const panel = screen.getByRole('region', { name: 'Thông tin buổi tham quan' })
    expect(within(panel).getByRole('tab', { name: 'Thuyết minh' })).toBeInTheDocument()
    expect(within(panel).queryByRole('progressbar')).not.toBeInTheDocument()
    // The columns stay put, so there is no rail to fold to.
    expect(screen.queryByRole('button', { name: 'Thu gọn bảng bên' })).not.toBeInTheDocument()
  })

  it('heads the camera column with the mode switch, out of the left column', () => {
    vi.stubGlobal('matchMedia', wide)
    render(<StudentLiveView snapshot={snapshot} stage={stage} modeSwitch={<div role="group" aria-label="Chế độ xem" />} />)
    const modes = screen.getByRole('group', { name: 'Chế độ xem' })
    const side = screen.getByRole('complementary', { name: 'Hành trình buổi tham quan' })
    expect(side).not.toContainElement(modes)
    const lensName = screen.getByText('Camera robot')
    expect(modes.compareDocumentPosition(lensName) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('still swaps the camera and the Twin in place, and hands the Twin no inset', () => {
    vi.stubGlobal('matchMedia', wide)
    const insets: unknown[] = []
    render(<StudentLiveView snapshot={snapshot} stage={(_onRobotScreen, inset) => { insets.push(inset); return <div data-testid="twin" /> }} />)
    expect(insets.at(-1)).toBeNull()
    const twin = screen.getByTestId('twin')
    const video = screen.getByText('Hình ảnh buổi tham quan')
    fireEvent.click(screen.getByRole('button', { name: 'Đổi chỗ video và bản đồ' }))
    expect(screen.getByTestId('twin')).toBe(twin)
    expect(screen.getByText('Hình ảnh buổi tham quan')).toBe(video)
    expect(twin.parentElement).toHaveClass('st-tw__lens')
  })

  // Owner request 11/12/2026: a conversation tab gets the column, the camera sits as a thumbnail in its bar.
  it('shrinks the camera to a thumbnail while a conversation tab is open, without remounting the picture', () => {
    vi.stubGlobal('matchMedia', wide)
    const { container } = render(<StudentLiveView snapshot={snapshot} stage={stage} talk={<p>Kênh hướng dẫn viên</p>} />)
    const root = container.querySelector('.st-tw')
    const video = screen.getByText('Hình ảnh buổi tham quan')
    expect(root).not.toHaveAttribute('data-cam')
    expect(screen.getByRole('button', { name: 'Thu nhỏ video' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'Hỏi AI' }))
    expect(root).toHaveAttribute('data-cam', 'mini')
    expect(screen.getByText('Hình ảnh buổi tham quan')).toBe(video)
    expect(screen.getByText(/^Điểm \d+ \/ \d+$/)).toBeInTheDocument()

    // The viewer can open the camera again, and shrink it back, without leaving the conversation.
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to camera' }))
    expect(root).not.toHaveAttribute('data-cam')
    fireEvent.click(screen.getByRole('button', { name: 'Thu nhỏ camera' }))
    expect(root).toHaveAttribute('data-cam', 'mini')

    // An opened camera lasts until the next tab: the guide tab starts with the thumbnail again.
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to camera' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Hướng dẫn viên' }))
    expect(root).toHaveAttribute('data-cam', 'mini')

    // The narration leaves the camera full size with its usual fold button.
    fireEvent.click(screen.getByRole('tab', { name: 'Thuyết minh' }))
    expect(root).not.toHaveAttribute('data-cam')
    expect(screen.getByRole('button', { name: 'Thu nhỏ video' })).toBeInTheDocument()
  })

  it('keeps the camera full size in a conversation once it has traded places with the Twin', () => {
    vi.stubGlobal('matchMedia', wide)
    const { container } = render(<StudentLiveView snapshot={snapshot} stage={stage} />)
    fireEvent.click(screen.getByRole('button', { name: 'Đổi chỗ video và bản đồ' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Hỏi AI' }))
    expect(container.querySelector('.st-tw')).not.toHaveAttribute('data-cam')
    expect(screen.queryByRole('button', { name: 'Phóng to camera' })).not.toBeInTheDocument()
  })
})
