import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ArrowLeftRight, ArrowRight, Captions, Check, Clock3, Compass, Flag, Headset, ListOrdered, MapPin, MessageSquare, Maximize2, Minimize2, PanelRightClose, PanelRightOpen, Route, Video, Volume2, Vote } from 'lucide-react'
import type { TourBallot } from '../../tour-vote/vote'
import { useTourFeed } from '../student-feed'
import { TwinFeed } from './StudentTwinRail'
import type { TwinViewInset } from '../../digital-twin/view-inset'
import type { PoiDetail, StudentSession, StudentTourSnapshot } from '../student-types'
import { getStudentStatusDisplay } from '../student-status'
import { journeyProgress, poiMinutes, poiProgress, poiStatusText, stopPosition } from '../student-route'
import { StudentVideoPlayer } from './StudentVideoPlayer'
import type { QuestSource } from '../../quest-stream/stream-access'
import { StudentNarrationBar } from './StudentNarrationBar'
import { useStudentStore, type StudentLiveTab } from '../student-store'
import { useNarrationVoice } from '../../narration/use-narration-voice'
import { StudentPanelTabs, type StudentPanelTab } from './StudentPanelTabs'
import { studentPanel } from './student-panel'
import '../student.css'
import '../student-live.css'
import type { TwinScreenPoint } from '../../digital-twin/twin-scene-types'

interface StudentLiveViewProps {
  /** Demo only; the view does not show student identity. */
  session?: StudentSession
  snapshot: StudentTourSnapshot
  /** The "Hỏi AI" panel. Defaults to the demo assistant with simulated answers. */
  ai?: ReactNode
  /** ADR-0070: the "Hướng dẫn viên" panel, talk with the Tour's Operator. Without it the tab is not shown. */
  talk?: ReactNode
  /** Guide messages not yet looked at, shown on the tab. */
  talkUnread?: number
  /** ADR-0065: a ballot is open; it lives in the guide chat, so its tab says so while another tab is shown. */
  talkVoteOpen?: boolean
  /** False hides the 2D map tab, for Tours with nothing to draw on a map. */
  showMap?: boolean
  /** ADR-0091/0099: the map tab's content; without it there is no map tab. */
  map?: ReactNode
  /** ADR-0091: under the video and the journey, a note about the 3D Twin (e.g. it was turned off as too slow). */
  twin?: ReactNode
  /**
   * ADR-0091 Twin-first: the 3D Twin as the page's main view, given where to report the robot on screen and how far the
   * page's floating parts cover it. The video then floats in a corner, the map tab is left out (the Twin is the map)
   * and `vote` sits above the tabs.
   */
  stage?: TwinStageRender
  /** Twin-first: the next-stop ballot, shown above the tabs instead of inside the guide chat. */
  vote?: ReactNode
  /**
   * ADR-0091 "Xem nhẹ" (update 2026-12-10): the next-stop ballot laid over the bottom of the video, so a viewer votes
   * without leaving the picture; on a phone it sits under the video instead.
   */
  stageVote?: ReactNode
  /** ADR-0091: "Xem 3D" / "Xem nhẹ", above the video or in the Twin's current-stop card. */
  modeSwitch?: ReactNode
  /** Twin-first: the polled ballot, for the "Dòng sự kiện" strip and the viewer's vote count. */
  ballot?: TourBallot | null
  /** When the view and ballot above were polled (ms since epoch); 0 holds the event strip until the first answer. */
  polledAt?: number
  /** Twin-first: questions sent to the AI assistant from this page; absent hides the count. */
  questions?: number
  /** Caption title while no stop is known (default: the Tour name). */
  idleTitle?: string
  /** Narration tab text while no stop is being presented. */
  narrationIdleText?: string
  /** Badge and empty-state message of the video player. */
  video?: { badge?: string; emptyMessage?: string }
  /** The live relay URL and token (ADR-0055). Omitted = the dev-only LAN URL; null = no live stream. */
  quest?: QuestSource | null
  /** ADR-0075: the Tour's fallback video on the relay, present only while the Operator has switched to it. */
  fallback?: QuestSource | null
  /** The guide's live voice status, shown over the picture. */
  guideVoice?: ReactNode
  /** Opens the AI tab with a question about a stop. Individual invitations only: a shared screen has no private Q&A. */
  onAskAi?: (poi: PoiDetail) => void
}

type TwinStageRender = (onRobotScreen: (point: TwinScreenPoint | null) => void, inset: TwinViewInset | null) => ReactNode

