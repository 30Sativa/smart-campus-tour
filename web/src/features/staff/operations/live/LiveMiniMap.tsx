import { useId } from 'react'
import { Bot } from 'lucide-react'
import { Bot, Maximize2 } from 'lucide-react'
import { Link } from 'react-router'
import { fitView, type FittedView } from '../../../administration/pois/map/fit-view'
import { rosToImage, type RosPoint } from '../../../administration/pois/map/occupancy-grid'
import { ROBOT_LENGTH, ROBOT_WIDTH } from '../../../administration/pois/map/robot-footprint'
import { useMapRaster } from '../../../administration/pois/map/use-map-raster'
import { ZoomableMap } from '../../../administration/pois/map/ZoomableMap'
import { twinIconButton } from '../../../digital-twin/twin-classes'
import type { TourDetails } from '../../../administration/tours/types'
import { tourLegs } from '../../components/fleet-twin'
import { useFleetRobot } from '../fleet-telemetry'
import { endsAt, miniMapLegs, trimEnd } from './mini-map-legs'

const STOP = '#173b5f'
const CURRENT = '#2563eb'
const ROBOT = '#dc2626'

const sameId = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase()

/**
 * A small map of the Tour's route on its uploaded map version (the raster
 * the route screens draw), with the stop the Tour is at or heading to and the
 * robot's own reported position. Of the route only the leg the robot is on or
 * leaves for next is drawn, from the Tour state (`tourLegs`), in blue with an
 * arrow; the stops mark the rest. While the robot drives, the leg starts at its
 * reported position and follows the path the robot planned (ADR-0082), faded

 * once that path is old, or a straight line without one. It opens framed on the
 * route and the robot and follows them until someone zooms or drags it; the
 * Digital Twin link sits beside it, so a drag or a zoom button never leaves the page.

 * once that path is old, or a straight line without one. The wheel zooms and a
 * drag pans to watch the robot; once zoomed, the view moves back to the robot
 * when it drives out of sight. `twinLink` adds the button that opens the Digital
 * Twin, for a page that does not already show one.
 */
