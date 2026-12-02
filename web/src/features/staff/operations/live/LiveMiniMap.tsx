import { useId } from 'react'
import { Link } from 'react-router'
import { fitView } from '../../../administration/pois/map/fit-view'
import { rosToImage, type RosPoint } from '../../../administration/pois/map/occupancy-grid'
import { useMapRaster } from '../../../administration/pois/map/use-map-raster'
import type { TourDetails } from '../../../administration/tours/types'
import { tourLegs } from '../../components/fleet-twin'
import { useFleetRobot } from '../fleet-telemetry'
import { miniMapLegs, trimEnd } from './mini-map-legs'

const STOP = '#173b5f'
const CURRENT = '#2563eb'
const ROBOT = '#dc2626'
const DRIVEN = '#94a3b8'

const sameId = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase()

/**
 * A small, still map of the Tour's route on its uploaded map version (the raster
 * the route screens draw), with the stop the Tour is at or heading to and the
 * robot's own reported position. The route is drawn the way the robot goes, from
 * the Tour state (`tourLegs`): driven legs in grey, the leg it is on or leaves for
 * next in blue with an arrow, the legs ahead dashed. While the robot drives, its
 * leg starts at its reported position and follows the path the robot planned
 * (ADR-0082), faded once that path is old, or a straight line without one. The
 * whole map opens the Digital Twin.
 */
