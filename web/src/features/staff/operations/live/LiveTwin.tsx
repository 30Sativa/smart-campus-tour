import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Crosshair, Eye, EyeOff, Footprints, Layers, LoaderCircle, Maximize2 } from 'lucide-react'
import { Segmented } from '../../../../components/ui/ConsolePrimitives'
import type { TourDetails } from '../../../administration/tours/types'
import { twinFrameloop, useTwinVisibility } from '../../../digital-twin/frameloop'
import { twinIconButton } from '../../../digital-twin/twin-classes'
import { useRobotTrails } from '../../../digital-twin/trail'
import { realRobotViews, realTwinRobots, tourTwinRoute } from '../../components/fleet-twin'
import { useNow } from '../../../../components/ui/use-now'
import { useStable } from '../../../../components/ui/use-stable'
import { useFleetTelemetry } from '../fleet-telemetry'
import { situationOf } from '../hooks'
import { LiveMiniMap } from './LiveMiniMap'
import type { TwinRoute } from '../../../digital-twin/twin-scene-types'

const TwinScene = lazy(() => import('../../../digital-twin/TwinScene'))

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
const iconButton = (label: string, on = false) => ({ 'aria-label': label, title: label, 'aria-pressed': on, className: twinIconButton(on) })

/**
 * The Tour's map on the live console: the Digital Twin's 3D floor kept on the Tour's robot (the camera follows it,
 * with the path it reported over the last minutes) and the route's stops, or the flat map of the uploaded map version
 * on a click. A route on a map not calibrated for the 3D model only has the flat map. Read-only, like the Twin page.
 */
export function LiveTwin({ detail }: { detail: TourDetails }) {
  const route = useMemo(() => tourTwinRoute(detail), [detail])
  const [mode, setMode] = useState<'3d' | '2d'>('3d')
  const robotCode = detail.reservation?.robotCode
  const twinPath = robotCode ? `/staff/digital-twin?robot=${encodeURIComponent(robotCode)}` : '/staff/digital-twin'
  // The Digital Twin link sits above the map in every mode, never on the map, which is dragged and zoomed.
  return <div>
    <div className="mb-2 flex items-center gap-1.5">
      {route && <Segmented label="Kiểu bản đồ" value={mode} onChange={setMode} options={[{ value: '3d', label: '3D' }, { value: '2d', label: '2D' }]} />}
      <span className="flex-1" />
      <Link to={twinPath} aria-label="Mở Digital Twin" title="Mở Digital Twin" className={twinIconButton(false)}><Maximize2 size={15} aria-hidden="true" /></Link>
    </div>

    {route && mode === '3d' ? <LiveTwinStage detail={detail} route={route} robotCode={robotCode} /> : <LiveMiniMap detail={detail} />}
  </div>
}

function LiveTwinStage({ detail, route, robotCode }: { detail: TourDetails; route: TwinRoute; robotCode: string | null | undefined }) {
  const snapshot = useFleetTelemetry()
  const now = useNow()
  const running = useMemo(() => (detail.tour.state === 'RUNNING' ? [{ tour: detail.tour, execution: situationOf(detail) }] : []), [detail])
  const views = realRobotViews(snapshot?.robots ?? [], snapshot?.receivedAt ?? null, now, running)
  const mine = views.find(view => same(view.robot.id, robotCode)) ?? null

  const [following, setFollowing] = useState(true)
  const [showTrail, setShowTrail] = useState(true)
  const [overhead, setOverhead] = useState(false)
  // Stop names stay off on this small map: a tap on a stop shows its name, the eye button shows them all.
  const [showNames, setShowNames] = useState(false)

  const robotList = realTwinRobots(views, mine?.robot.id ?? null, now)
  const robots = useStable(robotList, JSON.stringify(robotList))

  const trails = useRobotTrails(mine ? [{ id: mine.robot.id, color: mine.color, point: mine.scenePoint }] : [], now)
  const point = mine?.scenePoint ?? null
  const follow = useStable(following && point && mine ? { id: mine.robot.id, point } : null, following && point && mine ? `${mine.robot.id}:${point.join(',')}` : '')
  const [focus, setFocus] = useState<{ id: number; position: [number, number, number] } | null>(null)
  const [flown, setFlown] = useState(false)
  if (point && !flown) { setFlown(true); setFocus({ id: 1, position: point }) }

  const stage = useRef<HTMLDivElement>(null)
  const { onScreen, pageVisible } = useTwinVisibility(stage)
  const frameloop = twinFrameloop({ simulation: false, tourRunning: true, onScreen, pageVisible })

  const caption = !mine?.robot.pose ? 'Robot chưa báo vị trí.' : !mine.scenePoint ? 'Robot báo vị trí trên bản đồ chưa hiệu chỉnh với mô hình 3D.' : mine.stale ? 'Vị trí robot đã cũ.' : null
  return <div>
    <div ref={stage} data-testid="live-twin-stage" data-frameloop={frameloop} className="relative h-72 overflow-hidden rounded-xl bg-[#20313f]">
      <div className="absolute inset-0" role="img" aria-label={`Bản đồ 3D của Tour${mine?.scenePoint ? ` với robot ${mine.robot.id}` : ''}`}>
        <Suspense fallback={<div className="grid size-full place-items-center text-sm text-[#c7d4e4]"><span className="flex items-center gap-2"><LoaderCircle size={16} className="animate-spin" aria-hidden="true" />Đang tải bản đồ 3D…</span></div>}>
          <TwinScene modelKey="nvh-v3" robots={robots} route={route} showRoute selectedStopId={null} overhead={overhead} showLabels={showNames} focus={focus}
            frameloop={frameloop} follow={follow} trails={showTrail ? trails : undefined} />
        </Suspense>
      </div>
      <div className="absolute top-2 right-2 z-10 flex gap-1">
        <button type="button" {...iconButton(following ? 'Thôi bám theo robot' : 'Bám theo robot', following)} disabled={!point}
          onClick={() => { if (!following && point) setFocus(value => ({ id: (value?.id ?? 0) + 1, position: point })); setFollowing(value => !value) }}><Crosshair size={15} aria-hidden="true" /></button>
        <button type="button" {...iconButton(showTrail ? 'Ẩn vệt đường đi' : 'Hiện vệt đường đi', showTrail)} onClick={() => setShowTrail(value => !value)}><Footprints size={15} aria-hidden="true" /></button>
        <button type="button" {...iconButton(showNames ? 'Ẩn tên điểm dừng' : 'Hiện tên điểm dừng', showNames)} onClick={() => setShowNames(value => !value)}>{showNames ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}</button>
        <button type="button" {...iconButton(overhead ? 'Góc nhìn 3D' : 'Nhìn từ trên', overhead)} onClick={() => { setOverhead(value => !value); setFlown(false) }}><Layers size={15} aria-hidden="true" /></button>
      </div>
    </div>
    {caption && <p className="mt-2 text-xs text-muted">{caption}</p>}
  </div>
}