export function LiveMiniMap({ detail, twinLink = true }: { detail: TourDetails; twinLink?: boolean }) {
  const revision = detail.routeRevision
  const { robot } = useFleetRobot(detail.reservation?.robotCode)
  const { map, error } = useMapRaster(revision?.mapVersionId)
  const currentId = detail.tour.state === 'RUNNING' ? detail.execution?.currentRevisionStopId : null
  const current = revision?.stops.find(stop => sameId(stop.id, currentId)) ?? null
  // The robot's pose is drawn only on the map it says it is on.
  const pose = robot?.pose && revision && robot.mapKey === revision.mapKey ? robot.pose : null
  const arrow = `${useId()}-arrow`
  const planned = tourLegs(detail)
  // The end gets its own mark only where no stop already stands.
  const routeEnd = planned.at(-1)?.to
  const endAlone = routeEnd && !revision?.stops.some(stop => stop.x === routeEnd.x && stop.y === routeEnd.y) ? routeEnd : null
  const driving = detail.tour.state === 'RUNNING' && ['NAVIGATING', 'RETURNING_TO_END'].includes(detail.execution?.currentStep ?? '')
  // The planned path is on the same map as the pose: it is used only with a pose drawn on this map. It is Nav2's plan
  // for the goal the robot is driving to, so it is drawn only for the leg this Tour is on: right after a leg changes,
  // the last report can still carry the plan of the previous goal. A robot that reports its leg must report this one.
  // Without the fleet command path the robot reports no leg (ADR-0082); its path then counts when it ends at this
  // leg's target, since Nav2's plan ends at its goal.
  const reported = robot?.plannedPath?.points ?? null
  const target = planned.find(leg => leg.kind === 'next')?.to
  const thisLeg = robot?.legId
    ? sameId(robot.legId, detail.execution?.currentLegId)
    : !!reported && !!target && endsAt(reported, target)
  // An old path is still the robot's last plan, closer to its way than a line through the walls: it is drawn faded,
  // like an old pose, until the robot reports a new one.
  const path = driving && pose && thisLeg ? reported : null
  const pathStale = !!path && !robot?.plannedPathFresh
  // Without this leg's path the caption says which of the three reasons it is, so the robot side can be checked.
  const reportedEnd = reported?.at(-1)
  const straightWhy = !reported
    ? 'Robot chưa gửi đường Nav2'
    : robot?.legId
      ? 'Đường robot gửi là của chặng khác'
      : reportedEnd && target
        ? `Đường Nav2 robot gửi kết thúc cách điểm dừng này ${Math.hypot(reportedEnd.x - target.x, reportedEnd.y - target.y).toFixed(1)} m`
        : 'Robot chưa gửi đường Nav2'

  const caption = <p className="mt-2 text-xs text-muted">
    {current ? `Điểm dừng hiện tại: ${current.stopOrder}. ${current.name}. ` : ''}
    {!robot?.pose ? 'Robot chưa báo vị trí.' : !pose ? 'Robot báo vị trí trên bản đồ khác.' : robot.poseFresh ? '' : 'Vị trí robot đã cũ. '}
    {!driving || !pose ? '' : pathStale ? 'Đường robot tính đã cũ, vẽ mờ đến khi robot báo đường mới.' : path ? 'Chặng đang tới theo đường robot tự tính.' : `${straightWhy}, chặng đang tới vẽ thẳng.`}
  </p>

  let body
  if (!revision) body = <p className="grid h-44 place-items-center rounded-xl bg-[#f8fafc] p-4 text-center text-[13px] text-muted">Tour này không có tuyến trên bản đồ.</p>
  else if (error) body = <p className="grid h-44 place-items-center rounded-xl bg-[#f8fafc] p-4 text-center text-[13px] text-muted">Không tải được bản đồ.</p>
  else if (!map) body = <p aria-busy="true" className="grid h-44 place-items-center rounded-xl bg-[#f8fafc] text-[13px] text-muted">Đang tải bản đồ…</p>
  else {
    const at = (point: RosPoint) => rosToImage(map, point)
    const start = { x: revision.startX, y: revision.startY }
    const legs = miniMapLegs(planned, driving ? pose : null, path)
    const endAt = endAlone ? at(endAlone) : null
    const robotAt = pose ? at(pose) : null
    const points = [start, ...revision.stops, ...legs.flatMap(leg => leg.points)].map(at)
    const fitted = fitView(map, robotAt ? [...points, robotAt] : points)
    const startAt = at(start)

    // Markers are sized with the view's unit, so they stay the same size on screen at every zoom while the map grows.
    const draw = (view: FittedView) => {
      const u = view.unit * 1.7
      return <>
      <defs>
        <marker id={arrow} viewBox="0 0 10 10" refX={7} refY={5} markerWidth={3.2} markerHeight={3.2} orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill={CURRENT} />
        </marker>
      </defs>
      {legs.filter(leg => leg.kind === 'next').map((leg, index) => {
        // The arrow stops at the edge of the stop it points to, so the stop's dot does not hide it.
        const line = trimEnd(leg.points.map(at), 12 * u).map(point => `${point.u},${point.v}`).join(' ')
        return <polyline key={`n${index}`} points={line} fill="none" stroke={CURRENT} strokeWidth={4 * u} strokeLinecap="round" strokeLinejoin="round" opacity={pathStale ? 0.45 : 1} markerEnd={`url(#${arrow})`} />
      })}
      <circle cx={startAt.u} cy={startAt.v} r={6 * u} fill="#fff" stroke={STOP} strokeWidth={2.5 * u} />
      {endAt && <rect x={endAt.u - 6 * u} y={endAt.v - 6 * u} width={12 * u} height={12 * u} fill={STOP} stroke="#fff" strokeWidth={2 * u} />}
      {revision.stops.map(stop => {
        const point = at(stop)
        const isCurrent = current === stop
        return <circle key={`${stop.stopOrder}-${stop.poiRevisionId}`} cx={point.u} cy={point.v} r={(isCurrent ? 10 : 7) * u} fill={isCurrent ? CURRENT : STOP} stroke="#fff" strokeWidth={2 * u} />
      })}
      {robotAt && pose && <RobotMark at={robotAt} heading={map.origin[2] - pose.yaw} length={Math.max(ROBOT_LENGTH / map.resolution, ROBOT_MIN_LENGTH * u)} unit={u} fresh={!!robot?.poseFresh} />}
      </>
    }
    body = <ZoomableMap key={map.imageUrl} map={map} fitted={fitted} className="h-44" role="img" label="Bản đồ nhỏ tuyến robot sẽ đi, vị trí robot và điểm dừng">{draw}</ZoomableMap>
    const draw = (view: FittedView) => {
      const u = view.unit * 1.7
      return <>
        <defs>
          <marker id={arrow} viewBox="0 0 10 10" refX={7} refY={5} markerWidth={3.2} markerHeight={3.2} orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill={CURRENT} />
          </marker>
        </defs>
        {legs.filter(leg => leg.kind === 'next').map((leg, index) => {
          // The arrow stops at the edge of the stop it points to, so the stop's dot does not hide it.
          const line = trimEnd(leg.points.map(at), 12 * u).map(point => `${point.u},${point.v}`).join(' ')
          return <polyline key={`n${index}`} points={line} fill="none" stroke={CURRENT} strokeWidth={4 * u} strokeLinecap="round" strokeLinejoin="round" opacity={pathStale ? 0.45 : 1} markerEnd={`url(#${arrow})`} />
        })}
        <circle cx={startAt.u} cy={startAt.v} r={6 * u} fill="#fff" stroke={STOP} strokeWidth={2.5 * u} />
        {endAt && <rect x={endAt.u - 6 * u} y={endAt.v - 6 * u} width={12 * u} height={12 * u} fill={STOP} stroke="#fff" strokeWidth={2 * u} />}
        {revision.stops.map(stop => {
          const point = at(stop)
          const isCurrent = current === stop
          return <circle key={`${stop.stopOrder}-${stop.poiRevisionId}`} cx={point.u} cy={point.v} r={(isCurrent ? 10 : 7) * u} fill={isCurrent ? CURRENT : STOP} stroke="#fff" strokeWidth={2 * u} />
        })}
        {robotAt && pose && <RobotMark at={robotAt} heading={map.origin[2] - pose.yaw} length={Math.max(ROBOT_LENGTH / map.resolution, 22 * u)} unit={u} fresh={!!robot?.poseFresh} />}
      </>
    }
    body = <ZoomableMap key={map.imageUrl} map={map} fitted={fitted} reveal={robotAt ?? undefined} className="h-64" role="img"
      label="Bản đồ tuyến robot sẽ đi, vị trí robot và điểm dừng. Cuộn chuột để phóng to, kéo để di chuyển.">{draw}</ZoomableMap>
  }

  return (
    <div>

      {body}

      <div className="relative">
        {body}
        {twinLink && <Link to={twinPath} aria-label="Mở Digital Twin" title="Mở Digital Twin" className={`absolute top-2 left-2 shadow-xs ${twinIconButton(false)}`}><Maximize2 size={15} aria-hidden="true" /></Link>}
      </div>
      {revision && caption}
      <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5"><Bot className="size-3.5 text-[#dc2626]" strokeWidth={2.5} />Robot</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-[#2563eb]" />Điểm dừng hiện tại</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-1 w-4 rounded-full bg-[#2563eb]" />Đang tới</span>
        {endAlone && <span className="inline-flex items-center gap-1.5"><i className="size-2.5 bg-[#173b5f]" />Điểm kết thúc</span>}
      </span>
    </div>
  )
}

/** The shortest the robot is drawn, as long as the current stop's dot is wide: findable, yet no bigger than a stop or a corridor. */
const ROBOT_MIN_LENGTH = 20

/**
 * The robot seen from above at its real footprint (never smaller than a mark that can be found), turned to the
 * heading it reports, with wheels and a nose; the robot icon on it stays upright so it reads as the robot.
 * An old pose is drawn faded.
 */
function RobotMark({ at, heading, length, unit, fresh }: { at: { u: number; v: number }; heading: number; length: number; unit: number; fresh: boolean }) {
  const width = length * ROBOT_WIDTH / ROBOT_LENGTH
  const wheel = { length: length * 0.32, width: width * 0.16 }
  const icon = width * 0.78
  return <g data-testid="robot-mark" transform={`translate(${at.u} ${at.v})`} opacity={fresh ? 1 : 0.45}>
    <g transform={`rotate(${heading * 180 / Math.PI})`}>
      {[-1, 1].flatMap(side => [-1, 1].map(end =>
        <rect key={`${side}${end}`} x={end * length * 0.24 - wheel.length / 2} y={side * (width / 2 + wheel.width * 0.1) - wheel.width / 2} width={wheel.length} height={wheel.width} rx={wheel.width / 2} fill="#1e293b" />))}
      <rect x={-length / 2} y={-width / 2} width={length} height={width} rx={width * 0.28} fill={ROBOT} stroke="#fff" strokeWidth={2 * unit} />
      <path d={`M ${length / 2 + width * 0.05} ${-width * 0.2} L ${length / 2 + width * 0.38} 0 L ${length / 2 + width * 0.05} ${width * 0.2} Z`} fill={ROBOT} stroke="#fff" strokeWidth={1.5 * unit} strokeLinejoin="round" />
    </g>
    <Bot x={-icon / 2} y={-icon / 2} width={icon} height={icon} color="#fff" strokeWidth={2.4} aria-hidden="true" />
  </g>
}