export function LiveMiniMap({ detail }: { detail: TourDetails }) {
  const revision = detail.routeRevision
  const { robot } = useFleetRobot(detail.reservation?.robotCode)
  const { map, error } = useMapRaster(revision?.mapVersionId)
  const currentId = detail.tour.state === 'RUNNING' ? detail.execution?.currentRevisionStopId : null
  const current = revision?.stops.find(stop => sameId(stop.id, currentId)) ?? null
  // The robot's pose is drawn only on the map it says it is on.
  const pose = robot?.pose && revision && robot.mapKey === revision.mapKey ? robot.pose : null
  const arrow = `${useId()}-arrow`
  const voting = !!revision?.viewerChoosesNextStop
  const planned = tourLegs(detail)
  // The end gets its own mark only where no stop already stands.
  const routeEnd = planned.at(-1)?.to
  const endAlone = routeEnd && !revision?.stops.some(stop => stop.x === routeEnd.x && stop.y === routeEnd.y) ? routeEnd : null
  const driving = detail.tour.state === 'RUNNING' && ['NAVIGATING', 'RETURNING_TO_END'].includes(detail.execution?.currentStep ?? '')
  // The planned path is on the same map as the pose: it is used only with a pose drawn on this map. It is Nav2's plan
  // for the goal the robot reports, so it is drawn only for the leg this Tour is on: right after a leg changes, the
  // last report can still carry the plan of the previous goal.
  const thisLeg = sameId(robot?.legId, detail.execution?.currentLegId)
  // An old path is still the robot's last plan, closer to its way than a line through the walls: it is drawn faded,
  // like an old pose, until the robot reports a new one.
  const path = driving && pose && thisLeg ? robot?.plannedPath?.points ?? null : null
  const pathStale = !!path && !robot?.plannedPathFresh

  const caption = <p className="mt-2 text-xs text-muted">
    {current ? `Điểm dừng hiện tại: ${current.stopOrder}. ${current.name}. ` : ''}
    {voting ? 'Tour bầu chọn: chỉ vẽ chặng đã đi và chặng kế tiếp. ' : ''}
    {!robot?.pose ? 'Robot chưa báo vị trí.' : !pose ? 'Robot báo vị trí trên bản đồ khác.' : robot.poseFresh ? '' : 'Vị trí robot đã cũ. '}
    {!driving || !pose ? '' : pathStale ? 'Đường robot tính đã cũ, vẽ mờ đến khi robot báo đường mới.' : path ? 'Chặng đang tới theo đường robot tự tính.' : 'Robot chưa báo đường đi cho chặng này, chặng đang tới vẽ thẳng.'}
  </p>

  let body
  if (!revision) body = <p className="grid h-44 place-items-center rounded-xl bg-[#f8fafc] p-4 text-center text-[13px] text-muted">Tour này không có tuyến trên bản đồ.</p>
  else if (error) body = <p className="grid h-44 place-items-center rounded-xl bg-[#f8fafc] p-4 text-center text-[13px] text-muted">Không tải được bản đồ.</p>
  else if (!map) body = <p aria-busy="true" className="grid h-44 place-items-center rounded-xl bg-[#f8fafc] text-[13px] text-muted">Đang tải bản đồ…</p>
  else {
    const at = (point: RosPoint) => rosToImage(map, point)
    const start = { x: revision.startX, y: revision.startY }
    const legs = miniMapLegs(planned, driving ? pose : null, path)
    const driven = new Set(legs.filter(leg => leg.kind === 'visited').map(leg => `${leg.to.x},${leg.to.y}`))
    const endAt = endAlone ? at(endAlone) : null
    const robotAt = pose ? at(pose) : null
    const points = [start, ...revision.stops, ...legs.flatMap(leg => leg.points)].map(at)
    const view = fitView(map, robotAt ? [...points, robotAt] : points)
    const u = view.unit * 1.7
    const startAt = at(start)
    body = <svg role="img" aria-label="Bản đồ nhỏ tuyến robot sẽ đi, vị trí robot và điểm dừng" viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} className="block h-44 w-full rounded-xl bg-[#eef2f6]">
      <defs>
        <marker id={arrow} viewBox="0 0 10 10" refX={7} refY={5} markerWidth={3.2} markerHeight={3.2} orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill={CURRENT} />
        </marker>
      </defs>
      <image href={map.imageUrl} x={0} y={0} width={map.width} height={map.height} style={{ imageRendering: 'pixelated' }} opacity={0.9} />
      {legs.filter(leg => leg.kind !== 'next').map((leg, index) => {
        const from = at(leg.from), to = at(leg.to)
        return leg.kind === 'visited'
          ? <line key={`v${index}`} x1={from.u} y1={from.v} x2={to.u} y2={to.v} stroke={DRIVEN} strokeWidth={3 * u} strokeLinecap="round" />
          : <line key={`l${index}`} x1={from.u} y1={from.v} x2={to.u} y2={to.v} stroke={STOP} strokeOpacity={0.45} strokeWidth={2 * u} strokeDasharray={`${5 * u} ${4 * u}`} />
      })}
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
        const passed = !isCurrent && driven.has(`${stop.x},${stop.y}`)
        return <circle key={`${stop.stopOrder}-${stop.poiRevisionId}`} cx={point.u} cy={point.v} r={(isCurrent ? 10 : 7) * u} fill={isCurrent ? CURRENT : passed ? DRIVEN : STOP} stroke="#fff" strokeWidth={2 * u} />
      })}
      {robotAt && <circle cx={robotAt.u} cy={robotAt.v} r={8 * u} fill={ROBOT} fillOpacity={robot?.poseFresh ? 1 : 0.45} stroke="#fff" strokeWidth={2.5 * u} />}
    </svg>
  }

  const robotCode = detail.reservation?.robotCode
  const twinPath = robotCode ? `/staff/digital-twin?robot=${encodeURIComponent(robotCode)}` : '/staff/digital-twin'
  return (
    <Link to={twinPath}className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]" aria-label="Mở Digital Twin">
      {body}
      {revision && caption}
      <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-[#dc2626]" />Robot</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-[#2563eb]" />Điểm dừng hiện tại</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-1 w-4 rounded-full bg-[#94a3b8]" />Đã đi</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-1 w-4 rounded-full bg-[#2563eb]" />Đang tới</span>
        <span className="inline-flex items-center gap-1.5"><i className="w-4 border-t-2 border-dashed border-[#173b5f]/60" />Sắp đi</span>
        {endAlone && <span className="inline-flex items-center gap-1.5"><i className="size-2.5 bg-[#173b5f]" />Điểm kết thúc</span>}
      </span>
    </Link>
  )
}
