import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Crosshair, Eye, EyeOff, LoaderCircle, Map as MapIcon, Minimize2, Play, Scan, Square, Video, type LucideIcon } from 'lucide-react'
import type { Object3D } from 'three'
import { mapConfigFor, mapToScenePose, type MapPose } from '../../digital-twin/map-config'
import { useTwinMap, type UploadedModelRef } from '../../digital-twin/use-uploaded-model'
import { twinFrameloop, useTwinVisibility } from '../../digital-twin/frameloop'
import type { ScenePoint } from '../../digital-twin/trail'
import { visibleAspect, type TwinViewInset } from '../../digital-twin/view-inset'
import type { TwinFocus, TwinScreenPoint, TwinStopVote } from '../../digital-twin/TwinScene'
import type { TwinLead } from '../../digital-twin/LeadPath'
import { useStable } from '../../../components/ui/use-stable'
import { useBallot } from '../../tour-vote/use-ballot'
import { VOTE_PAUSED_TEXT, voteRefusal, type BallotLockedStop, type TourBallot } from '../../tour-vote/vote'
import type { ViewerRobotPosition } from '../invitation/student-tour-view'
import type { PoiDetail } from '../student-types'
import { StopCard } from './StopCard'
import {
  VIEWER_ROBOT_ID, ballotStopId, countdownFraction, framePoints, placedPois, twinCalibrated, viewerModelKey, stopStatesOf, viewerLeadPoints, viewerStopViews, viewerTwinRobot, viewerTwinRoute, voteColumnsOf,
  type PlacedPoi,
} from './viewer-twin-model'

const TwinScene = lazy(() => import('../../digital-twin/TwinScene'))
/** How long the camera stays on the stop the vote decided before it goes back to the robot. */
export const DECISION_SHOT_MS = 3000
/** How long the journey replay stays on each stop. */
export const REPLAY_STEP_MS = 2000

/**
 * The camera's three views (ADR-0091 viewer layout update): following the robot, the whole route with the robot, and
 * straight down while still following. A preview has no robot, so it offers the last two only.
 */
export type TwinView = 'follow' | 'wide' | 'top'
const TWIN_VIEWS: { view: TwinView; label: string; Icon: LucideIcon }[] = [
  { view: 'follow', label: 'Theo robot', Icon: Crosshair },
  { view: 'wide', label: 'Toàn cảnh', Icon: Scan },
  { view: 'top', label: 'Từ trên cao', Icon: MapIcon },
]

/** Where the Tour robot is drawn on the Twin's canvas, in CSS pixels from its top-left corner. */
export type RobotScreenPoint = TwinScreenPoint

export type ViewerTwinProps = {
  tourId: string
  pois: PoiDetail[]
  /** The map the route runs on; the Twin draws only where it is calibrated for the 3D model. */
  mapKey: string | null | undefined
  /** ADR-0100: the model uploaded for the map's version, drawn where the map has no hand-tuned entry. */
  model?: UploadedModelRef | null
  ballot: TourBallot | null
  locked: BallotLockedStop[]
  shared: boolean
  /** Individual invitations only: ask the AI about a stop. */
  onAskAi?: (poi: PoiDetail) => void
  collapsed: boolean
  onToggle: () => void
  currentPoiId?: string | null
  nextPoiId?: string | null
  /** The stop the robot is driving to now, null while it stands at a stop: its way there is drawn on the map. */
  leadPoiId?: string | null
  /** The Tour robot (`useViewerRobotPosition`); absent before the Tour, which draws the route only. */
  robot?: { position: ViewerRobotPosition | null; samplePose: (now: number) => MapPose | null }
  /** Seconds between drawn frames, for the slow-device guard. */
  onFrameDelta?: (seconds: number) => void
  /** Before the Tour: stops only, no robot, and the stop card only describes. */
  preview?: boolean
  /** After the Tour (with `preview`): the stops it went through, and "Xem lại hành trình" flies the camera along them. */
  journey?: PlacedPoi[]
  title?: string
  /** The collapse button's name; on the stage it turns the Twin off for the video and the 2D map. */
  closeLabel?: string
  /** `card`: a titled, foldable panel. `stage`: the running Tour page's main view, filling its box, with no title bar. */
  variant?: 'card' | 'stage'
  /** Stage: where the robot is drawn on screen, null while it is not. */
  onRobotScreen?: (point: RobotScreenPoint | null) => void
  /** Stage: how far the page's floating parts cover the canvas; the view centres on what is left (full-screen Twin). */
  viewInset?: TwinViewInset | null
}