const TABS: StudentPanelTab<StudentLiveTab>[] = [
  { key: 'stream', label: 'Thuyết minh', Icon: Captions },
  { key: 'map', label: 'Bản đồ 2D', Icon: Compass },
  { key: 'ai', label: 'Hỏi AI', Icon: MessageSquare },
  { key: 'talk', label: 'Hướng dẫn viên', Icon: Headset },
  { key: 'route', label: 'Lộ trình', Icon: ListOrdered },
]

/**
 * The robot's camera leads, with the current stop and the journey in one card under it. On desktop a side panel
 * holds the content tabs down its left edge; on phones the picture and that card stay at the top while the tabs sit
 * along the bottom of the screen. Every tab stays mounted so the AI conversation survives a tab switch.
 */
export function StudentLiveView({ snapshot, ai, talk, talkUnread = 0, talkVoteOpen = false, showMap = true, map, twin, stage, vote, stageVote, modeSwitch, ballot = null, polledAt, questions, idleTitle, narrationIdleText, video, quest, fallback, guideVoice, onAskAi }: StudentLiveViewProps) {
  const twinFirst = stage !== undefined
  const mapTab = showMap && map !== undefined && !twinFirst
  // Owner update 10/12/2026: a wide screen lays the Twin-first page out as a console, with the route in its left column.
  const consoleLayout = useMediaQuery(CONSOLE) && twinFirst
  const tabs = TABS.filter((t) => (mapTab || t.key !== 'map') && (talk !== undefined || t.key !== 'talk') && (!consoleLayout || t.key !== 'route'))
  const storedTab = useStudentStore((s) => s.activeTab)
  const tab = tabs.some((t) => t.key === storedTab) ? storedTab : tabs[0].key
  const setTab = useStudentStore((s) => s.setActiveTab)
  const audioMuted = useStudentStore((s) => s.audioMuted)
  // The live stream carries no sound, so the stop's prepared narration is voiced in this browser.
  const voice = useNarrationVoice(snapshot.narration, audioMuted)
  const feed = useTourFeed(snapshot, ballot, polledAt)
  const baseId = useId()
  // While the robot drives there is no current stop yet, so the label names the stop it is heading to.
  const statusDisplay = getStudentStatusDisplay(snapshot.step,
    snapshot.currentPoi?.title ?? (snapshot.step === 'navigating' ? snapshot.nextPoi?.title : undefined), snapshot.tourState)
  const pois = [...snapshot.pois].sort((a, b) => a.order - b.order)
  const nextMinutes = snapshot.nextPoi ? poiMinutes(snapshot.nextPoi) : undefined
  const at = snapshot.currentPoi ?? snapshot.nextPoi
  const stopLabel = snapshot.step === 'returning' ? 'Về đích' : at ? `Điểm ${stopPosition(at, pois)} / ${pois.length}` : 'Robot tham quan'

  const panel = (key: StudentLiveTab) => studentPanel(baseId, key, tab)
  const tone = statusDisplay.tone
  const moving = snapshot.step === 'navigating' || snapshot.step === 'returning'
  const title = snapshot.step === 'returning' ? 'Về điểm kết thúc' : snapshot.currentPoi?.title ?? snapshot.nextPoi?.title ?? idleTitle ?? snapshot.tourName

  const player = <StudentVideoPlayer streamUrl={snapshot.videoStreamUrl || undefined} statusLabel={stopLabel}
    badge={video?.badge} emptyMessage={video?.emptyMessage} {...(quest === undefined ? {} : { quest })} fallback={fallback}
    onReplayNarration={snapshot.narration ? voice.replay : undefined} caption={voice.caption} overlay={guideVoice} />

  const caption = <div className="st-x-caption" aria-live="polite">
    <small><MapPin size={14} aria-hidden="true" />{statusDisplay.label}</small>
    <h2>{title}</h2>
    {statusDisplay.description && <p>{statusDisplay.description}</p>}
  </div>

  const panelTabs = (onPick?: (key: StudentLiveTab) => void) => <StudentPanelTabs idBase={baseId} label="Nội dung buổi tham quan" selected={tab}
    onSelect={(key) => { setTab(key); onPick?.(key) }}
    tabs={tabs.map((t) => t.key !== 'talk' || tab === 'talk' ? t : { ...t, badge: <>
      {talkVoteOpen && !twinFirst && <span className="st-talk__vote">
        <Vote size={12} aria-hidden="true" /><span className="sr-only">, đang mở bầu chọn</span>
      </span>}
      {talkUnread > 0 && <span className="st-talk__dot">
        {talkUnread > 9 ? '9+' : talkUnread}<span className="sr-only"> tin mới</span>
      </span>}
    </> })} />

  const routeList = <ol className="st-e-route">
    {pois.map((poi) => {
      const state = poiProgress(poi, snapshot)
      const minutes = poiMinutes(poi)
      return (
        <li key={poi.id} className={`is-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
          <span className="st-e-route__n" aria-hidden="true">{state === 'done' ? <Check size={13} /> : poi.order}</span>
          <span>
            <b>{poi.title}</b>
            <small>
              {state === 'now' ? 'Bạn đang ở đây' : poiStatusText(poi, state)}
              {state === 'later' && minutes ? `, khoảng ${minutes} phút` : ''}
            </small>
          </span>
        </li>
      )
    })}
    <li className={snapshot.step === 'returning' ? 'is-now' : 'is-later'}>
      <span className="st-e-route__n" aria-hidden="true"><Flag size={13} /></span>
      <span>
        <b>Về điểm kết thúc</b>
        <small>{snapshot.step === 'returning' ? 'Robot đang quay về' : 'Cảm ơn và chia tay'}</small>
      </span>
    </li>
  </ol>

  // Between stops there is no narration to read, so the tab previews the stop ahead from its approved description.
  const transitTo = snapshot.step === 'navigating' && !snapshot.narration ? snapshot.nextPoi : undefined

  const panels = <>
    <div {...panel('stream')}>
      {transitTo ? <TransitCard poi={transitTo} position={`Điểm ${stopPosition(transitTo, pois)} / ${pois.length}`} onAskAi={onAskAi} /> : <>
      <StudentNarrationBar
        title={snapshot.narration?.title || snapshot.currentPoi?.title}
        text={snapshot.narration?.text || snapshot.currentPoi?.description}
        isPlaying={voice.speaking}
        idleText={narrationIdleText}
        blocked={voice.blocked}
        onEnableVoice={voice.enable}
        noVietnameseVoice={voice.noVietnameseVoice}
        onReplay={snapshot.narration ? voice.replay : undefined}
      />
      {snapshot.nextPoi && (
        <div className="st-e-next">
          <StopThumb poi={snapshot.nextPoi} />
          <span>
            Tiếp theo: <b>{snapshot.nextPoi.title}</b>
            {nextMinutes && <small>khoảng {nextMinutes} phút</small>}
          </span>
        </div>
      )}
      </>}
    </div>

    {mapTab && (
      <div {...panel('map')}>
        {map}
      </div>
    )}

    <div {...panel('ai')}>
      {ai}
    </div>

    {talk !== undefined && <div {...panel('talk')}>
      {talk}
    </div>}

    {!consoleLayout && <div {...panel('route')}>
      {routeList}
    </div>}
  </>

  if (stage) {
    return <TwinFirstLayout layout={consoleLayout ? 'console' : 'float'} route={routeList} stage={stage} moving={moving} tone={tone} player={player} vote={vote} voteOpen={talkVoteOpen}
      tabs={panelTabs} panels={panels} tab={tab} stopLabel={stopLabel} onShowVote={() => setTab('stream')}
      feed={<TwinFeed events={feed.events}
        activity={pois.length > 0 ? { seen: journeyProgress(pois, snapshot).seen, votes: feed.votedBallots, questions } : undefined} />}
      modeSwitch={modeSwitch}
      now={<div className={`st-tw__now st-tone-${tone}`}>
        {caption}
        {snapshot.narration && <button type="button" className="st-chip-btn st-tw__listen" onClick={voice.replay}>
          <Volume2 size={16} aria-hidden="true" />{voice.speaking ? 'Đang đọc thuyết minh' : 'Nghe thuyết minh'}
        </button>}
        {pois.length > 0 && <JourneyRail pois={pois} snapshot={snapshot} compact />}
      </div>} />
  }

  return (
    <div className="st-ctn st-live-view st-e st-x-live">
      <div className="st-e-grid">
        <div className="st-e-main">
          {modeSwitch && <div className="st-x-modebar">{modeSwitch}</div>}
          <div className={`st-x-stage st-tone-${tone}${moving ? ' is-moving' : ''}`}>
            {player}
            {stageVote && <div className="st-x-vote">{stageVote}</div>}
          </div>
          {/* One card under the picture: the current stop, then the journey on one line with a thin bar of its stops. */}
          <div className={`st-x-now st-tone-${tone}`}>
            {caption}
            {pois.length > 0 && <JourneyRail pois={pois} snapshot={snapshot} onRoute={tabs.some((t) => t.key === 'route') ? () => setTab('route') : undefined} />}
          </div>
          {twin}
        </div>

        <section className="st-e-panel" aria-label="Thông tin buổi tham quan">
          {/* An open ballot shows above the tabs whatever tab is open, so a viewer on Thuyết minh or Hỏi AI still sees it. */}
          {talk !== undefined && talkVoteOpen && tab !== 'talk' && <button type="button" className="st-e-vote-call" onClick={() => setTab('talk')}>
            <Vote size={16} aria-hidden="true" /><span>Đang mở bầu chọn điểm đến. Mở phiếu bầu</span><ArrowRight size={16} aria-hidden="true" />
          </button>}
          {panelTabs()}
          {panels}
        </section>
      </div>
    </div>
  )
}

/** Renders the Twin given where to report the robot; a component so the callback is handed down, not called in render. */
function TwinStage({ render, onRobotScreen, inset }: {
  render: TwinStageRender
  onRobotScreen: (point: TwinScreenPoint | null) => void
  inset: TwinViewInset | null
}) {
  return render(onRobotScreen, inset)
}

/** The phone sheet's three heights: the stop and the tabs only, half the screen, or all of it under a strip of map. */
type TwinSheet = 'peek' | 'half' | 'full'
const PHONE = '(max-width: 599px)'
/** From this width the Twin-first page is a console of three columns (owner update 10/12/2026). */
const CONSOLE = '(min-width: 1200px)'

/** Whether the media query matches now, following later changes; false where the browser cannot tell (tests). */
function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(query).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const list = window.matchMedia(query)
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener?.('change', update)
    return () => list.removeEventListener?.('change', update)
  }, [query])
  return matches
}
/** A press on the sheet's handle moved this far is a drag, not a tap. */
const DRAG_PX = 6
const HALF_SHARE = 0.55
/** On a phone the sheet is never taken as covering more than this share of the Twin: a full sheet does not push the view off. */
const SHEET_COVER_MAX = 0.6

const sameInset = (a: TwinViewInset | null, b: TwinViewInset) =>
  a !== null && a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left

/**
 * ADR-0091 Twin-first, full screen (owner update 09/12/2026): the 3D Twin fills the window and everything else floats
 * over it: the header as a card along the top, the robot's camera in a lens under it tied to the robot by a dotted
 * line, the side panel on the right (it folds to a rail of tab icons) and the event strip along the bottom. The Twin is
 * told how far those cover it and centres its view on the part left free. The lens swaps with the Twin or folds to a
 * button; both views stay mounted in place and only trade class names, so swapping never reconnects the live stream or
 * reloads the 3D scene. On a phone the panel is a sheet with three heights, dragged or tapped by its handle, and the
 * event strip shows only its newest event, for a moment, above the sheet.
 * The "Xem 3D / Xem nhẹ" switch goes with the camera (owner request 10/12/2026), so it is pressed where the viewer
 * watches the stream: under the lens, beside it on a phone, and above the camera card in the console.
 *
 * Console (owner update 10/12/2026, from 1200px): nothing floats over the Twin. Three columns, as an operations
 * console: on the left the current stop and the journey, the route and the event log; the Twin in the middle; on the
 * right the camera, then the ballot and the tabs. The same boxes are only placed differently (CSS grid), so swapping
 * the camera and the Twin still trades class names and a resize across the width keeps both mounted.
 */
function TwinFirstLayout({ layout, route, stage, player, modeSwitch, now, feed, vote, voteOpen, tabs, panels, tab, stopLabel, onShowVote, tone, moving }: {
  layout: 'float' | 'console'
  /** Console only: the route list, shown in the left column in place of its tab. */
  route: ReactNode
  stage: TwinStageRender
  player: ReactNode
  /** "Xem 3D / Xem nhẹ": kept with the camera, so the switch is where the viewer looks at the stream. */
  modeSwitch?: ReactNode
  now: ReactNode
  /** Along the bottom of the Twin from a tablet up: "Dòng sự kiện" and the viewer's activity. */
  feed: ReactNode
  vote?: ReactNode
  voteOpen: boolean
  tabs: (onPick: (key: StudentLiveTab) => void) => ReactNode
  panels: ReactNode
  /** The open tab: from a tablet up the stop and the ballot show with "Thuyết minh" only, so another tab gets the panel. */
  tab: StudentLiveTab
  /** "Điểm 2 / 5": said beside the camera while it is a thumbnail. */
  stopLabel: string
  /** Opens "Thuyết minh", where the ballot is. */
  onShowVote: () => void
  tone: string
  moving: boolean
}) {
  const [swapped, setSwapped] = useState(false)
  const [folded, setFolded] = useState(false)
  const [panelFolded, setPanelFolded] = useState(false)
  // Console: a conversation tab shrinks the camera to a thumbnail so the chat has the column; the viewer can enlarge it.
  const [camOpen, setCamOpen] = useState(false)
  const [sheet, setSheet] = useState<TwinSheet>('peek')
  const [dragging, setDragging] = useState(false)
  const [inset, setInset] = useState<TwinViewInset | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const videoRef = useRef<HTMLElement>(null)
  const lineRef = useRef<SVGPathElement>(null)
  const dotRef = useRef<SVGCircleElement>(null)
  const robotAt = useRef<TwinScreenPoint | null>(null)
  const lensShown = useRef(true)
  const swappedNow = useRef(false)
  const isConsole = layout === 'console'
  const chatting = isConsole && (tab === 'ai' || tab === 'talk') && !swapped && !folded
  const camMini = chatting && !camOpen
  const consoleNow = useRef(isConsole)
  const sheetNow = useRef<TwinSheet>('peek')
  const peekHeight = useRef(0)
  /** Where the header card ends (--head): a full sheet stops there, so the header and the handle stay in reach. */
  const headTop = useRef(0)
  const drag = useRef<{ id: number; startY: number; startHeight: number; moved: boolean } | null>(null)
  const dragEnded = useRef(false)
  const routeHeading = useId()

  // The line is drawn straight into the SVG: the robot's screen point changes on every rendered frame while it moves.
  const draw = useCallback(() => {
    const line = lineRef.current, dot = dotRef.current, lens = videoRef.current, box = stageRef.current
    if (!line || !dot || !lens || !box) return
    // In the console the camera has its own box beside the Twin: no line ties it to the robot.
    if (consoleNow.current) {
      line.setAttribute('d', '')
      dot.setAttribute('r', '0')
      return
    }
    const robot = robotAt.current
    const right = lens.offsetLeft > box.clientWidth / 2
    const ax = right ? lens.offsetLeft : lens.offsetLeft + lens.offsetWidth
    const ay = lens.offsetTop + lens.offsetHeight - (right ? 0 : 14)
    // The lens bar sits above the lens, so a robot behind either has no line.
    const covered = robot !== null && robot.x >= lens.offsetLeft && robot.x <= lens.offsetLeft + lens.offsetWidth
      && robot.y >= lens.offsetTop - 48 && robot.y <= lens.offsetTop + lens.offsetHeight
    if (!robot || !lensShown.current || covered || lens.offsetWidth === 0) {
      line.setAttribute('d', '')
      dot.setAttribute('r', '0')
      return
    }
    const { x: bx, y: by } = robot
    line.setAttribute('d', `M${ax} ${ay} C ${ax + (bx - ax) * 0.5} ${ay}, ${bx} ${ay + (by - ay) * 0.3}, ${bx} ${by - 6}`)
    dot.setAttribute('cx', String(ax))
    dot.setAttribute('cy', String(ay))
    dot.setAttribute('r', '4')
  }, [])
  const onRobotScreen = useCallback((point: TwinScreenPoint | null) => { robotAt.current = point; draw() }, [draw])

  // How far the floating parts cover the Twin, read from where they are drawn: the header card, the panel or sheet,
  // the event strip and, on a phone, the lens. The Twin in the lens (swapped) is covered by nothing.
  const measure = useCallback(() => {
    const box = stageRef.current, root = rootRef.current, panel = panelRef.current
    if (!box || !root) return
    const area = box.getBoundingClientRect()
    const shown = (element: Element | null | undefined) => {
      const rect = element?.getBoundingClientRect()
      return rect && rect.width > 0 && rect.height > 0 ? rect : null
    }
    const panelBox = shown(panel)
    const phone = typeof window.matchMedia === 'function' && window.matchMedia(PHONE).matches
    // The header card grows with the offline banner: what floats under it follows (--head); the phone's event toast
    // sits just above the sheet (--sheet-h).
    const header = shown(root.closest('.st')?.querySelector('.st-header'))
    const headerBottom = header ? Math.max(0, header.bottom - area.top) : 0
    if (header) {
      headTop.current = Math.round(headerBottom) + (phone ? 10 : 12)
      root.style.setProperty('--head', `${headTop.current}px`)
    }
    if (panelBox) root.style.setProperty('--sheet-h', `${Math.round(panelBox.height)}px`)
    // The console's Twin has a column of its own, which nothing covers.
    if (consoleNow.current || swappedNow.current || area.width === 0 || area.height === 0) {
      setInset(value => value === null ? value : null)
      return
    }
    let top = headerBottom
    let right = 0, bottom = 0
    if (phone) {
      const lens = lensShown.current ? shown(videoRef.current) : null
      if (lens) top = Math.max(top, lens.bottom - area.top)
      // The stop chips ride just above the sheet, so the free part ends at their top.
      const chips = shown(root.querySelector('.st-vt__stops'))
      const floor = Math.min(panelBox?.top ?? area.bottom, chips?.top ?? area.bottom)
      bottom = Math.min(area.height * SHEET_COVER_MAX, area.bottom - floor)
      if (panelBox && sheetNow.current === 'peek' && !drag.current?.moved) peekHeight.current = panelBox.height
    } else {
      if (panelBox) right = area.right - panelBox.left
      const strip = shown(root.querySelector('.st-tw__feed'))
      if (strip) bottom = area.bottom - strip.top
    }
    const next = { top: Math.max(0, Math.round(top)), right: Math.max(0, Math.round(right)), bottom: Math.max(0, Math.round(bottom)), left: 0 }
    setInset(value => sameInset(value, next) ? value : next)
  }, [])

  useLayoutEffect(() => {
    lensShown.current = !swapped && !folded
    swappedNow.current = swapped
    consoleNow.current = isConsole
    sheetNow.current = sheet
    draw()
    measure()
  }, [swapped, folded, sheet, panelFolded, isConsole, camMini, draw, measure])
  useEffect(() => {
    const box = stageRef.current, root = rootRef.current
    if (!box || !root || typeof ResizeObserver === 'undefined') return
    const update = () => { draw(); measure() }
    const observer = new ResizeObserver(update)
    observer.observe(box)
    if (panelRef.current) observer.observe(panelRef.current)
    const strip = root.querySelector('.st-tw__feed')
    if (strip) observer.observe(strip)
    const header = root.closest('.st')?.querySelector('.st-header')
    if (header) observer.observe(header)
    return () => observer.disconnect()
  }, [draw, measure])

  const pickTab = (key: StudentLiveTab) => {
    setPanelFolded(false)
    setCamOpen(false)
    // A phone opens the sheet: half for the narration, all of it for a conversation or the route.
    setSheet(value => key === 'stream' ? (value === 'full' ? 'full' : 'half') : 'full')
  }

  // The handle follows the finger and lets go at the nearest height; a tap moves between the stop only and half.
  const onGrabDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const panel = panelRef.current
    if (!panel || (event.pointerType === 'mouse' && event.button !== 0)) return
    drag.current = { id: event.pointerId, startY: event.clientY, startHeight: panel.getBoundingClientRect().height, moved: false }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const onGrabMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = drag.current, panel = panelRef.current, root = rootRef.current
    if (!current || current.id !== event.pointerId || !panel || !root) return
    const delta = current.startY - event.clientY
    if (!current.moved && Math.abs(delta) < DRAG_PX) return
    if (!current.moved) { current.moved = true; setDragging(true) }
    const max = root.clientHeight - headTop.current
    const min = Math.min(peekHeight.current || current.startHeight, current.startHeight)
    panel.style.height = `${Math.round(Math.min(max, Math.max(min, current.startHeight + delta)))}px`
  }
  const onGrabUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = drag.current, panel = panelRef.current, root = rootRef.current
    if (!current || current.id !== event.pointerId) return
    drag.current = null
    if (!current.moved || !panel || !root) return
    dragEnded.current = true
    const height = panel.getBoundingClientRect().height
    const stops: [TwinSheet, number][] = [['peek', peekHeight.current], ['half', root.clientHeight * HALF_SHARE], ['full', root.clientHeight - headTop.current]]
    const nearest = stops.reduce((best, item) => Math.abs(item[1] - height) < Math.abs(best[1] - height) ? item : best)[0]
    panel.style.height = ''
    setDragging(false)
    setSheet(nearest)
  }
  const onGrabClick = () => {
    // The click that ends a drag is not a tap.
    if (dragEnded.current) { dragEnded.current = false; return }
    setSheet(value => value === 'peek' ? 'half' : 'peek')
  }

  return (
    <div ref={rootRef} className="st-tw" data-swapped={swapped || undefined} data-folded={folded || undefined} data-sheet={sheet}
      data-panel={panelFolded && !isConsole ? 'rail' : undefined} data-dragging={dragging || undefined} data-layout={isConsole ? 'console' : undefined} data-cam={camMini ? 'mini' : undefined}>
      {isConsole && <aside className="st-tw__side" aria-label="Hành trình buổi tham quan">
        {now}
        <section className="st-tw__route" aria-labelledby={routeHeading}>
          <h2 id={routeHeading}>Lộ trình</h2>
          {route}
        </section>
        {feed}
      </aside>}
      <div ref={stageRef} className="st-tw__stage">
        <div className={swapped ? 'st-tw__lens st-tw__twin' : 'st-tw__main st-tw__twin'}>
          <TwinStage render={stage} onRobotScreen={onRobotScreen} inset={inset} />
        </div>
        <svg className="st-tw__leader" aria-hidden="true">
          <path ref={lineRef} />
          <circle ref={dotRef} r="0" />
        </svg>
        <section ref={videoRef} aria-label="Video trực tiếp từ camera robot"
          className={`${swapped ? 'st-tw__main' : 'st-tw__lens'} st-tw__video st-tone-${tone}${moving ? ' is-moving' : ''}`}>
          {player}
        </section>
        {modeSwitch && <div className="st-tw__mode">{modeSwitch}</div>}
        {folded
          ? <button type="button" className="st-tw__show" onClick={() => setFolded(false)}>
            <Video size={16} aria-hidden="true" />Hiện camera robot
          </button>
          : <div className="st-tw__lensbar">
            <span className="st-tw__lensname">{swapped ? 'Bản đồ 3D' : 'Camera robot'}{camMini && <small>{stopLabel}</small>}</span>
            <button type="button" className="st-icon-btn" aria-label="Đổi chỗ video và bản đồ" title="Đổi chỗ video và bản đồ"
              onClick={() => setSwapped(value => !value)}>
              <ArrowLeftRight size={16} aria-hidden="true" />
            </button>
            {camMini
              ? <button type="button" className="st-icon-btn" aria-label="Phóng to camera" title="Phóng to camera" onClick={() => setCamOpen(true)}>
                <Maximize2 size={16} aria-hidden="true" />
              </button>
              : chatting
                ? <button type="button" className="st-icon-btn" aria-label="Thu nhỏ camera" title="Thu nhỏ camera" onClick={() => setCamOpen(false)}>
                  <Minimize2 size={16} aria-hidden="true" />
                </button>
                : !swapped && <button type="button" className="st-icon-btn" aria-label="Thu nhỏ video" title="Thu nhỏ video" onClick={() => setFolded(true)}>
                  <Minimize2 size={16} aria-hidden="true" />
                </button>}
          </div>}
      </div>
      {!isConsole && feed}

      <section ref={panelRef} className="st-tw__panel" aria-label="Thông tin buổi tham quan" data-tab={tab}>
        <button type="button" className="st-tw__grab" aria-expanded={sheet !== 'peek'}
          aria-label={sheet !== 'peek' ? 'Thu gọn bảng thông tin' : 'Mở bảng thông tin'}
          onClick={onGrabClick} onPointerDown={onGrabDown} onPointerMove={onGrabMove} onPointerUp={onGrabUp} onPointerCancel={onGrabUp}>
          <span aria-hidden="true" />
        </button>
        {/* The tabs head the panel from a tablet up, so a picked tab opens right under them; a phone pins them to the bottom. */}
        <div className="st-tw__head">
          {tabs(pickTab)}
          {/* The console's columns stay put: there is no rail to fold the panel to. */}
          {!isConsole && <button type="button" className="st-icon-btn st-tw__fold" aria-expanded={!panelFolded}
            aria-label={panelFolded ? 'Mở rộng bảng bên' : 'Thu gọn bảng bên'} title={panelFolded ? 'Mở rộng bảng bên' : 'Thu gọn bảng bên'}
            onClick={() => setPanelFolded(value => !value)}>
            {panelFolded ? <PanelRightOpen size={18} aria-hidden="true" /> : <PanelRightClose size={18} aria-hidden="true" />}
          </button>}
        </div>
        {!isConsole && now}
        {voteOpen && sheet === 'peek' && <button type="button" className="st-e-vote-call st-tw__vote-call" onClick={() => setSheet('half')}>
          <Vote size={16} aria-hidden="true" /><span>Đang mở bầu chọn điểm đến. Mở phiếu bầu</span><ArrowRight size={16} aria-hidden="true" />
        </button>}
        {voteOpen && tab !== 'stream' && <button type="button" className="st-e-vote-call st-tw__vote-jump" onClick={() => { setPanelFolded(false); onShowVote() }}>
          <Vote size={16} aria-hidden="true" /><span>Đang mở bầu chọn điểm đến. Xem phiếu bầu</span><ArrowRight size={16} aria-hidden="true" />
        </button>}
        {vote && <div className="st-tw__vote">{vote}</div>}
        {panels}
      </section>
    </div>
  )
}

function StopThumb({ poi }: { poi: PoiDetail }) {
  return poi.imageUrl
    ? <img className="st-e-thumb" src={poi.imageUrl} alt="" loading="lazy" />
    : <span className="st-e-thumb st-e-thumb--n" aria-hidden="true">{poi.order}</span>
}

/**
 * The stop the robot is driving to: its approved description, how long the robot stays and, on an individual
 * invitation, a shortcut to ask the AI about it. No arrival time is shown: the server does not report one.
 */
function TransitCard({ poi, position, onAskAi }: { poi: PoiDetail; position: string; onAskAi?: (poi: PoiDetail) => void }) {
  const minutes = poiMinutes(poi)
  return (
    <section className="st-e-transit" aria-label="Điểm sắp tới">
      <div className="st-e-transit__head">
        <StopThumb poi={poi} />
        <span>
          <small>Robot đang đi tới, {position}</small>
          <h4>{poi.title}</h4>
        </span>
      </div>
      {poi.description && <p>{poi.description}</p>}
      <p className="st-e-transit__note">
        {minutes ? `Robot dừng ở đây khoảng ${minutes} phút. ` : ''}Thuyết minh sẽ phát khi robot tới nơi.
      </p>
      {onAskAi && (
        <button type="button" className="st-chip-btn" onClick={() => onAskAi(poi)}>
          <MessageSquare size={14} aria-hidden="true" />Hỏi AI về {poi.title}
        </button>
      )}
    </section>
  )
}

/**
 * The journey beside the current stop: the stop count and progress, a metro schematic of the stops plus the finish
 * with the server's stop states, then the next stop. The stop being viewed is the caption's title, so the rail does not
 * repeat it. Full stop names and states stay in the stations for assistive technology; the "Lộ trình" tab lists them.
 */
function JourneyRail({ pois, snapshot, compact = false, onRoute }: { pois: PoiDetail[]; snapshot: StudentTourSnapshot; compact?: boolean; onRoute?: () => void }) {
  const { states, percent, minutes, position } = journeyProgress(pois, snapshot)
  const returning = snapshot.step === 'returning'
  const { currentPoi, nextPoi } = snapshot
  // On a voting Tour the next POI is unknown until the ballot closes; "the finish" is only said when nothing is left.
  const finishNext = !states.includes('later')
  const voting = pois.some((poi) => poi.progress)
  const then = returning || !currentPoi ? null
    : nextPoi ? nextPoi.title : finishNext ? 'Về điểm kết thúc' : voting ? 'Chưa chốt, theo bầu chọn' : null
  const thenLine = then && <p className="st-x-rail__then"><ArrowRight size={14} aria-hidden="true" /><small>Kế tiếp</small><b>{then}</b></p>
  return (
    <section className={`st-x-rail${compact ? '' : ' st-x-rail--line'}`} aria-label="Hành trình">
      <div className="st-x-rail__row">
        <span className="st-x-rail__count" title="Điểm dừng"><Route size={16} aria-hidden="true" /><b>{position}</b>/{pois.length}</span>
        {!compact && thenLine}
        <span className="st-x-rail__meta">
          <b role="progressbar" aria-label="Tiến độ hành trình" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>{percent}%</b>
          {minutes ? <span><Clock3 size={13} aria-hidden="true" />còn {minutes} phút</span> : null}
        </span>
        {!compact && onRoute && <button type="button" className="st-x-rail__route" onClick={onRoute}>
          <ListOrdered size={14} aria-hidden="true" />Xem lộ trình
        </button>}
      </div>
      {compact
        ? <span className="st-tw__meter" aria-hidden="true"><i style={{ width: `${percent}%` }} /></span>
        : <StopBar pois={pois} snapshot={snapshot} />}
      {compact && thenLine}
    </section>
  )
}

/** One thin segment per stop and a flag for the finish; each segment's state comes from the stop, not its place on the bar. */
function StopBar({ pois, snapshot }: { pois: PoiDetail[]; snapshot: StudentTourSnapshot }) {
  const returning = snapshot.step === 'returning'
  return <ol className="st-x-rail__stops">
    {pois.map((poi) => {
      const progress = poiProgress(poi, snapshot)
      const state = poi.progress === 'SKIPPED' ? 'skipped'
        : poi.lockReason && progress !== 'done' ? 'locked'
          : progress === 'now' || progress === 'done' ? progress
            : snapshot.nextPoi?.id === poi.id ? 'next' : 'later'
      const label = state === 'next'
        ? snapshot.step === 'navigating' ? 'Đang tới' : 'Điểm tiếp theo'
        : poiStatusText(poi, progress, true)
      return <li key={poi.id} className={`is-${state}`} title={`${poi.title}: ${label}`} aria-current={state === 'now' ? 'step' : undefined}>
        <span className="sr-only">{poi.order}. {poi.title}: {label}</span>
      </li>
    })}
    <li className={`st-x-rail__finish ${returning ? 'is-now' : 'is-later'}`} title="Điểm kết thúc" aria-current={returning ? 'step' : undefined}>
      <span className="sr-only">Điểm kết thúc: {returning ? 'Đang về' : 'Sau tham quan'}</span><Flag size={12} aria-hidden="true" />
    </li>
  </ol>
}
