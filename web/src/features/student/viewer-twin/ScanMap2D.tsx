import type { KeyboardEvent } from 'react'
import { AlertTriangle, Map as MapIcon } from 'lucide-react'
import { fitView, type FittedView } from '../../administration/pois/map/fit-view'
import { rosToImage, type RosPoint } from '../../administration/pois/map/occupancy-grid'
import { ROBOT_LENGTH, ROBOT_WIDTH } from '../../administration/pois/map/robot-footprint'
import { ZoomableMap } from '../../administration/pois/map/ZoomableMap'
import type { ViewerRobotPosition } from '../invitation/student-tour-view'
import type { PoiDetail } from '../student-types'
import type { ScanMapRaster } from './scan-map'

/** Fixed colours: they sit on the scanned map's white, grey and black, whatever the page theme is. */
const STOP = '#173b5f'
const CURRENT = '#2563eb'
const NEXT = '#d97706'
const ROBOT = '#dc2626'
/** The shortest the robot is drawn, in marker pixels, so a small robot on a large map can still be found. */
const ROBOT_MIN_LENGTH = 14

type PlacedPoi = PoiDetail & { mapPose: NonNullable<PoiDetail['mapPose']> }

type Props = {
  raster: ScanMapRaster
  pois: PoiDetail[]
  currentPoi?: PoiDetail
  nextPoi?: PoiDetail
  /** The Tour robot, already checked to be on this map; null draws none. */
  robot?: ViewerRobotPosition | null
  /** The running Tour: says so when the robot has no position to draw. */
  live?: boolean
  title: string
  /** A stop on the map opens its card. Without it the stops are only drawn. */
  onSelectPoi?: (poi: PoiDetail) => void
}

/**
 * ADR-0099: the route on the robot's own scanned map. Stops stand at their pose in the route's map frame, numbered,
 * faded once passed. A fixed-order route is drawn as a line through its stops; a voting route (ADR-0065) has no fixed
 * order, so only the leg to the next stop is drawn, from the current stop or else from the robot. The robot is drawn at
 * its real footprint, faded when its position is old, with the path it planned when it sent one.
 */
