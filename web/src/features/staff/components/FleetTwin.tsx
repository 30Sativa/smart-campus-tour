import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ChevronDown, Crosshair, Footprints, Layers, LoaderCircle, Map as MapIcon, Maximize2, Minimize2, Navigation, Pause, Play, RotateCcw, Video, X } from 'lucide-react'
import { EmptyState } from '../../../components/ui/EmptyState'
import { Segmented } from '../../../components/ui/ConsolePrimitives'
import { buttonClass } from '../../../components/ui/ui-classes'
import type { TwinFocus, TwinPerfSample } from '../../digital-twin/TwinScene'
import { twinFrameloop, useTwinVisibility } from '../../digital-twin/frameloop'
import { robotModeLabel } from '../../digital-twin/fleet-analysis'
import { twinIconButton } from '../../digital-twin/twin-classes'
import { TWIN_CAMPUSES } from '../../digital-twin/campus-model'
import { FPT_CAMERA_SPOTS } from '../../digital-twin/fpt-campus-decor'
import { BETA_CAMERA_SPOTS } from '../../digital-twin/beta-decor'
import { mapConfigFor } from '../../digital-twin/map-config'
import { patrolPaths, patrolTwinRobots, useSimulatedPatrol } from '../../digital-twin/use-simulated-patrol'
import { fptTwinRobots, useFptPatrol } from '../../digital-twin/use-fpt-patrol'
import { fptRobotLabel } from '../../digital-twin/fpt-patrol'
import { betaTwinRobots, useBetaPatrol } from '../../digital-twin/use-beta-patrol'
import { betaRobotLabel } from '../../digital-twin/beta-patrol'
import { useRobotTrails } from '../../digital-twin/trail'
import { useFleetTelemetry } from '../operations/fleet-telemetry'
import { LiveCamera } from '../operations/live/LiveCamera'
import { useOperationTour, useRunningTours } from '../operations/hooks'
import { useNow } from '../use-now'
import { useStable } from '../use-stable'
import { ageText, defaultRobot, fleetSummary, realRobotViews, realTwinRobots, routeProgress, tourTwinRoute, type RealRobotView } from './fleet-twin'

const TwinScene = lazy(() => import('../../digital-twin/TwinScene'))
const VIEWS = [{ key: 'scene', label: 'Bản đồ' }, { key: 'traffic', label: 'Giao thông' }, { key: 'heatmap', label: 'Mật độ di chuyển' }] as const
type ViewKey = (typeof VIEWS)[number]['key']
type CampusKey = (typeof TWIN_CAMPUSES)[number]['key']
const iconButton = (label: string, on = false) => ({ 'aria-label': label, title: label, className: twinIconButton(on) })

/**
 * One 3D view of the floor for Staff: the physical robots first (status colour,
 * label always on, camera on the freshest report or `?robot=`), the running
 * Tour's stops and target for the robot in view, and the local patrol as an
 * optional, dimmed layer (S1–S6) that is off by default and forced off while a
 * Tour runs. Simulated robots are never counted or coloured by a real state.
 * The map picker switches the 3D model (NVH tầng 6, ĐH FPT HCM tầng 1); a robot
 * or Tour is drawn only on the model its map is calibrated for. Each model has its
 * own simulation: six robots on the NVH navigation graph, three going round the
 * FPT corridor loop.
 */