/**
 * ADR-0091: the Viewer's 3D Twin of the running Tour, read-only. The campus model, the Tour's own robot (never another
 * Tour's), the route's stops coloured by the server's state and, while the ballot is open, a vote column on each
 * candidate and a countdown ring round the robot. A stop opens its card, where the viewer may vote; nothing here
 * commands the robot. Collapsed, the 3D scene is not mounted and its model is not downloaded.
 */
export function ViewerTwin({
  tourId, pois, mapKey, model = null, ballot, locked, shared, onAskAi, collapsed, onToggle, currentPoiId = null, nextPoiId = null, leadPoiId = null, robot, onFrameDelta,
  preview = false, journey, title = 'Bản đồ 3D', closeLabel, variant = 'card', onRobotScreen, viewInset,
}: ViewerTwinProps) {
  const calibrated = twinCalibrated(mapKey)
  // ADR-0100: a map with no hand-tuned entry draws its version's uploaded model, downloaded once the Twin opens.
  const twin = useTwinMap(mapKey, calibrated ? null : model, !collapsed)
  const uploaded = !calibrated && twin.state === 'ready'
  const scene = calibrated ? mapConfigFor(mapKey)?.scene : uploaded ? twin.scene : undefined
  const modelKey = calibrated ? viewerModelKey(mapKey) ?? undefined : uploaded ? 'uploaded' as const : undefined
  const close = closeLabel ?? 'Thu gọn bản đồ 3D'
  const stageView = variant === 'stage'
  return <section className={stageView ? 'st-vt st-vt--stage' : 'st-vt'} aria-label={title} data-collapsed={collapsed || undefined}>
    {stageView ? <h3 className="sr-only">{title}</h3> : <div className="st-vt__bar">
      <h3 className="st-vt__title">{title}</h3>
      <span className="st-vt__spacer" />
      <button type="button" className="st-icon-btn" aria-expanded={!collapsed} onClick={onToggle}
        aria-label={collapsed ? 'Mở bản đồ 3D' : close} title={collapsed ? 'Mở bản đồ 3D' : close}>
        {collapsed ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronUp size={18} aria-hidden="true" />}
      </button>
    </div>}
    {!collapsed && (!scene || !mapKey || !modelKey
      ? <p className="st-vt__notice" role="status">{twin.state === 'loading' && !calibrated
        ? <><LoaderCircle size={16} className="st-vt__spin" aria-hidden="true" />Đang tải bản đồ 3D…</>
        : twin.state === 'failed' && !calibrated
          ? 'Không tải được bản đồ 3D của tuyến này, bạn xem vị trí robot trên bản đồ 2D nhé.'
          : 'Tuyến này chưa có bản đồ 3D đã hiệu chỉnh, bạn xem vị trí robot trên bản đồ 2D nhé.'}</p>
      : <ViewerTwinStage tourId={tourId} pois={pois} mapKey={mapKey} scene={scene} modelKey={modelKey} uploadedModel={uploaded ? twin.uploaded : null} ballot={ballot} locked={locked} shared={shared}
        onAskAi={onAskAi} currentPoiId={currentPoiId} nextPoiId={nextPoiId} leadPoiId={preview ? null : leadPoiId} robot={preview ? undefined : robot} onFrameDelta={onFrameDelta} preview={preview} journey={preview ? journey : undefined}
        onRobotScreen={stageView ? onRobotScreen : undefined} viewInset={stageView ? viewInset : undefined} onClose={stageView ? onToggle : undefined} closeLabel={close} />)}
  </section>
}

