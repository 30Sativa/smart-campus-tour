import type { CSSProperties, KeyboardEvent } from 'react'
import { AlertTriangle, Map as MapIcon } from 'lucide-react'
import { fitView, type FittedView } from '../../administration/pois/map/fit-view'
import { rosToImage, type RosPoint } from '../../administration/pois/map/occupancy-grid'
import { RobotMapIcon, RobotMark } from '../../administration/pois/map/RobotMark'
import { robotMarkLength } from '../../administration/pois/map/robot-footprint'
import { ZoomableMap } from '../../administration/pois/map/ZoomableMap'
import type { ViewerRobotPosition } from '../invitation/student-tour-view'
import type { PoiDetail } from '../student-types'
import type { ScanMapRaster } from './scan-map'

/** Fixed colours: they sit on the scanned map's white, grey and black, whatever the page theme is. */
const STOP = '#173b5f'
const CURRENT = '#2563eb'
const NEXT = '#d97706'
const ROBOT_MIN_LENGTH = 18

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
 * ADR-0099: numbered stops and the robot's position on its own scanned map, with the reported Nav2 path.
 */
export function ScanMap2D({ raster, pois, currentPoi, nextPoi, robot = null, live = false, title, onSelectPoi }: Props) {
  const placed = pois.filter((poi): poi is PlacedPoi => poi.mapPose !== undefined)
  const at = (point: RosPoint) => rosToImage(raster, point)
  const voting = pois.some(poi => poi.progress)
  const passed = (poi: PoiDetail) => poi.progress === 'VISITED' || poi.progress === 'SKIPPED'
  const report = robot?.plannedPath
  const path = live && report && report.length >= 2 ? report.map(at) : null
  const line = path?.map(point => `${point.u},${point.v}`).join(' ')
  const robotAt = robot ? at(robot.pose) : null
  const fitted = fitView(raster, [...placed.map(poi => at(poi.mapPose)), ...(robotAt ? [robotAt] : [])])

  // Markers are sized with the view's unit, so they keep their size on screen at every zoom while the map grows.
  const draw = (view: FittedView) => {
    const u = view.unit * 1.7
    return <>
      {line && <g aria-hidden="true" pointerEvents="none" fill="none" strokeLinecap="round" strokeLinejoin="round"
        opacity={robot?.stale ? 0.45 : 1}>
        <polyline points={line} stroke="#fff" strokeWidth={6 * u} opacity={0.9} />
        <polyline data-testid="planned-path" points={line} stroke={CURRENT} strokeWidth={4 * u} />
        {!robot?.stale && <polyline className="st-scan__flow" points={line} stroke="#bfdbfe" strokeWidth={1.8 * u}
          strokeDasharray={`${5 * u} ${9 * u}`} style={{ '--st-scan-flow-offset': `${14 * u}px` } as CSSProperties} />}
      </g>}
      {placed.map(poi => {
        const point = at(poi.mapPose)
        const isCurrent = currentPoi?.id === poi.id
        const isNext = nextPoi?.id === poi.id
        const fill = isCurrent ? CURRENT : isNext ? NEXT : STOP
        return <g key={poi.id} data-progress={poi.progress ?? undefined} data-stop={poi.id} opacity={live && passed(poi) && !isCurrent ? 0.5 : 1}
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
        length={robotMarkLength(raster.resolution, u, ROBOT_MIN_LENGTH)} unit={u} fresh={!robot.stale} />}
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
        {live && <span><RobotMapIcon aria-hidden="true" className="size-5 shrink-0" />Robot</span>}
        {path && <span><i className="st-legend__route" />Đường Nav2</span>}
        {live && voting && <span>Điểm mờ: đã tham quan</span>}
      </div>
      <span className="st-mono">Bản đồ robot đã quét</span>
    </div>
  </div>
}