export function ScanMap2D({ raster, pois, currentPoi, nextPoi, robot = null, live = false, title, onSelectPoi }: Props) {
  const placed = pois.filter((poi): poi is PlacedPoi => poi.mapPose !== undefined)
  const at = (point: RosPoint) => rosToImage(raster, point)
  const spot = (poi: PoiDetail | undefined) => placed.find(p => p.id === poi?.id)
  const voting = pois.some(poi => poi.progress)
  const passed = (poi: PoiDetail) => poi.progress === 'VISITED' || poi.progress === 'SKIPPED'
  const path = robot?.plannedPath ?? null
  const legTo = spot(nextPoi)
  const legFrom = voting && legTo && !path ? spot(currentPoi)?.mapPose ?? (currentPoi ? null : robot?.pose ?? null) : null
  const routeLine = !voting && placed.length > 1
  const robotAt = robot ? at(robot.pose) : null
  const fitted = fitView(raster, [...placed.map(poi => at(poi.mapPose)), ...(robotAt ? [robotAt] : [])])

  // Markers are sized with the view's unit, so they keep their size on screen at every zoom while the map grows.
  const draw = (view: FittedView) => {
    const u = view.unit * 1.7
    const line = (points: RosPoint[]) => points.map(at).map(point => `${point.u},${point.v}`).join(' ')
    return <>
      {routeLine && <polyline data-testid="route-line" points={line(placed.map(poi => poi.mapPose))} fill="none"
        stroke={CURRENT} strokeWidth={3 * u} strokeDasharray={`${8 * u} ${7 * u}`} strokeLinecap="round" strokeLinejoin="round" opacity={0.8} />}
      {legFrom && legTo && <polyline data-testid="next-leg" points={line([legFrom, legTo.mapPose])} fill="none"
        stroke={CURRENT} strokeWidth={3.5 * u} strokeDasharray={`${8 * u} ${7 * u}`} strokeLinecap="round" />}
      {path && <polyline data-testid="planned-path" points={line(path)} fill="none" stroke={CURRENT} strokeWidth={4 * u}
        strokeLinecap="round" strokeLinejoin="round" opacity={robot?.stale ? 0.45 : 0.9} />}
      {placed.map(poi => {
        const point = at(poi.mapPose)
        const isCurrent = currentPoi?.id === poi.id
        const isNext = nextPoi?.id === poi.id
        const fill = isCurrent ? CURRENT : isNext ? NEXT : STOP
        return <g key={poi.id} data-progress={poi.progress ?? undefined} data-stop={poi.id} opacity={passed(poi) && !isCurrent ? 0.5 : 1}
          {...(onSelectPoi ? {
            role: 'button', tabIndex: 0, className: 'st-map__poi', 'aria-label': `${poi.title}, xem thông tin điểm`,
            onClick: () => onSelectPoi(poi),
            onKeyDown: (event: KeyboardEvent) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              onSelectPoi(poi)
            },
          } : {})}>
          <circle cx={point.u} cy={point.v} r={(isCurrent ? 12 : 10) * u} fill={fill} stroke="#fff" strokeWidth={2 * u} />
          <text x={point.u} y={point.v + 4 * u} fill="#fff" fontSize={11 * u} fontWeight={600} textAnchor="middle">{poi.order}</text>
        </g>
      })}
      {robot && robotAt && <RobotMark at={robotAt} heading={raster.origin[2] - robot.pose.yaw}
        length={Math.max(ROBOT_LENGTH / raster.resolution, ROBOT_MIN_LENGTH * u)} unit={u} fresh={!robot.stale} />}
    </>
  }

  return <div className="st-map st-scan">
    <div className="st-map__head">
      <span className="st-mono"><MapIcon size={15} aria-hidden="true" />{title}</span>
      {live && !robot && <span className="st-map__stale"><AlertTriangle size={12} aria-hidden="true" /><span>Chưa có vị trí robot</span></span>}
      {robot?.stale && <span className="st-map__stale"><AlertTriangle size={12} aria-hidden="true" /><span>Vị trí robot tạm gián đoạn</span></span>}
    </div>
    <ZoomableMap map={raster} fitted={fitted} reveal={robotAt ?? undefined} className="h-80 sm:h-[26rem]"
      role={onSelectPoi ? 'group' : 'img'} label="Bản đồ robot đã quét, với các điểm dừng và vị trí robot. Cuộn hoặc chụm hai ngón để phóng to, kéo để di chuyển.">
      {draw}
    </ZoomableMap>
    <div className="st-map__foot">
      <div className="st-legend">
        {live && <span><i style={{ background: CURRENT }} />Điểm hiện tại</span>}
        {live && <span><i style={{ background: NEXT }} />Điểm kế tiếp</span>}
        {live && <span><i style={{ background: ROBOT }} />Robot</span>}
        {routeLine && <span><i className="st-legend__route" />Tuyến đường</span>}
        {voting && (legTo || path) && <span><i className="st-legend__route" />Chặng tiếp theo</span>}
        {live && voting && <span>Điểm mờ: đã tham quan</span>}
      </div>
      <span className="st-mono">Bản đồ robot đã quét</span>
    </div>
  </div>
}

/** The robot seen from above at its real footprint, turned to its heading, with a nose; faded when its position is old. */
function RobotMark({ at, heading, length, unit, fresh }: { at: { u: number; v: number }; heading: number; length: number; unit: number; fresh: boolean }) {
  const width = length * ROBOT_WIDTH / ROBOT_LENGTH
  const edge = Math.min(2 * unit, width * 0.12)
  return <g data-testid="robot-mark" transform={`translate(${at.u} ${at.v}) rotate(${heading * 180 / Math.PI})`} opacity={fresh ? 1 : 0.45}>
    <rect x={-length / 2} y={-width / 2} width={length} height={width} rx={width * 0.28} fill={ROBOT} stroke="#fff" strokeWidth={edge} />
    <path d={`M ${length / 2 + width * 0.05} ${-width * 0.22} L ${length / 2 + width * 0.4} 0 L ${length / 2 + width * 0.05} ${width * 0.22} Z`}
      fill={ROBOT} stroke="#fff" strokeWidth={edge * 0.75} strokeLinejoin="round" />
  </g>
}
