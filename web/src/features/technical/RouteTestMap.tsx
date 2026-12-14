import { useId } from 'react'
import { Bot } from 'lucide-react'
import { fitView, type FittedView } from '../administration/pois/map/fit-view'
import { rosToImage, type RosPoint } from '../administration/pois/map/occupancy-grid'
import { endsAt, pathAhead, trimEnd } from '../administration/pois/map/planned-path'
import { RobotMark } from '../administration/pois/map/RobotMark'
import { robotMarkLength } from '../administration/pois/map/robot-footprint'
import { useMapRaster } from '../administration/pois/map/use-map-raster'
import { ZoomableMap } from '../administration/pois/map/ZoomableMap'
import type { VersionedRoute } from '../administration/routes/versioned-api'
import type { RouteRobotTestRunView } from './api/technical'
import { useRobotDiagnostics } from './technical-hooks'

const PENDING = '#173b5f'
const CURRENT = '#2563eb'
const ARRIVED = '#15803d'
const MISSED = '#b23e31'

export type MapRoute = Pick<VersionedRoute, 'mapVersionId' | 'mapKey' | 'startX' | 'startY' | 'stops'>

const mapHeight = 'h-64 sm:h-[340px] xl:h-[400px]'
const frame = `${mapHeight} grid place-items-center rounded-xl bg-[#f2f7fa] p-4 text-center text-[13px] text-muted`

/** The point a leg node stands at: `S` is the revision's start pose, anything else a stop's POI revision. */
function nodePoint(route: MapRoute, node: string): RosPoint | null {
  if (node === 'S') return { x: route.startX, y: route.startY }
  return route.stops.find(stop => stop.poiRevisionId === node) ?? null
}

/**
 * The route's stops on its own map raster with the robot where it says it is, for the robot route test. Only the leg
 * the robot is driving now is drawn, from the robot to the stop it is heading for; the legs behind it are not, so
 * nothing cuts back across the map. That line is the Nav2 path the robot itself reported (ADR-0082), cut at the robot
 * and drawn faded once it goes stale. A path is never invented here: with no reported path for this leg the line falls
 * back to straight and the caption says so, with the reason.
 */
