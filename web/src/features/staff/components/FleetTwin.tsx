import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ChevronDown, Crosshair, Footprints, LoaderCircle, Map as MapIcon, Maximize2, Minimize2, Pause, Play, RotateCcw, X } from 'lucide-react'
import { EmptyState } from '../../../components/ui/EmptyState'
import { Segmented } from '../../../components/ui/ConsolePrimitives'
import { buttonClass } from '../../../components/ui/ui-classes'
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
import { useFleetConnection, useFleetTelemetry } from '../operations/fleet-telemetry'
import { useOperationTour, useRunningTours } from '../operations/hooks'
import { useNow } from '../../../components/ui/use-now'
import { useStable } from '../../../components/ui/use-stable'
import { defaultRobot, fleetSummary, realRobotViews, realTwinRobots, routeProgress, tourTwinRoute, type RealRobotView } from './fleet-twin'
import { CONNECTION_TEXT, fleetAlerts, fleetCounts, fleetEvents, fleetLogState, type FleetEvent, type FleetLogState } from './fleet-dashboard'
import { AlertsPanel, CameraPanel, EventLogPanel, FleetOverviewPanel, RobotListPanel, RobotStatusPanel, RunningToursPanel, SelectedRobotPanel, SystemPanel } from './FleetTwinPanels'
import type { TwinFocus, TwinPerfSample } from '../../digital-twin/twin-scene-types'

const TwinScene = lazy(() => import('../../digital-twin/TwinScene'))
const VIEWS = [
  { key: 'scene', label: 'Bản đồ 3D' }, { key: 'overhead', label: 'Nhìn từ trên' },
  { key: 'traffic', label: 'Giao thông' }, { key: 'heatmap', label: 'Mật độ di chuyển' },
] as const
type ViewKey = (typeof VIEWS)[number]['key']
type CampusKey = (typeof TWIN_CAMPUSES)[number]['key']
const SIM_VIEWS: ReadonlySet<ViewKey> = new Set(['traffic', 'heatmap'])
const iconButton = (label: string, on = false) => ({ 'aria-label': label, title: label, className: twinIconButton(on) })
const LOG_LIMIT = 50

/**
 * The Staff Digital Twin: one 3D view of the floor in the middle of a fleet control room. Around it, the physical
 * robots (counts by state, the list, alerts, the connection), the robot in view (details, camera, what changed since
 * the page opened), the running Tours and the status split. The local patrol is an optional, dimmed layer (S1–S6)
 * that is off by default, forced off while a Tour runs and never counted. The map picker switches the 3D model;
 * a robot or Tour is drawn only on the model its map is calibrated for.
 */