export function FleetTwin({ requestedRobot, perf = false }: { requestedRobot: string | null; perf?: boolean }) {
  const snapshot = useFleetTelemetry()
  const now = useNow()
  const { tours } = useRunningTours()
  const [campus, setCampus] = useState<CampusKey>(() => {
    if (!requestedRobot) return 'nvh-v3'
    const asked = snapshot?.robots.find(item => item.id.toLowerCase() === requestedRobot.toLowerCase())
    const key = asked ? mapConfigFor(asked.mapKey)?.scene.modelKey : undefined
    return key && key !== 'legacy' ? key : 'nvh-v3'
  })
  const [matchedRequested, setMatchedRequested] = useState(false)
  if (requestedRobot && !matchedRequested && snapshot?.robots.length) {
    setMatchedRequested(true)
    const asked = snapshot.robots.find(item => item.id.toLowerCase() === requestedRobot.toLowerCase())
    const key = asked ? mapConfigFor(asked.mapKey)?.scene.modelKey : undefined
    if (key && key !== 'legacy' && key !== campus) setCampus(key)
  }
  const campusLabel = TWIN_CAMPUSES.find(item => item.key === campus)!.label
  const views = realRobotViews(snapshot?.robots ?? [], snapshot?.receivedAt ?? null, now, tours, campus)
  const everReported = views.some(view => view.robot.pose)

  const [chosen, setChosen] = useState<string | null>(null)
  const selected = (chosen ? views.find(view => view.robot.id === chosen) : null) ?? defaultRobot(views, requestedRobot)
  const detail = useOperationTour(selected?.tour?.id ?? '').data
  const routeDetail = detail && selected?.tour && detail.tour.id === selected.tour.id ? detail : null
  const route = useMemo(() => (routeDetail ? tourTwinRoute(routeDetail, campus) : null), [routeDetail, campus])
  const currentStop = route?.targetIndex != null ? route.stops[route.targetIndex] : null

  const locked = tours.length > 0
  const [simWanted, setSimWanted] = useState(false)
  const simOn = simWanted && !locked
  // Each model runs its own simulation; traffic and density views come from the NVH patrol only.
  const nvhSim = simOn && campus === 'nvh-v3'
  const fptSim = simOn && campus === 'fpt-hcm-f1'
  const betaSim = simOn && campus === 'fpt-beta'
  const patrol = useSimulatedPatrol(nvhSim)
  const fptPatrol = useFptPatrol(fptSim)
  const betaPatrol = useBetaPatrol(betaSim)
  const [viewWanted, setView] = useState<ViewKey>('scene')
  const view: ViewKey = nvhSim ? viewWanted : 'scene'
  const [overhead, setOverhead] = useState(false)
  const [labels, setLabels] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [following, setFollowing] = useState(true)
  const [showTrails, setShowTrails] = useState(true)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [emptyDismissed, setEmptyDismissed] = useState(false)
  const [activeSpot, setActiveSpot] = useState<string>('overview')
  useEffect(() => {
    if (!expanded) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpanded(false) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [expanded])

  // The camera opens on the robot in view once it is placed, and again when another is chosen.
  const [focus, setFocus] = useState<TwinFocus | null>(null)
  const [flownTo, setFlownTo] = useState<string | null>(null)
  if (selected?.scenePoint && flownTo !== selected.robot.id) {
    setFlownTo(selected.robot.id)
    setFocus({ id: (focus?.id ?? 0) + 1, position: selected.scenePoint })
  }
  const flyTo = (target: RealRobotView) => {
    setChosen(target.robot.id)
    if (target.scenePoint) { setFlownTo(target.robot.id); setFocus({ id: (focus?.id ?? 0) + 1, position: target.scenePoint }) }
  }

  // A new array only when something drawn changes: the hub re-broadcasts the same pose every second.
  const realList = realTwinRobots(views, selected?.robot.id ?? null, now)
  const real = useStable(realList, JSON.stringify(realList))
  const simulated = useMemo(() => (nvhSim ? patrolTwinRobots(patrol.state, { playing: patrol.playing, prefix: 'S', synthetic: true, livePose: patrol.livePose })
    : fptSim ? fptTwinRobots(fptPatrol.state, { playing: fptPatrol.playing, livePose: fptPatrol.livePose })
      : betaSim ? betaTwinRobots(betaPatrol.state, { playing: betaPatrol.playing, livePose: betaPatrol.livePose }) : []),
    [nvhSim, fptSim, betaSim, patrol.state, patrol.playing, patrol.livePose, fptPatrol.state, fptPatrol.playing, fptPatrol.livePose, betaPatrol.state, betaPatrol.playing, betaPatrol.livePose])
  // The simulation list and its controls, for whichever model is on screen.
  const sim = nvhSim
    ? { rows: patrol.state.robots.map((item, index) => ({ id: item.id, color: item.color, name: `S${index + 1}`,
        label: item.mode === 'observing' ? `Điểm ${item.observing! + 1} · quan sát ${Math.ceil(item.remaining)}s` : `${robotModeLabel(item).replace(/\bR(\d)\b/g, 'S$1')} → điểm ${item.target + 1}` })),
      playing: patrol.playing, setPlaying: patrol.setPlaying, reset: patrol.reset, seconds: patrol.state.seconds }
    : betaSim
      ? { rows: betaPatrol.state.robots.map(item => ({ id: item.id, color: item.color, name: `S${item.number}`, label: betaRobotLabel(item) })),
        playing: betaPatrol.playing, setPlaying: betaPatrol.setPlaying, reset: betaPatrol.reset, seconds: betaPatrol.state.seconds }
      : { rows: fptPatrol.state.robots.map(item => ({ id: item.id, color: item.color, name: `S${item.number}`, label: fptRobotLabel(item) })),
        playing: fptPatrol.playing, setPlaying: fptPatrol.setPlaying, reset: fptPatrol.reset, seconds: fptPatrol.state.seconds }
  const robots = useMemo(() => [...real, ...simulated], [real, simulated])
  const paths = useMemo(() => (nvhSim ? patrolPaths(patrol.state) : []), [nvhSim, patrol.state])
  // Collected while the page is open, whether drawn or not, so switching the trail on shows the last minutes at once.
  const trails = useRobotTrails(views.map(item => ({ id: item.robot.id, color: item.color, point: item.scenePoint })), now)
  // Same object while the point is unchanged, so the memoised scene is not re-rendered every second.
  const followPoint = following && selected?.scenePoint ? selected.scenePoint : null
  const follow = useStable(followPoint && selected ? { id: selected.robot.id, point: followPoint } : null, `${selected?.robot.id}:${followPoint?.join(',')}`)
  const progress = route && selected?.tour ? routeProgress(route) : null

  const stage = useRef<HTMLDivElement>(null)
  const { onScreen, pageVisible } = useTwinVisibility(stage)
  const frameloop = twinFrameloop({ simulation: simOn, tourRunning: locked, onScreen, pageVisible })
  const [perfSample, setPerfSample] = useState<TwinPerfSample | null>(null)
  const placedCount = views.filter(item => item.scenePoint).length

  return (
    <section aria-label="Digital Twin" className={`flex flex-col overflow-hidden rounded-xl border border-[#dce9fb] bg-white ${expanded ? 'fixed inset-3 z-50 shadow-2xl' : ''}`}>
      <div className="flex flex-wrap items-center gap-2 border-b border-[#e3eaf3] bg-[#fbfdff] px-3 py-2">
        <p className="min-w-0 text-sm font-bold text-[#0f172a]" data-testid="fleet-summary">{fleetSummary(views)}</p>
        <span className="flex-1" />
        <Segmented label="Bản đồ 3D" value={campus} onChange={next => { setCampus(next); setFlownTo(null); setActiveSpot('overview') }}
          options={TWIN_CAMPUSES.map(item => ({ value: item.key, label: item.label }))} />
        <Segmented label="Kiểu xem" value={view} onChange={setView} options={VIEWS.map(item => {
          const needsSim = item.key !== 'scene'
          return { value: item.key, label: item.label, disabled: needsSim && !nvhSim,
            title: needsSim ? nvhSim ? `${item.label}: dữ liệu mô phỏng` : campus === 'nvh-v3' ? 'Chỉ có khi bật robot mô phỏng' : 'Chỉ có trên bản đồ NVH tầng 6' : undefined }
        })} />
        <label className={`inline-flex h-9 items-center gap-2 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-xs font-bold text-[#334155] ${locked ? 'opacity-60' : 'cursor-pointer'}`}>
          <input type="checkbox" role="switch" className="size-4 accent-[#2563eb]" checked={simOn} disabled={locked} aria-describedby={locked ? 'twin-sim-locked' : undefined} onChange={event => setSimWanted(event.target.checked)} />
          Robot mô phỏng
        </label>
        <button type="button" {...iconButton(following ? 'Thôi bám theo robot' : 'Bám theo robot', following)} aria-pressed={following} disabled={!selected?.scenePoint}
          onClick={() => { if (!following && selected?.scenePoint) setFocus({ id: (focus?.id ?? 0) + 1, position: selected.scenePoint }); setFollowing(value => !value) }}><Crosshair size={16} aria-hidden="true" /></button>
        <button type="button" {...iconButton(showTrails ? 'Ẩn vệt đường đi' : 'Hiện vệt đường đi', showTrails)} aria-pressed={showTrails} onClick={() => setShowTrails(value => !value)}><Footprints size={16} aria-hidden="true" /></button>
        <button type="button" {...iconButton(cameraOpen ? 'Đóng camera robot' : 'Xem camera robot', cameraOpen)} aria-pressed={cameraOpen} disabled={!selected}
          onClick={() => setCameraOpen(value => !value)}><Video size={16} aria-hidden="true" /></button>
        <button type="button" {...iconButton(labels ? 'Ẩn tên điểm dừng' : 'Hiện tên điểm dừng', labels)} aria-pressed={labels} onClick={() => setLabels(value => !value)}><MapIcon size={16} aria-hidden="true" /></button>
        <button type="button" {...iconButton(overhead ? 'Góc nhìn 3D' : 'Nhìn từ trên', overhead)} aria-pressed={overhead} onClick={() => { setOverhead(value => !value); setFlownTo(null) }}><Layers size={16} aria-hidden="true" /></button>
        <button type="button" {...iconButton(expanded ? 'Thu nhỏ' : 'Toàn màn hình', expanded)} aria-pressed={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}</button>
      </div>
      {locked && <p id="twin-sim-locked" role="status" className="border-b border-[#e3eaf3] bg-[#f8fbff] px-4 py-2 text-xs font-semibold text-[#40546f]">Đang có Tour chạy, đã tắt mô phỏng</p>}
      {campus === 'fpt-hcm-f1' && <p role="note" className="border-b border-[#e3eaf3] bg-[#f8fbff] px-4 py-2 text-xs font-semibold text-[#40546f]">
        Mô hình ĐH FPT HCM tầng 1 dựng từ sơ đồ 2D: chỉ robot chạy bản đồ Tầng 1 khu 1 hiện trên đó, vị trí có thể lệch vài chục cm
      </p>}
      {campus === 'fpt-beta' && <p role="note" className="border-b border-[#e3eaf3] bg-[#f8fbff] px-4 py-2 text-xs font-semibold text-[#40546f]">
        Mô hình 3D Quán Cafe Beta dựng tỉ lệ 1:1 theo bản đồ LiDAR betea-v2 (11 bộ bàn ghế cafe & quầy thu ngân – pha chế): hiển thị chính xác vị trí robot thật đang chạy trong quán
      </p>}
      {simOn && <p role="note" className="border-b border-[#f3d38b] bg-[#fff8e6] px-4 py-2 text-xs font-semibold text-[#8a5a06]">
        Đang hiện robot mô phỏng S1–S{simulated.length}: dữ liệu mô phỏng, không phải robot thật{view !== 'scene' ? ` · ${VIEWS.find(item => item.key === view)!.label} tính từ dữ liệu mô phỏng` : ''}
      </p>}

      <div className={`grid min-h-0 lg:grid-cols-[minmax(0,1fr)_300px] ${expanded ? 'flex-1 overflow-y-auto lg:overflow-hidden' : ''}`}>
        {/* As tall as the screen leaves under the header, never a fixed 820px; full screen fills the window. */}
        <div ref={stage} data-testid="twin-stage" data-frameloop={frameloop} className={`relative bg-[#20313f] ${expanded ? 'h-[calc(100dvh-9rem)] lg:h-full' : 'h-[calc(100dvh-15rem)] min-h-[360px]'}`}>
          <div className="absolute inset-0" role="img" aria-label={`Bản đồ 3D ${campusLabel} với ${placedCount} robot thật${simOn ? ` và ${simulated.length} robot mô phỏng` : ''}`}>
            <Suspense fallback={<div className="grid size-full place-items-center text-sm text-[#c7d4e4]"><span className="flex items-center gap-2"><LoaderCircle size={16} className="animate-spin" aria-hidden="true" />Đang tải bản đồ 3D…</span></div>}>
              <TwinScene key={campus} modelKey={campus} robots={robots} route={route} showRoute selectedStopId={null} overhead={overhead} showLabels={labels} focus={focus}
                syntheticPatrol={nvhSim} seconds={patrol.state.seconds} viewMode={view} heat={patrol.state.heat} patrolPaths={paths}
                frameloop={frameloop} onPerf={perf ? setPerfSample : undefined} follow={follow} trails={showTrails ? trails : undefined} />
            </Suspense>
          </div>
          {perf && <dl aria-label="Hiệu năng 3D" className="pointer-events-none absolute top-2 left-2 z-10 grid grid-cols-[auto_auto] gap-x-3 rounded-lg bg-slate-900/85 px-3 py-2 font-mono text-[11px] text-slate-100">
            <dt>FPS</dt><dd>{perfSample?.fps ?? '–'}</dd>
            <dt>Lệnh vẽ</dt><dd>{perfSample?.calls ?? '–'}</dd>
            <dt>Tam giác</dt><dd>{perfSample ? perfSample.triangles.toLocaleString('vi-VN') : '–'}</dd>
            <dt>Texture</dt><dd>{perfSample?.textures ?? '–'}</dd>
            <dt>Vẽ</dt><dd>{frameloop}</dd>
          </dl>}
          {(campus === 'fpt-hcm-f1' || campus === 'fpt-beta') && <nav aria-label={campus === 'fpt-beta' ? 'Góc nhìn 3D Quán Cafe Beta' : 'Góc nhìn tầng 1 ĐH FPT'} className="absolute top-3 left-1/2 z-10 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-full border border-white/25 bg-slate-900/80 px-2 py-1.5 shadow-lg backdrop-blur-md">
            {(campus === 'fpt-beta' ? BETA_CAMERA_SPOTS : FPT_CAMERA_SPOTS).map(spot => (
              <button key={spot.key} type="button" onClick={() => {
                setActiveSpot(spot.key)
                setFollowing(false)
                if (overhead) setOverhead(false)
                setEmptyDismissed(true)
                setFocus(prev => ({ id: (prev?.id ?? 0) + 1, position: spot.target, cameraOffset: spot.cameraOffset }))
              }}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold whitespace-nowrap transition-colors ${activeSpot === spot.key ? 'bg-[#f26f21] text-white shadow-sm' : 'text-slate-100 hover:bg-white/15'}`}>
                {spot.label}
              </button>
            ))}
          </nav>}
          {progress && selected?.tour && <div role="status" aria-label="Tiến độ Tour" className="absolute bottom-3 left-3 z-10 w-[min(20rem,calc(100%-1.5rem))] rounded-xl bg-white/95 px-3 py-2.5 text-xs text-[#334155] shadow-lg">
            <p className="flex items-baseline gap-2"><b className="truncate text-[13px] text-[#0f172a]">{selected.tour.name}</b><span className="ml-auto shrink-0 font-mono text-[#64748b]">{selected.robot.id}</span></p>
            <p className="mt-0.5 truncate font-semibold">{progress.label}</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#e2e8f0]" aria-hidden="true">
              <div className="h-full rounded-full bg-[#2563eb] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-[#64748b]">Đã qua {progress.done}/{progress.total} điểm dừng</p>
          </div>}
          {cameraOpen && selected && <div role="region" aria-label={`Camera ${selected.robot.id}`} className="absolute top-3 right-3 z-20 w-[min(22rem,calc(100%-1.5rem))] overflow-hidden rounded-xl bg-[#0f172a] shadow-2xl">
            <div className="flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-white"><Video size={13} aria-hidden="true" />Camera {selected.robot.id}
              <button type="button" aria-label="Đóng camera robot" title="Đóng camera robot" className="ml-auto grid size-6 place-items-center rounded-md text-[#cbd5e1] hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4f8df7]" onClick={() => setCameraOpen(false)}><X size={14} aria-hidden="true" /></button>
            </div>
            <LiveCamera robotCode={selected.robot.id} />
          </div>}
          {!everReported && !simOn && !emptyDismissed && <div className="absolute inset-0 grid place-items-center bg-[#20313f]/80 p-4" onClick={event => { if (event.target === event.currentTarget) setEmptyDismissed(true) }}>
            <div className="relative max-w-md rounded-xl bg-white shadow-xl">
              <button type="button" aria-label="Đóng thông báo" title="Đóng thông báo" onClick={() => setEmptyDismissed(true)}
                className="absolute top-2.5 right-2.5 grid size-8 place-items-center rounded-lg text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]">
                <X size={16} aria-hidden="true" />
              </button>
              <EmptyState variant="empty" title="Chưa có robot thật nào gửi vị trí" description="Robot hiện ở đây khi miniPC gửi vị trí lên hệ thống. Có thể bật mô phỏng để xem demo hoặc đóng thông báo này để xem bản đồ 3D."
                action={<>
                  <button type="button" className={buttonClass(locked ? 'primary' : 'secondary', 'sm')} onClick={() => setEmptyDismissed(true)}>Xem bản đồ 3D</button>
                  {!locked && <button type="button" className={buttonClass('primary', 'sm')} onClick={() => setSimWanted(true)}>Bật mô phỏng để xem demo</button>}
                  <Link to="/staff/robot" className={buttonClass('secondary', 'sm')}>Robot & thiết bị</Link>
                </>} />
            </div>
          </div>}
        </div>

        <aside aria-label="Danh sách robot" className="border-t border-[#dce9fb] bg-[#f8fbff] p-4 text-sm lg:overflow-y-auto lg:border-t-0 lg:border-l">
          <h2 className="text-[13px] font-semibold text-[#475569]">Robot thật ({views.length})</h2>
          {views.length === 0 ? <p className="mt-2 text-[#71819a]">Chưa có robot thật nào báo về.</p>
            : <ul className="mt-2 space-y-3">{views.map(item => (
              <li key={item.robot.id} aria-label={`Robot ${item.robot.id}`} className={`rounded-lg border bg-white p-3 ${selected?.robot.id === item.robot.id ? 'border-[#93c5fd]' : 'border-[#e3eaf3]'}`}>
                <div className="flex items-center gap-2">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: item.color }} />
                  <b className="font-mono text-[#0f172a]">{item.robot.id}</b>
                  <span className={`ml-auto text-xs font-semibold ${item.stale ? 'text-[#8a5a06]' : 'text-[#40546f]'}`}>{!item.robot.pose ? 'Chưa gửi vị trí' : item.stale ? 'Dữ liệu cũ' : item.status.label}</span>
                </div>
                <dl className="mt-2 space-y-1 text-xs text-[#40546f]">
                  <div className="flex gap-2"><dt className="text-[#71819a]">Bản đồ</dt><dd className="font-mono">{item.robot.mapKey}</dd></div>
                  {item.ageSeconds !== null && <div className="flex gap-2"><dt className="text-[#71819a]">Vị trí</dt><dd>{ageText(item.ageSeconds, now)}</dd></div>}
                  {item.robot.pose && !item.scenePoint && <dd className="text-[#8a5a06]">Bản đồ này chưa hiệu chỉnh với mô hình {campusLabel}.</dd>}
                  {item.tour && <div className="flex flex-wrap gap-x-2"><dt className="text-[#71819a]">Tour</dt><dd><Link to={`/staff/live/${item.tour.id}`} className="font-semibold text-[#2563eb] hover:underline">{item.tour.name}</Link></dd></div>}
                  {item.tour && selected?.robot.id === item.robot.id && currentStop && <div className="flex gap-2"><dt className="text-[#71819a]">Đang tới</dt><dd>{route!.targetIndex! + 1}. {currentStop.name}</dd></div>}
                </dl>
                <button type="button" className={`${buttonClass('secondary', 'sm')} mt-2`} disabled={!item.scenePoint} title={item.scenePoint ? `Bay tới ${item.robot.id}` : 'Robot chưa có trên bản đồ 3D'} onClick={() => flyTo(item)}>
                  <Navigation size={14} aria-hidden="true" />Bay tới
                </button>
                <details className="mt-2 text-xs text-[#40546f]">
                  <summary className="cursor-pointer font-semibold text-[#71819a]">Chi tiết kỹ thuật</summary>
                  <dl className="mt-1.5 space-y-1">
                    {item.robot.pose ? <>
                      <div className="flex gap-2"><dt>Vị trí ROS</dt><dd className="font-mono">X {item.robot.pose.x.toFixed(2)} · Y {item.robot.pose.y.toFixed(2)} m</dd></div>
                      <div className="flex gap-2"><dt>Hướng</dt><dd>{(item.robot.pose.yaw * 180 / Math.PI).toFixed(1)}°</dd></div>
                    </> : <dd>Chưa có vị trí ROS.</dd>}
                    <div className="flex gap-2"><dt>Khung toạ độ</dt><dd className="font-mono">{item.robot.frameId}</dd></div>
                    <div className="flex gap-2"><dt>Mô hình 3D</dt><dd>{campus === 'nvh-v3' ? 'NVH tầng 6 · V3' : campusLabel}</dd></div>
                  </dl>
                </details>
              </li>
            ))}</ul>}

          {simOn && <details className="mt-4 rounded-lg border border-dashed border-[#f3d38b] bg-white p-3 text-xs text-[#40546f]">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-bold text-[#8a5a06] [&::-webkit-details-marker]:hidden">Mô phỏng ({sim.rows.length})<ChevronDown size={13} aria-hidden="true" className="ml-auto" /></summary>
            <ul className="mt-2 space-y-1" aria-label="Robot mô phỏng">
              {sim.rows.map(item => <li key={item.id} className="flex items-center gap-1.5 opacity-80">
                <span aria-hidden="true" className="size-2 rounded-full" style={{ background: item.color }} /><b>{item.name}</b>
                <span className="truncate">{item.label}</span>
              </li>)}
            </ul>
            <div className="mt-2 flex items-center gap-1">
              <button type="button" {...iconButton(sim.playing ? 'Tạm dừng mô phỏng' : 'Tiếp tục mô phỏng')} onClick={() => sim.setPlaying(value => !value)}>{sim.playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}</button>
              <button type="button" {...iconButton('Đặt lại mô phỏng')} onClick={sim.reset}><RotateCcw size={14} aria-hidden="true" /></button>
              <span className="ml-1 tabular-nums text-[#71819a]">{Math.floor(sim.seconds)}s mô phỏng</span>
            </div>
          </details>}
        </aside>
      </div>
    </section>
  )
}
