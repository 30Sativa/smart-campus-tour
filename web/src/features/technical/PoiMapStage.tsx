// Lucian UX/UI Prompt #262 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#262
import { useState, type KeyboardEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { formatTime } from '../../components/ui/date-time'
import { buttonClass } from '../../components/ui/ui-classes'
import { fitView } from '../administration/pois/map/fit-view'
import { rosToImage, type ImagePoint } from '../administration/pois/map/occupancy-grid'
import { isTouchScreen, mapZoomHint } from '../administration/pois/map/touch-screen'
import { useMapRaster } from '../administration/pois/map/use-map-raster'
import { ZoomableMap } from '../administration/pois/map/ZoomableMap'
import { RobotGlyph } from './RobotGlyph'
import './poi-map-first.css'

export type PoiPinStatus = 'pending' | 'passed' | 'retry'
export type PoiMapPoint = { id: string; n: number; name: string; x: number; y: number; yaw: number; status: PoiPinStatus }
/** Where the robot on this map last reported itself, in map metres; `fresh` is false once Fleet Sync went quiet. */
export type PoiMapRobot = { robotCode: string; x: number; y: number; yaw: number; capturedAt: string; fresh: boolean }

/** The colour of each check state: blue still waits, green passed, red failed and waits for Staff. */
const PIN_COLOR: Record<PoiPinStatus, string> = { pending: '#2d719e', passed: '#2f8f6b', retry: '#c9534a' }

/**
 * Every POI on one map version, numbered like the list and coloured by its check state, with an arrow for the way
 * the camera head looks. A row hovered in the list grows its pin; a picked POI bops and opens its name above the
 * pin; a pin pressed on the map picks its POI in the list. `arrival` marks where the robot stopped on its last run, and
 * `robot` draws the robot itself where it last reported, faded once that report is old.
 */
export function PoiMapStage({ mapVersionId, points, selectedId, highlightId, statusLabel, arrival, robot, onSelect }: {
  mapVersionId: string
  points: PoiMapPoint[]
  selectedId?: string
  highlightId?: string | null
  statusLabel: Record<PoiPinStatus, string>
  arrival?: { x: number; y: number } | null
  robot?: PoiMapRobot | null
  onSelect: (id: string) => void
}) {
  const { map, error, retry } = useMapRaster(mapVersionId)
  const [touch] = useState(isTouchScreen)
  if (error) return (
    <div role="alert" className="m-[18px] space-y-2 rounded-xl bg-[#fff1ef] px-3.5 py-3 text-[13px] text-[#b23e31]">
      <p>Không tải được bản đồ. {error}</p>
      <button type="button" className={buttonClass('secondary', 'sm')} onClick={retry}>Tải lại bản đồ</button>
    </div>
  )
  if (!map) return <p aria-busy="true" className="m-[18px] flex h-[340px] items-center justify-center gap-2 rounded-xl bg-[#f4f7fa] text-[13px] font-semibold text-[#5b6b7f]"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải bản đồ…</p>

  const placed = points.map(point => ({ point, at: rosToImage(map, point) }))
  // Unit vector of the camera heading on the raster, so a rotated map origin still points the arrow the right way.
  const heading = (point: PoiMapPoint, at: ImagePoint) => {
    const tip = rosToImage(map, { x: point.x + Math.cos(point.yaw), y: point.y + Math.sin(point.yaw) })
    const length = Math.hypot(tip.u - at.u, tip.v - at.v) || 1
    return { du: (tip.u - at.u) / length, dv: (tip.v - at.v) / length }
  }
  const selected = placed.find(({ point }) => point.id === selectedId)
  // The frame fits every POI on this version, so changing the status filter or the pick never re-zooms the map.
  const fitted = fitView(map, placed.map(({ at }) => at))
  const stop = arrival ? rosToImage(map, arrival) : null
  const robotAt = robot ? rosToImage(map, robot) : null
  // The robot's facing on the raster, measured like a pin's arrow so a rotated map origin still turns it the right way.
  const robotTurn = robot && robotAt ? (() => {
    const tip = rosToImage(map, { x: robot.x + Math.cos(robot.yaw), y: robot.y + Math.sin(robot.yaw) })
    return (Math.atan2(tip.v - robotAt.v, tip.u - robotAt.u) * 180) / Math.PI
  })() : 0
  const press = (id: string) => (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    onSelect(id)
  }

  return (
    <div className="px-[18px] pb-3.5">
      <div className="overflow-hidden rounded-xl border border-[#f1f5f9] bg-[#f8fafc]">
        <ZoomableMap key={map.imageUrl} map={map} fitted={fitted} className="h-[340px] sm:h-[380px]" role="group" label={`Bản đồ với ${points.length} POI`} reveal={selected?.at}
          overlay={place => {
            if (!selected) return null
            const spot = place(selected.at)
            if (!spot.visible) return null
            return (
              <div key={selected.point.id} aria-hidden="true" className={`poi-bubble pointer-events-none absolute z-10 max-w-[200px] rounded-xl bg-white px-2.5 py-2 shadow-[0_12px_26px_-10px_rgba(15,23,42,0.35)] ${spot.y < 80 ? 'is-below' : ''}`} style={{ left: spot.x, top: spot.y }}>
                <b className="block truncate text-[12.5px] font-bold text-[#0f172a]">{selected.point.n}. {selected.point.name}</b>
                <small className="mt-0.5 flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: PIN_COLOR[selected.point.status] }}>
                  <span className="size-1.5 rounded-full bg-current" />{statusLabel[selected.point.status]}
                </small>
              </div>
            )
          }}>
          {({ unit }) => (
            <g style={{ ['--u' as string]: unit }}>
              {stop && <rect x={stop.u - 5 * unit} y={stop.v - 5 * unit} width={10 * unit} height={10 * unit} rx={2 * unit} fill="#0f172a" stroke="#fff" strokeWidth={2 * unit} aria-hidden="true" />}
              {/* The picked pin is drawn last so a point at the same spot never covers it. */}
              {[...placed].sort((a, b) => Number(a.point.id === selectedId) - Number(b.point.id === selectedId)).map(({ point, at }) => {
                const active = point.id === selectedId
                const color = PIN_COLOR[point.status]
                const r = 11 * unit
                const { du, dv } = heading(point, at)
                const reach = r + 13 * unit
                const tip = { u: at.u + du * reach, v: at.v + dv * reach }
                const wing = 5 * unit
                return (
                  <g key={point.id} role="button" tabIndex={0} aria-pressed={active} aria-label={`${point.n}. ${point.name}, ${statusLabel[point.status]}`}
                    className={`poi-pin cursor-pointer focus:outline-none ${active ? 'is-on' : ''} ${highlightId === point.id && !active ? 'is-hl' : ''}`}
                    onClick={() => onSelect(point.id)} onKeyDown={press(point.id)}>
                    <line x1={at.u + du * r} y1={at.v + dv * r} x2={tip.u - du * wing} y2={tip.v - dv * wing} stroke={color} strokeWidth={2.5 * unit} strokeLinecap="round" opacity={0.85} />
                    <polygon fill={color} opacity={0.85} points={`${tip.u},${tip.v} ${tip.u - du * wing * 1.6 - dv * wing},${tip.v - dv * wing * 1.6 + du * wing} ${tip.u - du * wing * 1.6 + dv * wing},${tip.v - dv * wing * 1.6 - du * wing}`} />
                    <g key={active ? 'on' : 'off'} className={active ? 'poi-pin-bop' : undefined}>
                      <g className="poi-pin-body">
                        <circle className="poi-pin-ring" cx={at.u} cy={at.v} r={r + 4.5 * unit} fill="none" stroke={color} strokeOpacity={active ? 0.3 : 0} strokeWidth={4 * unit} />
                        <circle cx={at.u} cy={at.v} r={r} fill={active ? color : '#fff'} stroke={active ? '#fff' : color} strokeWidth={2.25 * unit} />
                        <text x={at.u} y={at.v + 4.5 * unit} textAnchor="middle" fontSize={12.5 * unit} fontWeight={700} fill={active ? '#fff' : color} aria-hidden="true">{point.n}</text>
                      </g>
                    </g>
                  </g>
                )
              })}
              {robot && robotAt && (
                <g data-testid="poi-robot-pose" role="img" aria-label={`Robot ${robot.robotCode}, ${robot.fresh ? 'vị trí hiện tại' : `vị trí cuối lúc ${formatTime(robot.capturedAt)}`}`}
                  className="pointer-events-none" opacity={robot.fresh ? 1 : 0.5} transform={`translate(${robotAt.u} ${robotAt.v}) scale(${1.25 * unit})`}>
                  <RobotGlyph rotate={robotTurn} />
                </g>
              )}
            </g>
          )}
        </ZoomableMap>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#5b6b7f]">
        {(['pending', 'passed', 'retry'] as const).map(status => <span key={status} className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full border-2 bg-white" style={{ borderColor: PIN_COLOR[status] }} />{statusLabel[status]}</span>)}
        {stop && <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-[3px] bg-[#0f172a]" />Robot dừng ở lần chạy gần nhất</span>}
        {robot && (
          <span className="inline-flex items-center gap-1.5">
            <svg aria-hidden="true" viewBox="-18 -18 36 36" className="size-4 overflow-visible" opacity={robot.fresh ? 1 : 0.5}><RobotGlyph rotate={0} /></svg>
            Robot <span className="font-mono">{robot.robotCode}</span>{robot.fresh ? ', vị trí hiện tại' : `, vị trí cuối lúc ${formatTime(robot.capturedAt)}`}
          </span>
        )}
        <span className="ml-auto">{mapZoomHint(touch)}</span>
      </div>
    </div>
  )
}
