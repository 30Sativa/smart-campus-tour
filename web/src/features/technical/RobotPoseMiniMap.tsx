import { useRef, type PointerEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { formatTime } from '../../components/ui/date-time'
import { buttonClass } from '../../components/ui/ui-classes'
import { fitView } from '../administration/pois/map/fit-view'
import { rosToImage, screenToImage } from '../administration/pois/map/occupancy-grid'
import { useMapRaster } from '../administration/pois/map/use-map-raster'
import { ZoomableMap } from '../administration/pois/map/ZoomableMap'
import { computeInitialPoseFromImageDrag, headingTip, type InitialPoseDraft } from './initial-pose'
import type { MapVersion, PhysicalRobotOption } from './api/technical'
import { useRobotDiagnostics } from './technical-hooks'
import { SETUP_REFRESH_MS } from './robot-setup-helpers'

/**
 * Shared by the deployment check and the robot page map section (ADR-0100 update): small map showing the robot's latest
 * reported pose from `/api/technical/robots/{code}/diagnostics` (same source as Giám sát), plus initial pose placement (ADR-0100): press where the robot stands, drag or press again towards its nose, then confirm. */
export function RobotPoseMiniMap({
  robot,
  map,
  pickingPose,
  sendingPose,
  waitingForPose,
  draft,
  onDraft,
  onPoseChosen,
  poseError,
  dotTestId = 'deployment-robot-dot',
}: {
  robot: PhysicalRobotOption
  map: MapVersion
  pickingPose: boolean
  sendingPose: boolean
  waitingForPose: boolean
  draft: InitialPoseDraft | null
  onDraft: (draft: InitialPoseDraft | null) => void
  onPoseChosen: (pose: { x: number; y: number; yawDeg: number }) => void
  poseError: string | null
  /** The robot page map section names its dot apart, so both maps can be open on one screen. */
  dotTestId?: string
}) {
  const raster = useMapRaster(map.id)
  const diagnostics = useRobotDiagnostics(robot.robotCode, SETUP_REFRESH_MS)
  const detail = diagnostics.data
  const sameMap = !detail?.assignedMapKey || detail.assignedMapKey === map.mapKey
  const pose = detail?.pose && sameMap ? detail.pose : null
  const pointerIdRef = useRef<number | null>(null)
  const matrixRef = useRef<DOMMatrix | null>(null)

  const readPoint = (svg: SVGSVGElement | null, clientX: number, clientY: number) => {
    const matrix = matrixRef.current ?? svg?.getScreenCTM() ?? null
    return screenToImage(matrix, clientX, clientY)
  }

  // Image pixels per screen pixel, from the matrix of this gesture.
  const gestureUnit = () => (matrixRef.current ? 1 / Math.hypot(matrixRef.current.a, matrixRef.current.b) : 1)

  // The first press puts the robot down; every later press or drag only turns it ("Chọn lại" starts over).
  const handlePosePointerDown = (event: PointerEvent<SVGRectElement>) => {
    if (!pickingPose || sendingPose || event.button !== 0) return
    const svg = event.currentTarget.ownerSVGElement
    if (!svg) return
    matrixRef.current = svg.getScreenCTM()
    const point = readPoint(svg, event.clientX, event.clientY)
    if (!point) return
    pointerIdRef.current = event.pointerId
    event.currentTarget.setPointerCapture?.(event.pointerId)
    onDraft(draft ? { start: draft.start, tip: headingTip(draft.start, point, gestureUnit()) ?? draft.tip } : { start: point, tip: null })
  }

  const handlePosePointerMove = (event: PointerEvent<SVGRectElement>) => {
    if (!draft || pointerIdRef.current !== event.pointerId) return
    const point = readPoint(event.currentTarget.ownerSVGElement, event.clientX, event.clientY)
    const tip = point && headingTip(draft.start, point, gestureUnit())
    if (tip) onDraft({ start: draft.start, tip })
  }

  const endPosePointer = (event: PointerEvent<SVGRectElement>) => {
    if (pointerIdRef.current !== event.pointerId) return
    pointerIdRef.current = null
    matrixRef.current = null
  }

  const confirmPose = () => {
    if (!raster.map || !draft?.tip) return
    const computed = computeInitialPoseFromImageDrag(raster.map, draft.start, draft.tip)
    onPoseChosen({ x: computed.x, y: computed.y, yawDeg: computed.yawDeg })
  }

  return (
    <div aria-label="Vị trí robot trên bản đồ" className="overflow-hidden rounded-lg border border-[#e2e8f0] bg-[#f8fafc]">
      {raster.error ? (
        <p className="px-3 py-4 text-center text-xs text-[#b23e31]">Không tải được ảnh bản đồ: {raster.error}</p>
      ) : !raster.map ? (
        <p className="flex h-36 items-center justify-center gap-2 text-xs text-[#64748b]">
          <LoaderCircle size={14} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />
          Đang tải bản đồ…
        </p>
      ) : (() => {
        const grid = raster.map
        const robotAt = pose ? rosToImage(grid, pose) : null
        const fitted = fitView(grid, robotAt ? [robotAt] : [])
        const heading = pose ? grid.origin[2] - pose.yaw : 0

        return (
          <ZoomableMap
            key={grid.imageUrl}
            map={grid}
            fitted={fitted}
            reveal={robotAt ?? undefined}
            disablePan={pickingPose}
            className="h-48"
            role="img"
            label={`Bản đồ ${map.areaName} v${map.versionNumber} với vị trí robot ${robot.robotCode}`}
          >
            {view => {
              const r = 7 * view.unit
              return (
                <>
                  {robotAt && (
                    <g
                      data-testid={dotTestId}
                      transform={`translate(${robotAt.u} ${robotAt.v})`}
                      opacity={detail?.telemetryFresh ? 1 : 0.45}
                    >
                      <circle r={r * 1.9} fill="#dc2626" fillOpacity={0.18} />
                      <g transform={`rotate(${(heading * 180) / Math.PI})`}>
                        <path
                          data-testid="deployment-robot-heading"
                          d={`M ${r * 0.5} ${-r * 1.05} L ${r * 2.7} 0 L ${r * 0.5} ${r * 1.05} Z`}
                          fill="#dc2626"
                          stroke="#fff"
                          strokeWidth={1.2 * view.unit}
                          strokeLinejoin="round"
                        />
                      </g>
                      <circle r={r} fill="#dc2626" stroke="#fff" strokeWidth={1.8 * view.unit} />
                    </g>
                  )}
                  {draft && <InitialPoseMarker draft={draft} unit={view.unit} />}
                  {pickingPose && (
                    <rect
                      data-testid="initial-pose-hit-layer"
                      x={0}
                      y={0}
                      width={grid.width}
                      height={grid.height}
                      fill="transparent"
                      style={{ cursor: 'crosshair' }}
                      onPointerDown={handlePosePointerDown}
                      onPointerMove={handlePosePointerMove}
                      onPointerUp={endPosePointer}
                      onPointerCancel={endPosePointer}
                    />
                  )}
                </>
              )
            }}
          </ZoomableMap>
        )
      })()}
      <p className="border-t border-[#e2e8f0] bg-white px-3 py-1.5 text-xs text-[#64748b]">
        {poseError ? (
          <span role="alert" className="font-medium text-[#b23e31]">{poseError}</span>
        ) : pickingPose ? (
          <span className="font-medium text-[#1d4ed8]">{poseStepText(draft)}</span>
        ) : waitingForPose ? (
          <span role="status" className="font-medium text-[#1d4ed8]">Đã gửi vị trí, chờ robot báo về…</span>
        ) : diagnostics.isError ? (
          'Không lấy được vị trí robot lúc này.'
        ) : !pose ? (
          'Chưa có vị trí. Bấm Đặt vị trí ban đầu.'
        ) : detail?.telemetryFresh ? (
          `Vị trí robot trên bản đồ lúc ${formatTime(pose.capturedAt)}.`
        ) : (
          `Vị trí robot đã cũ (lúc ${formatTime(pose.capturedAt)}).`
        )}
      </p>
      {pickingPose && draft && (
        <div className="flex flex-wrap justify-end gap-2 bg-white px-3 pb-2">
          <button type="button" className={buttonClass('secondary', 'sm')} disabled={sendingPose} onClick={() => onDraft(null)}>Chọn lại</button>
          <button type="button" className={buttonClass('primary', 'sm')} disabled={!draft.tip || sendingPose} onClick={confirmPose}>
            {sendingPose ? 'Đang gửi…' : 'Xác nhận vị trí'}
          </button>
        </div>
      )}
    </div>
  )
}

const poseStepText = (draft: InitialPoseDraft | null) => !draft
  ? 'Bước 1: bấm vào chỗ robot đang đứng.'
  : !draft.tip
    ? 'Bước 2: kéo hoặc bấm về phía mũi robot để chọn hướng.'
    : 'Mũi tên là hướng mũi robot. Bấm chỗ khác để xoay lại, hoặc xác nhận.'

/** The chosen place and, once picked, the heading. It stays on the map until the robot reports the pose back. */
function InitialPoseMarker({ draft: { start, tip }, unit }: { draft: InitialPoseDraft; unit: number }) {
  const r = 7 * unit
  const angleDeg = tip ? (Math.atan2(tip.v - start.v, tip.u - start.u) * 180) / Math.PI : 0
  // Never shorter than 5 dots: a tip picked close by still shows its direction.
  const length = tip ? Math.max(Math.hypot(tip.u - start.u, tip.v - start.v), r * 5) : 0
  return (
    <g data-testid="initial-pose-marker" pointerEvents="none" transform={`translate(${start.u} ${start.v})`}>
      {tip && (
        <g data-testid="initial-pose-arrow" transform={`rotate(${angleDeg})`}>
          <line x1={0} y1={0} x2={length - r} y2={0} stroke="#fff" strokeWidth={6 * unit} strokeLinecap="round" />
          <line x1={0} y1={0} x2={length - r} y2={0} stroke="#2563eb" strokeWidth={3.5 * unit} strokeLinecap="round" />
          <path d={`M ${length - r * 1.8} ${-r * 1.1} L ${length} 0 L ${length - r * 1.8} ${r * 1.1} Z`} fill="#2563eb" stroke="#fff" strokeWidth={1.2 * unit} strokeLinejoin="round" />
        </g>
      )}
      <circle r={r} fill="#2563eb" stroke="#fff" strokeWidth={1.8 * unit} />
    </g>
  )
}