export function FleetTwin({ requestedRobot, perf = false }: { requestedRobot: string | null; perf?: boolean }) {
  const snapshot = useFleetTelemetry()
  const connection = useFleetConnection(store => store.state)
  const now = useNow()
  const { tours } = useRunningTours()
  const [campus, setCampus] = useState<CampusKey>(() => {
    if (!requestedRobot) return 'nvh-v3'
    const asked = snapshot?.robots.find(item => item.id.toLowerCase() === requestedRobot.toLowerCase())
    const key = asked ? mapConfigFor(asked.mapKey)?.scene.modelKey : undefined
    return key && key !== 'legacy' && key !== 'uploaded' ? key : 'nvh-v3'
  })
  const [matchedRequested, setMatchedRequested] = useState(false)
  if (requestedRobot && !matchedRequested && snapshot?.robots.length) {
    setMatchedRequested(true)
    const asked = snapshot.robots.find(item => item.id.toLowerCase() === requestedRobot.toLowerCase())
    const key = asked ? mapConfigFor(asked.mapKey)?.scene.modelKey : undefined
    if (key && key !== 'legacy' && key !== 'uploaded' && key !== campus) setCampus(key)
  }
  const campusLabel = TWIN_CAMPUSES.find(item => item.key === campus)!.label
  const views = realRobotViews(snapshot?.robots ?? [], snapshot?.receivedAt ?? null, now, tours, campus)
  const everReported = views.some(view => view.robot.pose)
  const counts = fleetCounts(views)
  const alerts = fleetAlerts(views)

  // What changed since the page opened, kept only here: one reading per change of the robots' states.
  const logState = fleetLogState(views)
  const logKey = JSON.stringify(logState)
  const [log, setLog] = useState<{ key: string | null; state: FleetLogState | null; events: FleetEvent[]; seq: number }>({ key: null, state: null, events: [], seq: 0 })
  if (snapshot && log.key !== logKey) {
    const fresh = fleetEvents(log.state, logState, now).map((event, index) => ({ ...event, id: String(log.seq + index) }))
    setLog({ key: logKey, state: logState, seq: log.seq + fresh.length, events: [...fresh.reverse(), ...log.events].slice(0, LOG_LIMIT) })
  }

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
  const view: ViewKey = SIM_VIEWS.has(viewWanted) && !nvhSim ? 'scene' : viewWanted
  const overhead = view === 'overhead'
  const sceneMode = view === 'traffic' || view === 'heatmap' ? view : 'scene'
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
    if (target.robot.id !== selected?.robot.id) setCameraOpen(false)
    setChosen(target.robot.id)
    if (target.scenePoint) { setFlownTo(target.robot.id); setFocus({ id: (focus?.id ?? 0) + 1, position: target.scenePoint }) }
  }
  const flyToId = (robotId: string) => {
    const target = views.find(item => item.robot.id.toLowerCase() === robotId.toLowerCase())
    if (target) flyTo(target)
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
  const reporting = views.filter(item => item.robot.pose && !item.stale).length

  return (
    <section aria-label="Digital Twin" className={`space-y-3 ${expanded ? 'fixed inset-0 z-50 overflow-y-auto bg-[#f8fafc] p-3' : ''}`}>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#e2e8f0] bg-white px-3 py-2 shadow-xs">
        <p className="min-w-0 text-sm font-bold text-[#0f172a]" data-testid="fleet-summary">{fleetSummary(views)}</p>
        <span className="flex-1" />
        <Segmented label="Bản đồ 3D" value={campus} onChange={next => { setCampus(next); setFlownTo(null); setActiveSpot('overview') }}
          options={TWIN_CAMPUSES.map(item => ({ value: item.key, label: item.label }))} />
        <label className={`inline-flex h-9 items-center gap-2 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-xs font-bold text-[#334155] ${locked ? 'opacity-60' : 'cursor-pointer'}`}>
          <input type="checkbox" role="switch" className="size-4 accent-[#2563eb]" checked={simOn} disabled={locked} aria-describedby={locked ? 'twin-sim-locked' : undefined} onChange={event => setSimWanted(event.target.checked)} />
          Robot mô phỏng
        </label>
        <button type="button" {...iconButton(expanded ? 'Thu nhỏ' : 'Toàn màn hình', expanded)} aria-pressed={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}</button>
      </div>
      {locked && <p id="twin-sim-locked" role="status" className="rounded-xl border border-[#e2e8f0] bg-[#f8fbff] px-4 py-2 text-xs font-semibold text-[#40546f]">Đang có Tour chạy, đã tắt mô phỏng</p>}
      {campus === 'fpt-hcm-f1' && <p role="note" className="rounded-xl border border-[#e2e8f0] bg-[#f8fbff] px-4 py-2 text-xs font-semibold text-[#40546f]">
        Mô hình ĐH FPT HCM tầng 1 dựng từ sơ đồ 2D: chỉ robot chạy bản đồ Tầng 1 khu 1 hiện trên đó, vị trí có thể lệch vài chục cm
      </p>}
      {campus === 'fpt-beta' && <p role="note" className="rounded-xl border border-[#e2e8f0] bg-[#f8fbff] px-4 py-2 text-xs font-semibold text-[#40546f]">
        Mô hình 3D Quán Cafe Beta dựng tỉ lệ 1:1 theo bản đồ LiDAR betea-v2 (11 bộ bàn ghế cafe & quầy thu ngân – pha chế): hiển thị chính xác vị trí robot thật đang chạy trong quán
      </p>}
      {simOn && <p role="note" className="rounded-xl border border-[#f3d38b] bg-[#fff8e6] px-4 py-2 text-xs font-semibold text-[#8a5a06]">
        Đang hiện robot mô phỏng S1–S{simulated.length}: dữ liệu mô phỏng, không phải robot thật{sceneMode !== 'scene' ? ` · ${VIEWS.find(item => item.key === sceneMode)!.label} tính từ dữ liệu mô phỏng` : ''}
      </p>}

      <div className="grid gap-3 xl:grid-cols-[250px_minmax(0,1fr)_300px]">
        {/* Phones and tablets read the map first, then the robot in view, then the fleet. */}
        <div className="order-3 flex min-w-0 flex-col gap-3 xl:order-none">
          <FleetOverviewPanel total={views.length} counts={counts} />
          <RobotListPanel views={views} selectedId={selected?.robot.id ?? null} onSelect={flyTo} />
          <SystemPanel rows={[
            { label: 'Kết nối trực tiếp', value: CONNECTION_TEXT[connection].label, tone: CONNECTION_TEXT[connection].tone },
            { label: 'Robot báo vị trí', value: `${reporting}/${views.length}`, tone: views.length === 0 ? 'muted' : reporting === views.length ? 'ok' : 'warn' },
            { label: 'Trên bản đồ này', value: `${placedCount} robot`, tone: placedCount ? 'info' : 'muted' },
            { label: 'Robot mô phỏng', value: simOn ? 'Đang bật' : 'Tắt', tone: simOn ? 'warn' : 'muted' },
          ]} />
          <AlertsPanel alerts={alerts} onSelect={flyToId} />
        </div>

        <div className="order-1 flex min-w-0 flex-col gap-3 xl:order-none">
          <div className="overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-xs">
            <div className="flex flex-wrap items-center gap-2 border-b border-[#f1f5f9] px-3 py-2">
              <Segmented label="Kiểu xem" value={view} onChange={next => { setView(next); if ((next === 'overhead') !== overhead) setFlownTo(null) }} options={VIEWS.map(item => {
                const needsSim = SIM_VIEWS.has(item.key)
                return { value: item.key, label: item.label, disabled: needsSim && !nvhSim,
                  title: needsSim ? nvhSim ? `${item.label}: dữ liệu mô phỏng` : campus === 'nvh-v3' ? 'Chỉ có khi bật robot mô phỏng' : 'Chỉ có trên bản đồ NVH tầng 6' : item.label }
              })} />
              <span className="flex-1" />
              <button type="button" {...iconButton(following ? 'Thôi bám theo robot' : 'Bám theo robot', following)} aria-pressed={following} disabled={!selected?.scenePoint}
                onClick={() => { if (!following && selected?.scenePoint) setFocus({ id: (focus?.id ?? 0) + 1, position: selected.scenePoint }); setFollowing(value => !value) }}><Crosshair size={16} aria-hidden="true" /></button>
              <button type="button" {...iconButton(showTrails ? 'Ẩn vệt đường đi' : 'Hiện vệt đường đi', showTrails)} aria-pressed={showTrails} onClick={() => setShowTrails(value => !value)}><Footprints size={16} aria-hidden="true" /></button>
              <button type="button" {...iconButton(labels ? 'Ẩn tên điểm dừng' : 'Hiện tên điểm dừng', labels)} aria-pressed={labels} onClick={() => setLabels(value => !value)}><MapIcon size={16} aria-hidden="true" /></button>
            </div>
            <div ref={stage} data-testid="twin-stage" data-frameloop={frameloop} className={`relative bg-[#20313f] ${expanded ? 'h-[calc(100dvh-16rem)] min-h-[420px]' : 'h-[min(64vh,680px)] min-h-[380px]'}`}>
              <div className="absolute inset-0" role="img" aria-label={`Bản đồ 3D ${campusLabel} với ${placedCount} robot thật${simOn ? ` và ${simulated.length} robot mô phỏng` : ''}`}>
                <Suspense fallback={<div className="grid size-full place-items-center text-sm text-[#c7d4e4]"><span className="flex items-center gap-2"><LoaderCircle size={16} className="animate-spin" aria-hidden="true" />Đang tải bản đồ 3D…</span></div>}>
                  <TwinScene key={campus} modelKey={campus} robots={robots} route={route} showRoute selectedStopId={null} overhead={overhead} showLabels={labels} focus={focus}
                    syntheticPatrol={nvhSim} seconds={patrol.state.seconds} viewMode={sceneMode} heat={patrol.state.heat} patrolPaths={paths}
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
                    if (overhead) setView('scene')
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
              {simOn && <details className="absolute right-3 bottom-3 z-10 w-[min(18rem,calc(100%-1.5rem))] rounded-xl border border-[#f3d38b] bg-white/95 p-3 text-xs text-[#40546f] shadow-lg">
                <summary className="flex cursor-pointer list-none items-center gap-2 font-bold text-[#8a5a06] [&::-webkit-details-marker]:hidden">Mô phỏng ({sim.rows.length})<ChevronDown size={13} aria-hidden="true" className="ml-auto" /></summary>
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto" aria-label="Robot mô phỏng">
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
          </div>
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]">
            <RunningToursPanel tours={tours} onShowRobot={flyToId} />
            <RobotStatusPanel total={views.length} counts={counts} />
          </div>
        </div>

        <div className="order-2 flex min-w-0 flex-col gap-3 xl:order-none">
          <SelectedRobotPanel view={selected} now={now} campusLabel={campusLabel} currentStop={currentStop && route?.targetIndex != null ? `${route.targetIndex + 1}. ${currentStop.name}` : null} />
          <CameraPanel robotId={selected?.robot.id ?? null} open={cameraOpen} onOpenChange={setCameraOpen} />
          <EventLogPanel events={log.events} />
        </div>
      </div>
    </section>
  )
}
