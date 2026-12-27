import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowRight, Check, ChevronRight, CircleCheck, Info, LocateFixed, Maximize, Minus, Plus, RotateCcw, TriangleAlert, Undo2, X } from 'lucide-react'
import { buttonClass } from '../../../../components/ui/ui-classes'
import type { OccupancyMap } from '../../../maps/raster/catalog'
import '../poi-form.css'
import { poiThemeClass } from '../poi-ui'
import { loadMapImage, type MapRaster } from '../../../maps/raster/load-map-image'
import { isTouchScreen } from '../../../maps/raster/touch-screen'
import { nearestTooClose, poiTooCloseMessage } from './poi-separation'
import {
  cellAtPose, clearanceMessage, headingFromPoints, imageToRos, placementProblem, poseClearance, quantizePosition, quantizeYaw,
  rosToImage, sampleCell, screenToImage, yawDegrees, type ImagePoint, type RosPoint,
} from '../../../maps/raster/occupancy-grid'

export type PickerPose = { x: number | null; y: number | null; yaw: number | null }

type Props = {
  /** The Staff workbench uses a compact toolbar and a large desktop canvas. */
  layout?: 'default' | 'workbench'
  map: OccupancyMap
  pose: PickerPose
  editable: boolean
  /** Called only when a temporary point is confirmed or a confirmed one is undone, never on a bare click. */
  onPoseChange: (pose: PickerPose) => void
  /** Whether a temporary point is waiting on the map, so the form can refuse to save past it. */
  onPendingChange?: (pending: boolean) => void
  /** Free radius the server requires around a pose; the map shows it as a circle. */
  clearanceMeters?: number
  /**
   * Staff route screens: what a click places, e.g. "điểm bắt đầu". The default keeps the POI wording.
   * Setting it also folds coordinates, yaw in radians and the map resolution into "Chi tiết kỹ thuật"
   * and states the heading in degrees with an arrow; the POI form keeps its own layout.
   */
  placing?: string
  /** Points already on the route, drawn numbered, each with `landmarkRadiusMeters` around it. */
  landmarks?: Array<{ x: number; y: number; label: string; name: string }>
  landmarkRadiusMeters?: number
  /** What the numbered points are, for the legend; the route form's stops by default. */
  landmarkLegend?: string
  /** Prints each point's name beside its number, e.g. the POIs already on the map while placing a new one. */
  landmarkNames?: boolean
  /**
   * ADR-0084, the POI form: a click inside another point's `landmarkRadiusMeters` circle is refused instead of placed.
   * Route screens leave it off; their circles only mark the spacing between consecutive stops.
   */
  blockInsideLandmarks?: boolean
  /**
   * Read-only display (Technical POI detail and check): no placing tools, no placing hints, no cell warnings, and the
   * coordinates, yaw in radians and resolution folded into "Chi tiết kỹ thuật", since the page prints the pose above.
   * Zoom, fit, centre on the POI and the cell legend stay. Implies `editable={false}`.
   */
  viewOnly?: boolean
}

type Viewport = { u: number; v: number; width: number; height: number }
type RasterState = { status: 'loading' | 'error' } | { status: 'ready'; raster: MapRaster }
type Draft = { x: number; y: number; yaw: number | null }
/**
 * One pointer press. 'map' pans once it travels past PAN_THRESHOLD_PX and is a click otherwise; 'move' drags the
 * temporary point, 'turn' its arrow tip. The CTM is frozen at the press: reading the moving CTM would make a pan drift.
 */
type Gesture = { pointerId: number; kind: 'map' | 'move' | 'turn'; clientX: number; clientY: number; start: ImagePoint; matrix: DOMMatrix; view: Viewport; panning: boolean }
type DraftState = { mapKey: string; draft: Draft | null; history: PickerPose[] }

const PAN_THRESHOLD_PX = 4
const KEY_TURN_DEGREES = 5

const CELL_LABELS = {
  free: 'Ô trống trên bản đồ, chưa xác nhận robot có thể tới điểm này.',
  occupied: 'Điểm nằm trên ô có vật cản. Kiểm tra lại vị trí trước khi dùng cho Route.',
  unknown: 'Điểm nằm trên ô chưa biết. Cần kiểm tra thực địa trước khi dùng cho Route.',
  outside: 'Pose nằm ngoài phạm vi bản đồ. Chọn lại vị trí hoặc kiểm tra tọa độ trong phần tinh chỉnh.',
  unavailable: 'Chưa kiểm tra được ô bản đồ. Pose vẫn cần được xác minh.',
}