export function RouteTestMap({ route, run, robotCode, running }: {
  route: MapRoute
  /** The newest run, or null before the route has been driven; without one no leg is drawn. */
  run: RouteRobotTestRunView | null
  /** The robot whose position is drawn: the one on the run, else the one ready for this map. */
  robotCode: string | null
  running: boolean
}) {
  const { map, error, retry } = useMapRaster(route.mapVersionId)
  const diagnostics = useRobotDiagnostics(robotCode ?? '', running ? 3000 : false)
  const arrowId = useId()
  const arrow = `${arrowId}-arrow`

  const reported = diagnostics.data
  // The robot is drawn only on the map it says it is on, like every other pose on these screens.
  const pose = reported?.pose && reported.assignedMapKey === route.mapKey ? reported.pose : null
  const stops = [...route.stops].sort((a, b) => a.stopOrder - b.stopOrder)

  const legs = run?.legs ?? []
  const current = legs.find(leg => leg.status === 'Running') ?? null
  // A stop reads from the last leg that ended at it; Deviated and Failed both mean the robot did not arrive within the threshold.
  const stateOf = (node: string) => {
    if (current?.toNode === node) return 'target' as const
    const leg = [...legs].reverse().find(item => item.toNode === node)
    if (!leg || leg.status === 'Pending' || leg.status === 'Running') return 'pending' as const
    return leg.status === 'Arrived' ? 'arrived' as const : 'missed' as const
  }

  const target = current ? nodePoint(route, current.toNode) : null
  const legStart = current ? nodePoint(route, current.fromNode) : null
  const from = pose ?? legStart

  // A path of one point draws no line, so it counts as nothing reported.
  const reportedPoints = reported?.plannedPath?.points ?? []
  const reportedPath = reportedPoints.length >= 2 ? reportedPoints : null
  // Nav2 plans to its goal, so a path that does not end at this leg's stop was planned for another goal.
  const navPath = pose && target && reportedPath && endsAt(reportedPath, target) ? pathAhead(reportedPath, pose) : null
  const navStale = Boolean(navPath) && !reported?.plannedPathFresh

  const poseNote = !robotCode ? 'Chưa có robot cho tuyến này.'
    : !reported?.pose ? 'Robot chưa báo vị trí.'
      : !pose ? 'Robot báo vị trí trên bản đồ khác.'
        : reported.telemetryFresh ? '' : 'Vị trí robot đã cũ, vẽ mờ đến khi robot báo lại.'
  const legNote = !current ? '' : !target ? 'Điểm dừng của chặng đang đi không có trên bản đồ này.'
    : navPath ? (navStale ? 'Đường Nav2 robot báo đã cũ, vẽ mờ đến khi robot báo lại.' : '')
      : !pose ? 'Chặng đang đi vẽ thẳng từ điểm trước tới điểm dừng.'
        : !reportedPath ? 'Robot chưa báo đường Nav2, chặng đang đi vẽ thẳng tới điểm dừng.'
          : 'Đường Nav2 robot báo thuộc chặng khác, chặng đang đi vẽ thẳng tới điểm dừng.'

  let body
  if (error) body = <div className={frame}>
    <p>Không tải được bản đồ.<br /><button type="button" className="mt-1 font-semibold text-[#1d4ed8] underline underline-offset-2" onClick={retry}>Thử lại</button></p>
  </div>
  else if (!map) body = <p aria-busy="true" className={frame}>Đang tải bản đồ…</p>
  else {
    const at = (point: RosPoint) => rosToImage(map, point)
    const startAt = at({ x: route.startX, y: route.startY })
    const robotAt = pose ? at(pose) : null
    // The reported path is fitted too: a detour around an obstacle can leave the box the stops alone would make.
    const points = [startAt, ...stops.map(at), ...(robotAt ? [robotAt] : []), ...(navPath?.map(at) ?? [])]
    const fitted = fitView(map, points)

    // Markers are sized with the view's unit, so they stay the same size on screen at every zoom while the map grows.
    const draw = (view: FittedView) => {
      const u = view.unit * 1.7
      // The Nav2 path the robot reported, else the straight fallback; both end short of the stop so the arrow stays visible.
      const legPath = navPath ?? (from && target ? [from, target] : null)
      const drawn = legPath ? trimEnd(legPath.map(at), 12 * u) : null
      const line = drawn?.map(point => `${point.u},${point.v}`).join(' ')
      return <>
        <defs>
          <marker id={arrow} viewBox="0 0 10 10" refX={7} refY={5} markerWidth={3.2} markerHeight={3.2} orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill={CURRENT} />
          </marker>
        </defs>
        {line && <g data-testid="route-test-leg" data-source={navPath ? 'nav2' : 'straight'} opacity={navStale ? 0.45 : 1}>
          <polyline points={line} fill="none" stroke={CURRENT} strokeWidth={4 * u} strokeLinecap="round" strokeLinejoin="round" markerEnd={`url(#${arrow})`} />
          {/* Lucian #186: the light dashes run along the line towards the stop, so the drawing says which way the robot is going. */}
          <polyline className="ui-path-flow" points={line} fill="none" stroke="#bfdbfe" strokeWidth={4 * u} strokeLinecap="round" strokeLinejoin="round"
            style={{ strokeDasharray: `${9 * u} ${13 * u}`, ['--ui-path-flow-shift' as string]: `${-22 * u}` }} />
        </g>}
        <circle cx={startAt.u} cy={startAt.v} r={6 * u} fill="#fff" stroke={PENDING} strokeWidth={2.5 * u} />
        {stops.map(stop => {
          const point = at(stop)
          const state = stateOf(stop.poiRevisionId)
          const fill = state === 'target' ? CURRENT : state === 'arrived' ? ARRIVED : state === 'missed' ? MISSED : PENDING
          return <g key={`${stop.stopOrder}-${stop.poiRevisionId}`}>
            <circle cx={point.u} cy={point.v} r={(state === 'target' ? 10 : 8) * u} fill={fill} stroke="#fff" strokeWidth={2 * u} />
            <text x={point.u} y={point.v + 3.4 * u} textAnchor="middle" fill="#fff" fontSize={9 * u} fontWeight={700}>{stop.stopOrder}</text>
          </g>
        })}
        {robotAt && pose && <RobotMark at={robotAt} heading={map.origin[2] - pose.yaw} length={robotMarkLength(map.resolution, u)} unit={u} fresh={Boolean(reported?.telemetryFresh)} />}
      </>
    }

    body = <div className="relative">
      <ZoomableMap key={map.imageUrl} map={map} fitted={fitted} reveal={robotAt ?? undefined} className={mapHeight} role="img"
        label="Bản đồ tuyến: điểm dừng, vị trí robot và chặng robot đang đi. Cuộn chuột để phóng to, kéo để di chuyển.">{draw}</ZoomableMap>
      {/* Which robot the drawing is of. The leg it is on is the run block's line beside the map, so it is not repeated here. */}
      {robotCode && <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-full border border-[#e2e8f0] bg-white/95 px-2.5 py-1 text-xs font-medium text-[#334155] shadow-xs">
        <i aria-hidden="true" className={`size-2 rounded-full ${pose && reported?.telemetryFresh ? 'bg-[#2563eb]' : 'bg-[#94a3b8]'}`} />
        <span className="font-mono">{robotCode}</span>
        {pose && !reported?.telemetryFresh && <span className="text-[#64748b]">vị trí cũ</span>}
      </span>}
    </div>
  }

  return (
    <div>
      {body}
      {map && <ul aria-label="Chú giải bản đồ" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#516477]">
        <li className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2.5 rounded-full border-2 border-[#173b5f] bg-white" />Xuất phát</li>
        {robotCode && <li className="inline-flex items-center gap-1.5"><Bot aria-hidden="true" className="size-3.5 shrink-0 text-[#dc2626]" strokeWidth={2.5} />Vị trí robot hiện tại</li>}
        {current && <li className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="h-1 w-4 rounded-full bg-[#2563eb]" />Chặng đang đi</li>}
        {legs.some(leg => leg.status === 'Arrived') && <li className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2.5 rounded-full bg-[#15803d]" />Đã tới</li>}
        {legs.some(leg => leg.status === 'Deviated' || leg.status === 'Failed') && <li className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2.5 rounded-full bg-[#b23e31]" />Không đạt</li>}
        {(!run || legs.some(leg => leg.status === 'Pending')) && <li className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2.5 rounded-full bg-[#173b5f]" />{run ? 'Chưa đi' : 'Điểm dừng'}</li>}
      </ul>}
      {(poseNote || legNote) && <p className="mt-2 text-xs text-muted">{[poseNote, legNote].filter(Boolean).join(' ')}</p>}
    </div>
  )
}
