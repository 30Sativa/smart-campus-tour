import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftRight, ArrowRight, Captions, Check, Clock3, Compass, Flag, Headset, ListOrdered, MapPin, MessageSquare, Minimize2, Route, Video, Volume2, Vote } from 'lucide-react'
import type { TourBallot } from '../../tour-vote/vote'
import { useTourFeed } from '../student-feed'
import { TwinFeed } from './StudentTwinRail'
import type { TwinScreenPoint } from '../../digital-twin/TwinScene'
import type { PoiDetail, StudentSession, StudentTourSnapshot } from '../student-types'
import { getStudentStatusDisplay } from '../student-status'
import { journeyProgress, poiMinutes, poiProgress, poiStatusText, stopPosition } from '../student-route'
import { StudentVideoPlayer } from './StudentVideoPlayer'
import type { QuestSource } from '../../quest-stream/stream-access'
import { Student2DMap } from './Student2DMap'
import { StudentNarrationBar } from './StudentNarrationBar'
import { StudentMetroFlow } from './StudentMetroFlow'
import { useStudentStore, type StudentLiveTab } from '../student-store'
import { useNarrationVoice } from '../use-narration-voice'
import { StudentPanelTabs, type StudentPanelTab } from './StudentPanelTabs'
import { studentPanel } from './student-panel'
import '../student.css'
import '../student-live.css'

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
  /** False hides the 2D map tab, for Tours without a robot pose feed. */
  showMap?: boolean
  /** ADR-0091: the map tab's content, in place of the plain 2D map. */
  map?: ReactNode
  /** ADR-0091: under the video and the journey, a note about the 3D Twin (e.g. it was turned off as too slow). */
  twin?: ReactNode
  /**
   * ADR-0091 Twin-first: the 3D Twin as the page's main view, given where to report the robot on screen. The video then
   * floats in a corner, the map tab is left out (the Twin is the map) and `vote` sits above the tabs.
   */
  stage?: (onRobotScreen: (point: TwinScreenPoint | null) => void) => ReactNode
  /** Twin-first: the next-stop ballot, shown above the tabs instead of inside the guide chat. */
  vote?: ReactNode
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
}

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
export function StudentLiveView({ snapshot, ai, talk, talkUnread = 0, talkVoteOpen = false, showMap = true, map, twin, stage, vote, ballot = null, polledAt, questions, idleTitle, narrationIdleText, video, quest, fallback, guideVoice }: StudentLiveViewProps) {
  const twinFirst = stage !== undefined
  const mapTab = showMap && !twinFirst
  const tabs = TABS.filter((t) => (mapTab || t.key !== 'map') && (talk !== undefined || t.key !== 'talk'))
  const storedTab = useStudentStore((s) => s.activeTab)
  const tab = tabs.some((t) => t.key === storedTab) ? storedTab : tabs[0].key
  const setTab = useStudentStore((s) => s.setActiveTab)
  const audioMuted = useStudentStore((s) => s.audioMuted)
  // The live stream carries no sound, so the stop's prepared narration is voiced in this browser.
  const voice = useNarrationVoice(snapshot.narration, audioMuted)
  const feed = useTourFeed(snapshot, ballot, polledAt)
  const baseId = useId()
  const statusDisplay = getStudentStatusDisplay(snapshot.step, snapshot.currentPoi?.title, snapshot.tourState)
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

  const panelTabs = (onPick?: () => void) => <StudentPanelTabs idBase={baseId} label="Nội dung buổi tham quan" selected={tab}
    onSelect={(key) => { setTab(key); onPick?.() }}
    tabs={tabs.map((t) => t.key !== 'talk' || tab === 'talk' ? t : { ...t, badge: <>
      {talkVoteOpen && !twinFirst && <span className="st-talk__vote">
        <Vote size={12} aria-hidden="true" /><span className="sr-only">, đang mở bầu chọn</span>
      </span>}
      {talkUnread > 0 && <span className="st-talk__dot">
        {talkUnread > 9 ? '9+' : talkUnread}<span className="sr-only"> tin mới</span>
      </span>}
    </> })} />

  const panels = <>
    <div {...panel('stream')}>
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
    </div>

    {mapTab && (
      <div {...panel('map')}>
        {map ?? <Student2DMap
          pois={snapshot.pois}
          currentPoi={snapshot.currentPoi}
          nextPoi={snapshot.nextPoi}
          robotPose={snapshot.robotPose}
        />}
      </div>
    )}

    <div {...panel('ai')}>
      {ai}
    </div>

    {talk !== undefined && <div {...panel('talk')}>
      {talk}
    </div>}

    <div {...panel('route')}>
      <ol className="st-e-route">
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
    </div>
  </>

  if (stage) {
    return <TwinFirstLayout stage={stage} moving={moving} tone={tone} player={player} vote={vote} voteOpen={talkVoteOpen}
      tabs={panelTabs} panels={panels} tab={tab} onShowVote={() => setTab('stream')}
      feed={<TwinFeed events={feed.events}
        activity={pois.length > 0 ? { seen: journeyProgress(pois, snapshot).seen, votes: feed.votedBallots, questions } : undefined} />}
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
          <div className={`st-x-stage st-tone-${tone}${moving ? ' is-moving' : ''}`}>
            {player}
          </div>
          {/* One card under the picture: the current stop on the left, the journey and the next stop on the right. */}
          <div className={`st-x-now st-tone-${tone}`}>
            {caption}
            {pois.length > 0 && <JourneyRail pois={pois} snapshot={snapshot} />}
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
function TwinStage({ render, onRobotScreen }: {
  render: (onRobotScreen: (point: TwinScreenPoint | null) => void) => ReactNode
  onRobotScreen: (point: TwinScreenPoint | null) => void
}) {
  return render(onRobotScreen)
}

/**
 * ADR-0091 Twin-first: the 3D Twin fills the stage and the robot's camera floats in a lens over its top corner, tied to
 * the robot by a dotted line. The lens swaps with the Twin or folds to a button. Both views stay mounted in place and
 * only trade class names, so swapping never reconnects the live stream or reloads the 3D scene. The side panel holds
 * the tabs, then the current stop and the ballot with "Thuyết minh"; on a phone it is a sheet over the bottom of the Twin.
 */
function TwinFirstLayout({ stage, player, now, feed, vote, voteOpen, tabs, panels, tab, onShowVote, tone, moving }: {
  stage: (onRobotScreen: (point: TwinScreenPoint | null) => void) => ReactNode
  player: ReactNode
  now: ReactNode
  /** Under the Twin from a tablet up: "Dòng sự kiện" and the viewer's activity. */
  feed: ReactNode
  vote?: ReactNode
  voteOpen: boolean
  tabs: (onPick: () => void) => ReactNode
  panels: ReactNode
  /** The open tab: from a tablet up the stop and the ballot show with "Thuyết minh" only, so another tab gets the panel. */
  tab: StudentLiveTab
  /** Opens "Thuyết minh", where the ballot is. */
  onShowVote: () => void
  tone: string
  moving: boolean
}) {
  const [swapped, setSwapped] = useState(false)
  const [folded, setFolded] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLElement>(null)
  const lineRef = useRef<SVGPathElement>(null)
  const dotRef = useRef<SVGCircleElement>(null)
  const robotAt = useRef<TwinScreenPoint | null>(null)
  const lensShown = useRef(true)

  // The line is drawn straight into the SVG: the robot's screen point changes on every rendered frame while it moves.
  const draw = useCallback(() => {
    const line = lineRef.current, dot = dotRef.current, lens = videoRef.current, box = stageRef.current
    if (!line || !dot || !lens || !box) return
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
  useLayoutEffect(() => {
    lensShown.current = !swapped && !folded
    draw()
  }, [swapped, folded, draw])
  useEffect(() => {
    const box = stageRef.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(draw)
    observer.observe(box)
    return () => observer.disconnect()
  }, [draw])

  return (
    <div className="st-tw" data-swapped={swapped || undefined} data-folded={folded || undefined} data-sheet={sheetOpen ? 'open' : 'peek'}>
      <div ref={stageRef} className="st-tw__stage">
        <div className={swapped ? 'st-tw__lens st-tw__twin' : 'st-tw__main st-tw__twin'}>
          <TwinStage render={stage} onRobotScreen={onRobotScreen} />
        </div>
        <svg className="st-tw__leader" aria-hidden="true">
          <path ref={lineRef} />
          <circle ref={dotRef} r="0" />
        </svg>
        <section ref={videoRef} aria-label="Video trực tiếp từ camera robot"
          className={`${swapped ? 'st-tw__main' : 'st-tw__lens'} st-tw__video st-tone-${tone}${moving ? ' is-moving' : ''}`}>
          {player}
        </section>
        {folded
          ? <button type="button" className="st-tw__show" onClick={() => setFolded(false)}>
            <Video size={16} aria-hidden="true" />Hiện camera robot
          </button>
          : <div className="st-tw__lensbar">
            <span className="st-tw__lensname">{swapped ? 'Bản đồ 3D' : 'Camera robot'}</span>
            <button type="button" className="st-icon-btn" aria-label="Đổi chỗ video và bản đồ" title="Đổi chỗ video và bản đồ"
              onClick={() => setSwapped(value => !value)}>
              <ArrowLeftRight size={16} aria-hidden="true" />
            </button>
            {!swapped && <button type="button" className="st-icon-btn" aria-label="Thu nhỏ video" title="Thu nhỏ video" onClick={() => setFolded(true)}>
              <Minimize2 size={16} aria-hidden="true" />
            </button>}
          </div>}
      </div>
      {feed}

      <section className="st-tw__panel" aria-label="Thông tin buổi tham quan" data-tab={tab}>
        <button type="button" className="st-tw__grab" aria-expanded={sheetOpen}
          aria-label={sheetOpen ? 'Thu gọn bảng thông tin' : 'Mở bảng thông tin'} onClick={() => setSheetOpen(value => !value)}>
          <span aria-hidden="true" />
        </button>
        {/* The tabs head the panel from a tablet up, so a picked tab opens right under them; a phone pins them to the bottom. */}
        {tabs(() => setSheetOpen(true))}
        {now}
        {voteOpen && !sheetOpen && <button type="button" className="st-e-vote-call st-tw__vote-call" onClick={() => setSheetOpen(true)}>
          <Vote size={16} aria-hidden="true" /><span>Đang mở bầu chọn điểm đến. Mở phiếu bầu</span><ArrowRight size={16} aria-hidden="true" />
        </button>}
        {voteOpen && tab !== 'stream' && <button type="button" className="st-e-vote-call st-tw__vote-jump" onClick={onShowVote}>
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
 * The journey beside the current stop: the stop count and progress, a metro schematic of the stops plus the finish
 * with the server's stop states, then the next stop. The stop being viewed is the caption's title, so the rail does not
 * repeat it. Full stop names and states stay in the stations for assistive technology; the "Lộ trình" tab lists them.
 */
function JourneyRail({ pois, snapshot, compact = false }: { pois: PoiDetail[]; snapshot: StudentTourSnapshot; compact?: boolean }) {
  const { states, percent, minutes, position } = journeyProgress(pois, snapshot)
  const returning = snapshot.step === 'returning'
  const { currentPoi, nextPoi } = snapshot
  // On a voting Tour the next POI is unknown until the ballot closes; "the finish" is only said when nothing is left.
  const finishNext = !states.includes('later')
  const voting = pois.some((poi) => poi.progress)
  const then = returning || !currentPoi ? null
    : nextPoi ? nextPoi.title : finishNext ? 'Về điểm kết thúc' : voting ? 'Chưa chốt, theo bầu chọn' : null
  return (
    <section className="st-x-rail" aria-label="Hành trình">
      <div className="st-x-rail__row">
        <span className="st-x-rail__count" title="Điểm dừng"><Route size={16} aria-hidden="true" /><b>{position}</b>/{pois.length}</span>
        <span className="st-x-rail__meta">
          <b role="progressbar" aria-label="Tiến độ hành trình" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>{percent}%</b>
          {minutes ? <span><Clock3 size={13} aria-hidden="true" />còn {minutes} phút</span> : null}
        </span>
      </div>
      {compact
        ? <span className="st-tw__meter" aria-hidden="true"><i style={{ width: `${percent}%` }} /></span>
        : <StudentMetroFlow pois={pois} snapshot={snapshot} />}
      {then && <p className="st-x-rail__then"><ArrowRight size={14} aria-hidden="true" /><small>Kế tiếp</small><b>{then}</b></p>}
    </section>
  )
}