const NEEDS_HEADING = 'Chọn hướng robot nhìn trước khi xác nhận: bấm lên bản đồ theo hướng đó, hoặc dùng phím Q, E.'

const zoomButton = 'grid size-8.5 place-items-center rounded-lg text-[var(--poi-muted)] transition-colors hover:bg-[var(--poi-ground)] disabled:cursor-not-allowed disabled:text-[var(--poi-control)] disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--poi-focus)]'

/** Zoom around the view centre, or keep `focus` fixed under the cursor. */
function zoomView(map: OccupancyMap, current: Viewport, factor: number, focus?: ImagePoint): Viewport {
  const height = Math.max(map.height / 32, Math.min(map.height, current.height / factor))
  const width = height * map.width / map.height
  if (!focus) return { u: current.u + (current.width - width) / 2, v: current.v + (current.height - height) / 2, width, height }
  return { u: focus.u - (focus.u - current.u) * width / current.width, v: focus.v - (focus.v - current.v) * height / current.height, width, height }
}

export function PoiPosePicker({ map, pose, onPoseChange, onPendingChange, clearanceMeters, placing, landmarks = [], landmarkRadiusMeters, landmarkLegend = 'điểm dừng', landmarkNames = false, blockInsideLandmarks = false, layout = 'default', viewOnly = false, editable: editableProp }: Props) {
  const editable = editableProp && !viewOnly
  const staff = placing != null
  /** Coordinates and radians go into the folded details: Staff route screens and the read-only view. */
  const folded = staff || viewOnly
  const canvasHeight = layout === 'workbench' ? 'h-[280px] sm:h-[440px] xl:h-[460px]' : 'h-[380px] sm:h-[460px]'
  const loadingHeight = layout === 'workbench' ? canvasHeight : 'h-[460px]'
  const helpId = useId()
  const [rasterState, setRasterState] = useState<RasterState>({ status: 'loading' })
  const [retry, setRetry] = useState(0)
  const [view, setView] = useState<Viewport>({ u: 0, v: 0, width: map.width, height: map.height })
  const [hover, setHover] = useState<ImagePoint | null>(null)
  const [panning, setPanning] = useState(false)
  const [interactionError, setInteractionError] = useState<string | null>(null)
  // The picker zooms with its +/− buttons only (no pinch), so a touch screen is not told about the mouse wheel.
  const [touch] = useState(isTouchScreen)
  const gesture = useRef<Gesture | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)

  // A temporary point and its undo history belong to one raster; another map starts clean (derived during render).
  const mapKey = `${map.imageUrl}|${map.width}|${map.height}`
  const [draftState, setDraftState] = useState<DraftState>({ mapKey, draft: null, history: [] })
  if (draftState.mapKey !== mapKey) setDraftState({ mapKey, draft: null, history: [] })
  const draft = editable && draftState.mapKey === mapKey ? draftState.draft : null
  const history = draftState.mapKey === mapKey ? draftState.history : []

  const position: RosPoint | null = pose.x != null && pose.y != null ? { x: pose.x, y: pose.y } : null
  const inside = position && cellAtPose(map, position) != null
  const marker = inside ? rosToImage(map, position) : null
  const draftImage = draft ? rosToImage(map, draft) : null
  // The package's own decoded cells when the form has them (what the server reads), else what the canvas read back.
  const pixels = map.pixels ?? (rasterState.status === 'ready' ? rasterState.raster.pixels : null)
  const ready = rasterState.status === 'ready'
  const clearanceRadius = clearanceMeters == null ? null : clearanceMeters / map.resolution
  const markerRadius = view.height / 100
  const arrowLength = view.height / 22

  /** The same refusals as the server for a newly written position, plus ADR-0084 spacing on the POI form. */
  const problemAt = (point: RosPoint) => {
    const problem = placementProblem(map, pixels, point, clearanceMeters)
    if (problem) return problem
    const near = blockInsideLandmarks ? nearestTooClose(landmarks, point.x, point.y, landmarkRadiusMeters) : null
    return near ? poiTooCloseMessage(near.point.name, near.meters, landmarkRadiusMeters!) : null
  }
  const problemAtImage = (point: ImagePoint) => {
    const raw = imageToRos(map, point)
    return problemAt(raw) ?? problemAt(quantizePosition(raw))
  }

  const placingNew = editable && (!draft || draft.yaw != null)
  const ghost = placingNew && hover && !panning ? hover : null
  const ghostPosition = ghost ? quantizePosition(imageToRos(map, ghost)) : null
  const ghostProblem = ghost ? problemAtImage(ghost) : null
  const headingPreview = draft && draft.yaw == null && hover ? headingFromPoints(draft, imageToRos(map, hover)) : null
  const draftYaw = draft ? draft.yaw ?? headingPreview : null
  const draftProblem = draft ? problemAt(draft) : null
  const yaw = draft ? draftYaw : pose.yaw
  const shown = ghostPosition ?? draft ?? position
  const subject = draft ?? position
  const cellState = subject ? sampleCell(map, pixels, subject) : null
  const tooClose = cellState === 'free' && clearanceMeters != null && poseClearance(map, pixels, subject!, clearanceMeters) === 'blocked'
  const savedTooClose = position && clearanceMeters != null && sampleCell(map, pixels, position) === 'free' && poseClearance(map, pixels, position, clearanceMeters) === 'blocked'

  useEffect(() => {
    let active = true
    void loadMapImage(map).then(
      (raster) => { if (active) setRasterState({ status: 'ready', raster }) },
      () => { if (active) setRasterState({ status: 'error' }) },
    )
    return () => { active = false }
  }, [map, retry])

  const changeDraft = (next: Draft | null, nextHistory = history) => {
    setDraftState({ mapKey, draft: next, history: nextHistory })
    if ((next != null) !== (draft != null)) onPendingChange?.(next != null)
  }

  const placeAt = (point: ImagePoint) => {
    const problem = problemAtImage(point)
    if (problem) { setInteractionError(problem); return }
    setInteractionError(null)
    changeDraft({ ...quantizePosition(imageToRos(map, point)), yaw: null })
  }

  const click = (point: ImagePoint) => {
    if (!editable) return
    if (draft && draft.yaw == null) {
      const nextYaw = headingFromPoints(draft, imageToRos(map, point))
      const start = rosToImage(map, draft)
      if (nextYaw == null || Math.hypot(point.u - start.u, point.v - start.v) < view.height / 200) {
        setInteractionError('Chọn hướng cách điểm POI một khoảng để xác định góc.')
        return
      }
      setInteractionError(null)
      changeDraft({ ...draft, yaw: quantizeYaw(nextYaw) })
      return
    }
    placeAt(point)
  }

  const confirmDraft = () => {
    if (!draft) return
    if (draftProblem) { setInteractionError(draftProblem); return }
    if (draft.yaw == null) { setInteractionError(NEEDS_HEADING); return }
    setInteractionError(null)
    changeDraft(null, [...history, pose])
    onPoseChange({ x: draft.x, y: draft.y, yaw: draft.yaw })
  }

  const dropDraft = () => {
    setInteractionError(null)
    changeDraft(null)
  }

  const undo = () => {
    const previous = history.at(-1)
    if (!previous) return
    setInteractionError(null)
    changeDraft(null, history.slice(0, -1))
    onPoseChange(previous)
  }

  /** The point arrow keys and Q/E adjust: the temporary point, else a copy of the saved pose, else the view centre. */
  const keyboardBase = (): Draft => {
    if (draft) return draft
    if (position && inside) return { ...position, yaw: pose.yaw }
    return { ...quantizePosition(imageToRos(map, { u: view.u + view.width / 2, v: view.v + view.height / 2 })), yaw: null }
  }

  const fitMap = () => setView({ u: 0, v: 0, width: map.width, height: map.height })
  const zoom = (factor: number, focus?: ImagePoint) => setView((current) => zoomView(map, current, factor, focus))

  // Wheel zoom needs a non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const svg = svgRef.current
    if (!svg || !ready) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const point = screenToImage(svg.getScreenCTM(), event.clientX, event.clientY)
      setView((current) => zoomView(map, current, event.deltaY < 0 ? 1.25 : 0.8, point ?? undefined))
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [ready, map])

  const handleOf = (target: EventTarget) =>
    target instanceof Element ? target.closest('[data-handle]')?.getAttribute('data-handle') : null

  const pointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (!ready || event.button !== 0 || gesture.current) return
    const matrix = event.currentTarget.getScreenCTM()
    const point = screenToImage(matrix, event.clientX, event.clientY)
    if (!matrix || !point) {
      setInteractionError('Không xác định được vị trí trên ảnh. Thử tải lại hoặc nhập tọa độ bằng số.')
      return
    }
    const handle = draft ? handleOf(event.target) : null
    const kind = handle === 'move' || handle === 'turn' ? handle : 'map'
    gesture.current = { pointerId: event.pointerId, kind, clientX: event.clientX, clientY: event.clientY, start: point, matrix, view, panning: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const pointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) {
      if (ready && editable) setHover(handleOf(event.target) ? null : screenToImage(event.currentTarget.getScreenCTM(), event.clientX, event.clientY))
      return
    }
    const point = screenToImage(current.matrix, event.clientX, event.clientY)
    if (!point) return
    if (current.kind === 'map') {
      if (!current.panning && Math.hypot(event.clientX - current.clientX, event.clientY - current.clientY) <= PAN_THRESHOLD_PX) return
      if (!current.panning) { current.panning = true; setPanning(true); setHover(null) }
      setView({ ...current.view, u: current.view.u - (point.u - current.start.u), v: current.view.v - (point.v - current.start.v) })
    } else if (draft && current.kind === 'move') {
      const next = quantizePosition(imageToRos(map, point))
      if (cellAtPose(map, next)) changeDraft({ ...next, yaw: draft.yaw })
    } else if (draft && current.kind === 'turn') {
      const nextYaw = headingFromPoints(draft, imageToRos(map, point))
      if (nextYaw != null) changeDraft({ ...draft, yaw: quantizeYaw(nextYaw) })
    }
  }

  const endGesture = (event: PointerEvent<SVGSVGElement>, isClick: boolean) => {
    const current = gesture.current
    if (current?.pointerId !== event.pointerId) return
    gesture.current = null
    setPanning(false)
    if (isClick && current.kind === 'map' && !current.panning) click(current.start)
  }

  const keyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const key = event.key
    if (key === '+' || key === '=') { event.preventDefault(); zoom(2); return }
    if (key === '-') { event.preventDefault(); zoom(0.5); return }
    if (key === 'Escape') { event.preventDefault(); if (draft) dropDraft(); else { setHover(null); setInteractionError(null) }; return }
    if (!editable) return
    if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'z') { event.preventDefault(); undo(); return }
    if (key === 'Enter') {
      event.preventDefault()
      if (draft) confirmDraft()
      else placeAt({ u: view.u + view.width / 2, v: view.v + view.height / 2 })
      return
    }
    const step = event.shiftKey ? 10 : 1
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (moves[key]) {
      event.preventDefault()
      const base = keyboardBase()
      const at = rosToImage(map, base)
      const next = quantizePosition(imageToRos(map, { u: at.u + moves[key][0], v: at.v + moves[key][1] }))
      if (cellAtPose(map, next)) changeDraft({ ...next, yaw: base.yaw })
      return
    }
    const lower = key.toLowerCase()
    if (lower === 'q' || lower === 'e') {
      event.preventDefault()
      const base = keyboardBase()
      // +yaw turns counter-clockwise, on the map as in ROS, so Q (left) adds.
      const turn = (event.shiftKey ? 15 : KEY_TURN_DEGREES) * Math.PI / 180 * (lower === 'q' ? 1 : -1)
      changeDraft({ ...base, yaw: quantizeYaw((base.yaw ?? map.origin[2]) + turn) })
    }
  }

  const coach = !editable
    ? null
    : draft && draft.yaw == null
      ? { text: 'Bấm lần nữa để chọn hướng robot nhìn. Esc để bỏ điểm tạm.', warn: false }
      : ghostProblem
        ? { text: ghostProblem, warn: true }
        : draft
          ? { text: 'Kéo chấm để dời, kéo đầu mũi tên để xoay. Bấm "Xác nhận vị trí" hoặc Enter để dùng điểm này.', warn: false }
          : { text: `Bấm vào bản đồ để đặt ${placing ?? 'vị trí POI'}.`, warn: false }
  const help = !editable
    ? 'Pose bị khóa. Bạn vẫn có thể phóng to và di chuyển bản đồ.'
    : `Bấm vào ảnh để đặt điểm tạm, bấm lần nữa để chọn hướng robot nhìn, rồi bấm Xác nhận vị trí hoặc Enter. Kéo để di chuyển bản đồ, ${touch ? 'dùng nút +/− để phóng to' : 'cuộn chuột hoặc +/− để phóng to'}. Enter đặt điểm tạm ở giữa khung nhìn, phím mũi tên dời điểm tạm, Q và E xoay hướng, Escape bỏ điểm tạm, Ctrl+Z hoàn tác.`
  const arrow = `M 0 0 L ${arrowLength} 0 M ${arrowLength * 0.72} ${-arrowLength * 0.2} L ${arrowLength} 0 L ${arrowLength * 0.72} ${arrowLength * 0.2}`
  const centre = draftImage ?? marker
  const cursor = !editable ? 'cursor-grab active:cursor-grabbing' : panning ? 'cursor-grabbing' : ghostProblem ? 'cursor-not-allowed' : 'cursor-crosshair'
  const rotation = (value: number) => -(value - map.origin[2]) * 180 / Math.PI

  return (
    <div className={`${poiThemeClass} min-w-0`}>
      {viewOnly ? <div className="pt-1" /> : <div className="flex flex-wrap items-center justify-between gap-2 pb-3 text-[13px]">
        <p aria-hidden="true" className={`flex items-center gap-2 ${coach?.warn ? 'font-semibold text-[var(--poi-danger)]' : 'text-[var(--poi-muted)]'}`}>
          {coach?.warn ? <TriangleAlert size={15} className="shrink-0" /> : <Info size={15} className="shrink-0 text-[var(--poi-muted)]" />}
          {coach?.text ?? 'Vị trí đã khóa, chỉ xem và di chuyển bản đồ.'}
        </p>
        {!staff && <p className="text-xs text-[var(--poi-muted)]">Độ phân giải bản đồ: <span className="font-mono">{map.resolution} m/ô</span></p>}
      </div>}

      <div className="relative overflow-hidden rounded-xl border border-[var(--poi-rule)] bg-[var(--poi-paper)] bg-[linear-gradient(var(--poi-grid)_1px,transparent_1px),linear-gradient(90deg,var(--poi-grid)_1px,transparent_1px)] bg-[length:24px_24px]">
        {rasterState.status === 'loading' && <div className={`flex ${loadingHeight} items-center justify-center text-sm text-[var(--poi-muted)]`} role="status">Đang tải bản đồ…</div>}
        {rasterState.status === 'error' && <div className={`flex ${loadingHeight} flex-col items-center justify-center gap-3 px-3.5 text-center`} role="alert"><p className="text-sm text-[var(--poi-text)]">Không tải được ảnh đúng kích thước bản đồ. Tọa độ trong form vẫn được giữ.</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => { setRasterState({ status: 'loading' }); setRetry((value) => value + 1) }}><RotateCcw size={14} aria-hidden="true" />Tải lại bản đồ</button></div>}
        {ready && <>
          <svg
            ref={svgRef}
            role="group" aria-label="Bản đồ occupancy ROS" aria-describedby={helpId} tabIndex={0}
            viewBox={`${view.u} ${view.v} ${view.width} ${view.height}`}
            className={`${canvasHeight} w-full touch-none select-none outline-offset-[-3px] ${cursor}`}
            onPointerDown={pointerDown} onPointerMove={pointerMove}
            onPointerUp={(event) => endGesture(event, true)}
            onPointerCancel={(event) => endGesture(event, false)} onLostPointerCapture={(event) => endGesture(event, false)}
            onPointerLeave={() => setHover(null)}
            onKeyDown={keyDown}
          >
            <title>{viewOnly ? 'Vị trí và hướng thân POI trên bản đồ' : 'Chọn vị trí và hướng thân POI trong ROS map frame'}</title>
            <image href={map.imageUrl} x={0} y={0} width={map.width} height={map.height} style={{ imageRendering: view.height <= 420 ? 'pixelated' : 'auto' }} />
            {landmarks.map(point => {
              const at = rosToImage(map, point)
              return <g key={point.label} pointerEvents="none" aria-label={`${point.label}. ${point.name}`}>
                {landmarkRadiusMeters != null && <circle cx={at.u} cy={at.v} r={landmarkRadiusMeters / map.resolution} fill="var(--poi-landmark-soft)" stroke="var(--poi-landmark)" strokeOpacity={0.6} strokeWidth={1.25} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
                <circle cx={at.u} cy={at.v} r={markerRadius * 2.2} fill="var(--poi-landmark)" stroke="var(--poi-paper)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                <text x={at.u} y={at.v + markerRadius * 0.85} textAnchor="middle" fontSize={markerRadius * 2.4} fontWeight={700} fill="var(--poi-paper)">{point.label}</text>
                {landmarkNames && <text x={at.u + markerRadius * 3} y={at.v + markerRadius * 0.75} fontSize={markerRadius * 2.1} fontWeight={600} fill="var(--poi-landmark)"
                  stroke="var(--poi-paper)" strokeWidth={markerRadius * 0.7} strokeLinejoin="round" paintOrder="stroke">{point.name}</text>}
              </g>
            })}
            {marker && <g aria-label="Pose POI" transform={`translate(${marker.u} ${marker.v})`} pointerEvents="none" opacity={draft ? 0.35 : 1} className="transition-opacity duration-200 motion-reduce:transition-none">
              {clearanceRadius != null && <circle data-testid="clearance-circle" r={clearanceRadius} fill={savedTooClose ? 'var(--poi-clearance-soft)' : 'var(--poi-pose-soft)'} stroke={savedTooClose ? 'var(--poi-clearance-warn)' : 'var(--poi-focus)'} strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
              {pose.yaw != null && Number.isFinite(pose.yaw) && <g transform={`rotate(${rotation(pose.yaw)})`}>
                <path d={`M 0 0 L ${arrowLength * 1.05} ${-arrowLength * 0.45} A ${arrowLength * 1.14} ${arrowLength * 1.14} 0 0 1 ${arrowLength * 1.05} ${arrowLength * 0.45} Z`} fill="var(--poi-pose-soft)" />
                <path d={arrow} fill="none" stroke="var(--poi-paper)" strokeWidth={6} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
                <path d={arrow} fill="none" stroke="var(--poi-focus)" strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
              </g>}
              <circle className="poi-marker-ring" r={markerRadius} fill="none" stroke="var(--poi-focus)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              <circle key={`${pose.x}:${pose.y}`} className="poi-marker-drop" r={markerRadius} fill="var(--poi-focus)" stroke="var(--poi-paper)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
            </g>}
            {ghost && <g pointerEvents="none" opacity={0.55}>
              {clearanceRadius != null && <circle data-testid="clearance-preview" cx={ghost.u} cy={ghost.v} r={clearanceRadius} fill={ghostProblem ? 'var(--poi-clearance-soft)' : 'var(--poi-pose-soft)'} stroke={ghostProblem ? 'var(--poi-danger)' : 'var(--poi-focus)'} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
              {ghostProblem
                ? <path data-testid="ghost-blocked" d={`M ${ghost.u - markerRadius} ${ghost.v - markerRadius} L ${ghost.u + markerRadius} ${ghost.v + markerRadius} M ${ghost.u + markerRadius} ${ghost.v - markerRadius} L ${ghost.u - markerRadius} ${ghost.v + markerRadius}`} stroke="var(--poi-danger)" strokeWidth={2.5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                : <circle cx={ghost.u} cy={ghost.v} r={markerRadius * 0.8} fill="var(--poi-focus)" />}
              <circle cx={ghost.u} cy={ghost.v} r={markerRadius * 2} fill="none" stroke={ghostProblem ? 'var(--poi-danger)' : 'var(--poi-focus)'} strokeWidth={1.5} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            </g>}
            {draft && draftImage && <g aria-label="Điểm tạm" transform={`translate(${draftImage.u} ${draftImage.v})`}>
              {clearanceRadius != null && <circle data-testid="draft-clearance" pointerEvents="none" r={clearanceRadius} fill={draftProblem ? 'var(--poi-clearance-soft)' : 'var(--poi-pose-soft)'} stroke={draftProblem ? 'var(--poi-danger)' : 'var(--poi-focus)'} strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
              {draftYaw != null && <g transform={`rotate(${rotation(draftYaw)})`}>
                <path d={arrow} pointerEvents="none" fill="none" stroke="var(--poi-paper)" strokeWidth={6} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
                <path d={arrow} pointerEvents="none" fill="none" stroke={draftProblem ? 'var(--poi-danger)' : 'var(--poi-focus)'} strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={draft.yaw == null ? '6 5' : undefined} />
                {draft.yaw != null && <circle data-handle="turn" aria-label="Kéo để xoay hướng" cx={arrowLength * 1.2} r={markerRadius * 0.9} fill="var(--poi-paper)" stroke="var(--poi-focus)" strokeWidth={2} vectorEffect="non-scaling-stroke" className="cursor-grab" />}
              </g>}
              <circle data-handle="move" aria-label="Kéo để dời điểm tạm" r={markerRadius * 1.8} fill="transparent" className="cursor-move" />
              <circle pointerEvents="none" r={markerRadius} fill={draftProblem ? 'var(--poi-danger)' : 'var(--poi-paper)'} stroke={draftProblem ? 'var(--poi-paper)' : 'var(--poi-focus)'} strokeWidth={2.5} strokeDasharray={draftProblem ? undefined : '3 2'} vectorEffect="non-scaling-stroke" />
            </g>}
          </svg>

          {/* Everything a click answers stays on the map, beside where Staff is looking, so a misclick needs no scrolling. */}
          {((editable && (draft || history.length > 0)) || interactionError) && <div className="absolute top-3 left-3 flex max-w-[calc(100%-5.5rem)] flex-col items-start gap-1.5">
          {editable && (draft || history.length > 0) && <div role="group" aria-label="Thao tác điểm tạm" className="flex max-w-full flex-col gap-1.5 rounded-xl border border-[var(--poi-rule)] bg-white p-1.5 shadow-[0_3.5px_5.5px_var(--poi-shadow)]">
            <div className="flex flex-wrap gap-1.5">
              {draft && <>
                <button type="button" onClick={confirmDraft} disabled={draftProblem != null || draft.yaw == null} className={buttonClass('primary', 'sm')}><Check size={14} aria-hidden="true" />Xác nhận vị trí</button>
                <button type="button" onClick={dropDraft} className={buttonClass('secondary', 'sm')}><X size={14} aria-hidden="true" />Bỏ điểm tạm</button>
              </>}
              {history.length > 0 && <button type="button" onClick={undo} className={buttonClass('ghost', 'sm')}><Undo2 size={14} aria-hidden="true" />Hoàn tác</button>}
            </div>
            {draft && (draftProblem || draft.yaw == null) && <p className={`px-1 text-xs leading-4.5 ${draftProblem ? 'font-semibold text-[var(--poi-danger)]' : 'text-[var(--poi-muted)]'}`}>{draftProblem ?? 'Chọn hướng robot nhìn để xác nhận.'}</p>}
          </div>}
          {interactionError && <p role="alert" className="flex items-start gap-1.5 rounded-lg border border-[var(--poi-danger-rule)] bg-white px-2.5 py-1.5 text-xs leading-4.5 font-semibold text-[var(--poi-danger)] shadow-[0_3.5px_5.5px_var(--poi-shadow)]"><TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />{interactionError}</p>}
          </div>}

          <div className="absolute top-3 right-3 flex flex-col gap-1 rounded-xl border border-[var(--poi-rule)] bg-white p-1 shadow-[0_3.5px_5.5px_var(--poi-shadow)]">
            <button type="button" aria-label="Phóng to" disabled={view.height <= map.height / 32} onClick={() => zoom(2)} className={zoomButton}><Plus size={16} aria-hidden="true" /></button>
            <button type="button" aria-label="Thu nhỏ" disabled={view.height >= map.height} onClick={() => zoom(0.5)} className={zoomButton}><Minus size={16} aria-hidden="true" /></button>
            <button type="button" aria-label="Vừa bản đồ" onClick={fitMap} className={zoomButton}><Maximize size={16} aria-hidden="true" /></button>
            <button type="button" aria-label="Đưa POI vào giữa" disabled={!centre} onClick={() => { if (centre) setView((current) => ({ ...current, u: centre.u - current.width / 2, v: centre.v - current.height / 2 })) }} className={zoomButton}><LocateFixed size={16} aria-hidden="true" /></button>
          </div>

          {!folded && <div aria-hidden="true" className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-1.5 font-mono text-[11.5px] text-[var(--poi-muted)]">
            <span className="rounded-lg border border-[var(--poi-rule)] bg-white/92 px-2 py-1">X {shown ? shown.x.toFixed(4) : '-'} m</span>
            <span className="rounded-lg border border-[var(--poi-rule)] bg-white/92 px-2 py-1">Y {shown ? shown.y.toFixed(4) : '-'} m</span>
            <span className="rounded-lg border border-[var(--poi-rule)] bg-white/92 px-2 py-1">Yaw {yaw == null ? '-' : yaw.toFixed(6)} rad</span>
          </div>}
        </>}
      </div>

      <div className="space-y-2.5 pt-3 text-xs leading-5 text-[var(--poi-muted)]">
        {!folded && <p className="sr-only">X: {pose.x == null ? 'chưa chọn' : `${pose.x.toFixed(4)} m`}, Y: {pose.y == null ? 'chưa chọn' : `${pose.y.toFixed(4)} m`}, Yaw: {pose.yaw == null ? 'chưa chọn' : `${pose.yaw.toFixed(6)} rad`}</p>}
        {cellState && !viewOnly && <p role="status" className={`flex items-start gap-2 rounded-lg px-3 py-2 font-semibold ${cellState === 'free' && !tooClose && !draftProblem ? 'bg-[var(--poi-ground)] text-[var(--poi-muted)]' : 'bg-[var(--poi-warn-soft)] text-[var(--poi-warn)]'}`}>
          {cellState === 'free' && !tooClose && !draftProblem ? <CircleCheck size={15} className="mt-0.5 shrink-0" aria-hidden="true" /> : <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />}
          {draft ? draftProblem ? `Điểm tạm: ${draftProblem}` : `Điểm tạm: ${CELL_LABELS[cellState]}` : tooClose ? clearanceMessage(clearanceMeters!) : CELL_LABELS[cellState]}
        </p>}
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5"><i className="size-3 rounded-[3px] border border-[var(--poi-control)] bg-white" aria-hidden="true" />Trắng: ô trống</span>
          <span className="inline-flex items-center gap-1.5"><i className="size-3 rounded-[3px] bg-[var(--poi-obstacle)]" aria-hidden="true" />Đen: vật cản</span>
          <span className="inline-flex items-center gap-1.5"><i className="size-3 rounded-[3px] bg-[var(--poi-unknown)]" aria-hidden="true" />Xám: chưa biết</span>
          {clearanceMeters != null && <span className="inline-flex items-center gap-1.5"><i className="size-3 rounded-full border border-dashed border-[var(--poi-focus)] bg-[var(--poi-focus)]/10" aria-hidden="true" />Vòng tròn: khoảng trống quanh robot</span>}
          {landmarks.length > 0 && <span className="inline-flex items-center gap-1.5"><i className="size-3 rounded-full bg-[var(--poi-landmark)]" aria-hidden="true" />Số: {landmarkLegend}{landmarkRadiusMeters != null ? `, vòng nét đứt: cách tối thiểu ${landmarkRadiusMeters.toLocaleString('vi-VN')} m` : ''}</span>}
          {!folded && <span>Yaw 0 = +X, chiều dương quay về +Y</span>}
        </div>
        {folded && <>
          {staff && <p className="flex items-center gap-2 text-sm text-[var(--poi-text)]"><span className="text-[var(--poi-muted)]">Hướng robot:</span>{yaw == null ? 'chưa chọn'
            : <><ArrowRight size={16} aria-hidden="true" className="shrink-0 text-[var(--poi-focus)]" style={{ transform: `rotate(${rotation(yaw)}deg)` }} /><span className="font-semibold">{yawDegrees(yaw)}°</span>{draft && <span className="text-xs text-[var(--poi-muted)]">(điểm tạm, chưa xác nhận)</span>}</>}</p>}
          <details data-testid="pose-technical-details" className="group rounded-lg border border-[var(--poi-rule)]">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 font-medium text-[var(--poi-muted)] [&::-webkit-details-marker]:hidden"><ChevronRight size={14} aria-hidden="true" className="transition-transform group-open:rotate-90" />Chi tiết kỹ thuật</summary>
            <dl className="grid gap-x-4 gap-y-1 border-t border-[var(--poi-rule)] px-3 py-2 font-mono sm:grid-cols-3">
              <div><dt className="font-sans">X</dt><dd>{shown ? `${shown.x.toFixed(4)} m` : '-'}</dd></div>
              <div><dt className="font-sans">Y</dt><dd>{shown ? `${shown.y.toFixed(4)} m` : '-'}</dd></div>
              <div><dt className="font-sans">Yaw</dt><dd>{yaw == null ? '-' : `${yaw.toFixed(6)} rad`}</dd></div>
            </dl>
            <p className="border-t border-[var(--poi-rule)] px-3 py-2">Yaw 0 = +X, chiều dương quay về +Y. Độ phân giải bản đồ: <span className="font-mono">{map.resolution} m/ô</span>.</p>
          </details>
        </>}
        <p id={helpId} className="sr-only">{help}</p>
      </div>
    </div>
  )
}