type StageProps = Omit<ViewerTwinProps, 'collapsed' | 'onToggle' | 'title' | 'mapKey' | 'variant'> & {
  /** Stage: turns the Twin off, named by `closeLabel`. */
  onClose?: () => void
  mapKey: string
  scene: NonNullable<NonNullable<ReturnType<typeof mapConfigFor>>['scene']>
  /** The model the scene is fitted to: a hand-tuned one, or `uploaded` with its loaded object. */
  modelKey: NonNullable<ReturnType<typeof viewerModelKey>> | 'uploaded'
  uploadedModel: Object3D | null
  currentPoiId: string | null
  nextPoiId: string | null
  leadPoiId: string | null
  preview: boolean
}

function ViewerTwinStage({ tourId, pois, mapKey, scene, modelKey, uploadedModel, ballot, locked, shared, onAskAi, currentPoiId, nextPoiId, leadPoiId, robot, onFrameDelta, preview, journey, onRobotScreen, viewInset, onClose, closeLabel }: StageProps) {
  const vote = useBallot(tourId, preview ? null : ballot)
  const [view, setView] = useState<TwinView>(preview ? 'wide' : 'follow')
  const following = view !== 'wide'
  const overhead = view === 'top'
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Stop names on the map; off, only the stop tapped open shows its name, so the moving robot stays in sight.
  const [showNames, setShowNames] = useState(true)

  const views = viewerStopViews(pois, preview ? null : ballot, preview ? [] : locked, preview ? null : currentPoiId, preview ? null : nextPoiId)
  const placed = placedPois(pois)
  const viewsKey = JSON.stringify(views)
  const position = robot?.position ?? null
  const samplePose = robot?.samplePose
  // The leg the robot drives now: from the robot to the stop it will stop at. It goes once the robot is at the stop.
  const leadPoi = leadPoiId ? placed.find(poi => poi.id === leadPoiId) ?? null : null
  const leadPoints = viewerLeadPoints(leadPoi, position, mapKey)
  const route = useStable(viewerTwinRoute(placed, views, scene), `${JSON.stringify(placed.map(poi => [poi.id, poi.title, poi.mapPose]))}|${viewsKey}`)
  const stopStates = useStable(stopStatesOf(views), viewsKey)
  const inset = useStable(viewInset ?? null, viewInset ? `${viewInset.top},${viewInset.right},${viewInset.bottom},${viewInset.left}` : '')
  // A shot of several points fits the part of the screen the page's panels leave uncovered: its shape, and its height
  // against the field of view, which is set over the whole canvas.
  const frameShot = (points: ScenePoint[]) => {
    const width = window.innerWidth, height = Math.max(1, window.innerHeight)
    const shot = framePoints(points, visibleAspect(width, height, inset))
    if (!shot || !inset) return shot
    const visibleHeight = Math.max(height * 0.35, height - Math.max(0, inset.top) - Math.max(0, inset.bottom))
    return { ...shot, distance: shot.distance * height / visibleHeight }
  }
  const voteColumns = useStable(voteColumnsOf(views), viewsKey)

  const twinRobot = useMemo(() => samplePose ? viewerTwinRobot(position, samplePose, mapKey, scene) : null, [position, samplePose, mapKey, scene])
  const robots = useMemo(() => twinRobot ? [twinRobot] : [], [twinRobot])
  const point: ScenePoint | null = twinRobot && position ? (() => {
    const placedPose = mapToScenePose(position.pose, scene.transform)
    return [placedPose.position[0], scene.groundY ?? 0, placedPose.position[2]]
  })() : null
  // The camera flies to the robot once, when it first appears; after that it follows (or stays where the viewer put it).
  const [focus, setFocus] = useState<TwinFocus | null>(null)
  const [flown, setFlown] = useState(false)
  if (point && !flown) { setFlown(true); setFocus({ id: 1, position: point }) }

  // ADR-0065: once the server decides the next stop, the camera shows it for a moment, then goes back to the robot. It
  // never moves while the viewer is dragging: the way back waits for the drag to end.
  const decision = preview ? null : ballot?.decision ?? null
  const decidedPoi = decision ? placed.find(poi => ballotStopId(poi, ballot) === decision.stopId) ?? null : null
  const [shownDecision, setShownDecision] = useState<string | null>(null)
  const [decisionShot, setDecisionShot] = useState<'showing' | 'due' | null>(null)
  const [dragging, setDragging] = useState(false)
  if (decision && decidedPoi && decision.stopId !== shownDecision) {
    setShownDecision(decision.stopId)
    setDecisionShot('showing')
    const at = mapToScenePose(decidedPoi.mapPose, scene.transform).position
    setFocus(value => ({ id: (value?.id ?? 0) + 1, position: [at[0], scene.groundY ?? 0, at[2]] }))
  }
  useEffect(() => {
    if (decisionShot !== 'showing') return
    const timer = window.setTimeout(() => setDecisionShot('due'), DECISION_SHOT_MS)
    return () => window.clearTimeout(timer)
  }, [decisionShot, shownDecision])
  if (decisionShot === 'due' && !dragging) {
    setDecisionShot(null)
    if (following && point) setFocus(value => ({ id: (value?.id ?? 0) + 1, position: point }))
  }
  // ADR-0091: while the ballot takes votes each candidate carries its own "Bầu" button on the map. When a ballot opens the
  // camera stops following and draws back to show the robot and every candidate at once; it goes back to the robot when
  // the ballot ends without a decision (a decision has its own shot above) or when the viewer asks to follow again.
  const voting = !preview && vote.phase === 'OPEN'
  const candidates = voting ? placed.filter(poi => views[poi.id]?.state === 'VOTABLE') : []
  const votesByStop: Record<string, TwinStopVote> | null = candidates.length
    ? Object.fromEntries(candidates.map(poi => [poi.id, { mine: vote.mine !== null && vote.mine === ballotStopId(poi, ballot), pending: vote.pending }]))
    : null
  const stopVotes = useStable(votesByStop, JSON.stringify(votesByStop))
  const voteStop = (poiId: string) => {
    const poi = placed.find(item => item.id === poiId)
    const stopId = poi ? ballotStopId(poi, ballot) : null
    if (stopId) vote.cast(stopId)
  }
  // The robot may first report while the ballot is open (its own first flight would then win): frame it all again then.
  const ballotKey = voting && candidates.length && ballot ? `${ballot.stopVisitId}${point ? '|robot' : ''}` : null
  const [framedBallot, setFramedBallot] = useState<string | null>(null)
  const [ballotShot, setBallotShot] = useState(false)
  const newBallot = ballotKey !== null && ballotKey.split('|')[0] !== framedBallot?.split('|')[0]
  if (ballotKey && ballotKey !== framedBallot && (newBallot || ballotShot)) {
    setFramedBallot(ballotKey)
    const spots = candidates.map(poi => mapToScenePose(poi.mapPose, scene.transform).position)
      .map(([x, , z]) => [x, scene.groundY ?? 0, z] as [number, number, number])
    const shot = frameShot(point ? [...spots, point] : spots)
    if (shot) {
      setBallotShot(true)
      setFocus(value => ({ id: (value?.id ?? 0) + 1, ...shot }))
    }
  }
  if (ballotShot && (vote.phase === 'NONE' || vote.phase === 'DECIDED')) {
    setBallotShot(false)
    if (vote.phase === 'NONE' && following && point) setFocus(value => ({ id: (value?.id ?? 0) + 1, position: point }))
  }
  // After the Tour: the camera visits the stops it went through, one by one, and waits while the viewer drags.
  const [replayAt, setReplayAt] = useState<number | null>(null)
  const [shotAt, setShotAt] = useState<number | null>(null)
  if (replayAt !== shotAt) {
    setShotAt(replayAt)
    const stop = replayAt !== null ? journey?.[replayAt] : undefined
    if (stop) {
      const at = mapToScenePose(stop.mapPose, scene.transform).position
      setFocus(value => ({ id: (value?.id ?? 0) + 1, position: [at[0], scene.groundY ?? 0, at[2]] }))
    }
  }
  const replayLength = journey?.length ?? 0
  useEffect(() => {
    if (replayAt === null || dragging) return
    const timer = window.setTimeout(() => setReplayAt(replayAt + 1 < replayLength ? replayAt + 1 : null), REPLAY_STEP_MS)
    return () => window.clearTimeout(timer)
  }, [replayAt, dragging, replayLength])
  const replayStop = replayAt !== null ? journey?.[replayAt] ?? null : null

  // Keep the shot on the ballot, decided stop or replay stop while it is shown.
  const followed = following && point && decisionShot === null && !ballotShot && replayAt === null ? point : null
  const rear = view === 'follow' ? { paused: dragging } : undefined
  const follow = useStable(followed ? { id: VIEWER_ROBOT_ID, point: followed, rear } : null,
    followed ? `${followed.join(',')}|${rear?.paused}` : '')
  // The line from the camera view ends on the robot's body, a little above its footprint.
  const projected = point && onRobotScreen ? { point: [point[0], point[1] + 0.25, point[2]] as ScenePoint, onScreen: onRobotScreen } : null
  const projectPoint = useStable(projected, projected ? projected.point.join(',') : '')

  // Brighter and glowing while the viewer follows the robot.
  const leadEmphasis = view === 'follow' && !ballotShot
  const leadStale = position?.stale ?? false
  const lead = useStable<TwinLead | null>(leadPoints ? {
    points: leadPoints, transform: scene.transform, groundY: scene.groundY, scale: scene.robotScale, emphasis: leadEmphasis, faded: leadStale,
    // A stale robot stays where it was last seen, so its line does too.
    start: leadStale ? undefined : samplePose,
  } : null, leadPoints ? `${JSON.stringify(leadPoints)}|${leadEmphasis}|${leadStale}` : '')

  const currentPoi = pois.find(poi => poi.id === currentPoiId)
  const fraction = vote.phase === 'OPEN' ? countdownFraction(vote.left, currentPoi?.dwellSeconds) : null
  const countdown = useStable(twinRobot && fraction !== null ? { robotId: VIEWER_ROBOT_ID, fraction: Math.round(fraction * 60) / 60 } : null, twinRobot && fraction !== null ? String(Math.round(fraction * 60)) : '')

  const stage = useRef<HTMLDivElement>(null)
  const { onScreen, pageVisible } = useTwinVisibility(stage)
  const frameloop = twinFrameloop({ simulation: false, tourRunning: true, onScreen, pageVisible })

  const selected = placed.find(poi => poi.id === selectedId) ?? null
  const selectedView = selected ? views[selected.id] : null
  const selectedStopId = selected ? ballotStopId(selected, ballot) : null
  const caption = journey ? (replayStop ? `Điểm ${replayAt! + 1}/${journey.length}: ${replayStop.title}` : `Bạn đã đi qua ${journey.length} điểm dừng.`)
    : preview ? 'Xem trước các điểm dừng của tuyến.'
    : !position ? 'Robot chưa báo vị trí.'
      : !twinRobot ? 'Robot chưa báo vị trí trên bản đồ của tuyến này.'
        : position.stale ? 'Vị trí robot đã cũ, đang chờ cập nhật.' : null
  const robotLabel = twinRobot ? ', có robot dẫn tour' : ''
  // Choosing a view again puts the camera back on it, so a viewer who dragged away has one way home.
  const chooseView = (next: TwinView) => {
    setView(next)
    setBallotShot(false)
    if (next === 'wide') {
      const spots = placed.map(poi => mapToScenePose(poi.mapPose, scene.transform).position)
        .map(([x, , z]) => [x, scene.groundY ?? 0, z] as [number, number, number])
      const shot = frameShot(point ? [...spots, point] : spots)
      if (shot) setFocus(value => ({ id: (value?.id ?? 0) + 1, ...shot }))
    } else if (point) setFocus(value => ({ id: (value?.id ?? 0) + 1, position: point }))
  }
  const pressed = (item: TwinView) => item === 'follow' ? view === 'follow' && !ballotShot : view === item

  return <div className="st-vt__body">
    <div className="st-vt__views" role="toolbar" aria-label="Điều khiển góc nhìn bản đồ 3D">
      {TWIN_VIEWS.filter(item => !preview || item.view !== 'follow').map(({ view: item, label, Icon }) =>
        <button key={item} type="button" className="st-vt__view" aria-pressed={pressed(item)} title={label}
          disabled={item === 'follow' && !point} onClick={() => chooseView(item)}>
          <Icon size={16} aria-hidden="true" /><span>{label}</span>
        </button>)}
    </div>
    <div className="st-vt__tools" role="toolbar" aria-label="Công cụ bản đồ 3D">
      <button type="button" className="st-icon-btn st-vt__tool" aria-pressed={showNames} onClick={() => setShowNames(value => !value)}
        aria-label={showNames ? 'Ẩn tên điểm dừng' : 'Hiện tên điểm dừng'} title={showNames ? 'Ẩn tên điểm dừng' : 'Hiện tên điểm dừng'}>
        {showNames ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
      {journey && journey.length > 0 && <button type="button" className="st-vt__replay" aria-pressed={replayAt !== null}
        onClick={() => setReplayAt(value => value === null ? 0 : null)}>
        {replayAt === null ? <Play size={16} aria-hidden="true" /> : <Square size={14} aria-hidden="true" />}
        {replayAt === null ? 'Xem lại hành trình' : 'Dừng xem lại'}
      </button>}
      {onClose && <button type="button" className="st-icon-btn st-vt__tool" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
        {/* Around the Tour the 3D map folds back into its card; on the live page it gives the stage back to the video. */}
        {preview ? <Minimize2 size={18} aria-hidden="true" /> : <Video size={18} aria-hidden="true" />}
      </button>}
    </div>
    <div ref={stage} className="st-vt__stage" data-frameloop={frameloop}>
      <div className="st-vt__canvas" role="img" aria-label={`Bản đồ 3D với ${placed.length} điểm dừng${robotLabel}`}>
        <Suspense fallback={<p className="st-vt__loading"><LoaderCircle size={16} className="st-vt__spin" aria-hidden="true" />Đang tải bản đồ 3D…</p>}>
          <TwinScene modelKey={modelKey} uploadedModel={uploadedModel} robots={robots} route={route} showRoute selectedStopId={selectedId} overhead={overhead} showLabels={showNames}
            focus={focus} frameloop={frameloop} follow={follow}
            onSelectStop={id => setSelectedId(value => value === id ? null : id)} onClearStop={() => setSelectedId(null)} stopStates={stopStates} voteColumns={voteColumns} stopVotes={stopVotes} onVoteStop={voteStop} countdown={countdown} onFrameDelta={onFrameDelta} onCameraInteraction={setDragging} projectPoint={projectPoint} viewInset={inset} lead={lead} />
        </Suspense>
      </div>
      {!preview && vote.phase === 'PAUSED' && <p className="st-vt__overlay" role="status">{VOTE_PAUSED_TEXT}</p>}
      {/* A vote from a map button refused by the server says why here; the stop card says it itself while open. */}
      {!preview && !selected && vote.error != null && <p className="st-vt__overlay" role="alert">{voteRefusal(vote.error)}</p>}
      {selected && selectedView && <StopCard poi={selected} view={selectedView} phase={vote.phase} preview={preview}
        mine={Boolean(vote.mine && vote.mine === selectedStopId)}
        pending={vote.pending} error={vote.error} shared={shared}
        onVote={() => { if (selectedStopId) vote.cast(selectedStopId) }}
        onAskAi={onAskAi && !preview ? () => onAskAi(selected) : undefined} onClose={() => setSelectedId(null)} />}
    </div>
    {/* The 3D stops answer the pointer only; the same card opens from this list by keyboard or screen reader. */}
    {placed.length > 0 && <ol className="st-vt__stops" aria-label="Các điểm dừng trên bản đồ 3D">
      {placed.map(poi => <li key={poi.id}>
        <button type="button" className="st-vt__stop" aria-pressed={selectedId === poi.id} aria-label={`${poi.title}, xem thông tin điểm`}
          onClick={() => setSelectedId(value => value === poi.id ? null : poi.id)}>
          <span className="st-vt__stop-order" aria-hidden="true">{poi.order}</span>{poi.title}
        </button>
      </li>)}
    </ol>}
    {twinRobot?.showViewCone && <p className="st-vt__legend"><span className="st-vt__cone-swatch" aria-hidden="true" />Hướng camera đang quay</p>}
    {caption && <p className="st-vt__caption" aria-live={journey ? 'polite' : undefined}>{caption}</p>}
  </div>
}
