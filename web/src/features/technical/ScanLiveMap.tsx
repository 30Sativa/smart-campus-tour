import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { LoaderCircle, LocateFixed } from 'lucide-react'
import { zoomView, type FittedView } from '../administration/pois/map/fit-view'
import { RobotMark } from '../administration/pois/map/RobotMark'
import type { ImagePoint } from '../administration/pois/map/occupancy-grid'
import { robotMarkLength } from '../administration/pois/map/robot-footprint'
import { ZoomableMap } from '../administration/pois/map/ZoomableMap'
import type { MappingSessionView } from './api/mapping-sessions'
import { poseOnPreview } from './scan-status'
import { carryView, centreOn, FOLLOW_ZOOM, knownBounds, movedAway, scaleBarMetres, scanFrame, viewOf, type PixelBox, type ScanFrame } from './scan-map-view'

/** The SVG filter that repaints the robot's grey picture in the page's colours (see ScanPalette). */
export const SCAN_PALETTE_ID = 'scan-map-palette'
/**
 * The robot is drawn at its real footprint (0.8 × 0.56 m), so it can be compared with the corridor it drives in. Only a
 * very large map shown whole (over ~50 m across the panel) draws it at this floor, in screen pixels, so it is not lost.
 */
const ROBOT_MIN_LENGTH = 10
const toolButton = 'grid size-8.5 place-items-center rounded-lg text-[#475569] transition-colors hover:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:text-[#c2cfda] disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] aria-pressed:bg-[#d6e6f2] aria-pressed:text-[#1f5379]'

/** One decoded frame: its object URL, size, the part the robot has seen, and where it sits in the map frame. */
type ScanRaster = { imageUrl: string; width: number; height: number; known: PixelBox | null; frame: ScanFrame | null }
/** A view the person zoomed or dragged to, with the frame it was made on (carried to each new frame). */
type HeldView = { view: FittedView; frame: ScanFrame | null }

/** The picture's pixels, when this browser can read them; the map still shows without (uncropped). */
function readPixels(source: CanvasImageSource, width: number, height: number): Uint8ClampedArray | null {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    context.drawImage(source, 0, 0)
    return context.getImageData(0, 0, width, height).data
  } catch {
    return null
  }
}

async function decode(blob: Blob, url: string): Promise<{ width: number; height: number; pixels: Uint8ClampedArray | null }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob)
    const result = { width: bitmap.width, height: bitmap.height, pixels: readPixels(bitmap, bitmap.width, bitmap.height) }
    bitmap.close?.()
    return result
  }
  const image = new Image()
  image.src = url
  await image.decode()
  return { width: image.naturalWidth, height: image.naturalHeight, pixels: readPixels(image, image.naturalWidth, image.naturalHeight) }
}

/**
 * The newest frame, decoded once to learn its size and the part the robot has seen. The previous frame stays on screen
 * until the next one is ready, and each object URL is freed when its frame is replaced or the page is left.
 */
function useScanRaster(blob: Blob | null, session: MappingSessionView) {
  const [raster, setRaster] = useState<ScanRaster | null>(null)
  // The session that named this frame; read when the frame lands so the robot and view use that frame's numbers.
  const sessionRef = useRef(session)
  useEffect(() => { sessionRef.current = session })
  useEffect(() => {
    if (!blob) return
    const imageUrl = URL.createObjectURL(blob)
    let live = true
    const meta = sessionRef.current.previewImage
    decode(blob, imageUrl).then(
      ({ width, height, pixels }) => {
        if (!live || !width || !height) return
        const known = pixels ? knownBounds(pixels, width, height) : null
        setRaster({ imageUrl, width, height, known, frame: scanFrame(meta, sessionRef.current.resolution, { width, height }) })
      },
      () => {
        // Undecodable here (an old browser): fall back to the size the session reports, uncropped.
        if (!live || !meta?.width || !meta.height) return
        setRaster({ imageUrl, width: meta.width, height: meta.height, known: null, frame: scanFrame(meta, sessionRef.current.resolution, meta) })
      })
    return () => { live = false; URL.revokeObjectURL(imageUrl) }
  }, [blob])
  return blob ? raster : null
}

/**
 * The robot on this frame, in its pixels, with the heading the marker turns to (picture y points down). The frame's
 * own numbers are used when known, so a session already naming the next frame does not shift it; else the session's.
 */
function robotOn(session: MappingSessionView, raster: ScanRaster): { at: ImagePoint; heading: number } | null {
  const pose = session.robotPose
  if (!pose) return null
  const frame = raster.frame
  if (frame) {
    const at = { u: (pose.x - frame.originX) / frame.metresPerPixel, v: frame.height - (pose.y - frame.originY) / frame.metresPerPixel }
    return at.u < 0 || at.u > frame.width || at.v < 0 || at.v > frame.height ? null : { at, heading: -pose.yaw }
  }
  const placed = poseOnPreview(session)
  return placed && { at: { u: (placed.left / 100) * raster.width, v: (placed.top / 100) * raster.height }, heading: -pose.yaw }
}

/**
 * The map being built, cropped to the part the robot has seen so a long corridor fills the panel instead of a thin
 * strip, in a frame of that part's shape (never so low that the buttons do not fit). It zooms and drags like the
 * other maps; "Theo robot" keeps the robot in the middle as new frames come in, until the map is dragged away. A view
 * the person chose is kept across frames, carried through metres because the picture grows and may be shrunk.
 */
export function ScanLiveMap({ session, blob, label, dimmed, showRobot }: { session: MappingSessionView; blob: Blob | null; label: string; dimmed: boolean; showRobot: boolean }) {
  const raster = useScanRaster(blob, session)
  const [held, setHeld] = useState<HeldView | null>(null)
  const [following, setFollowing] = useState(false)
  if (!raster) {
    return <div role="status" className="mx-auto flex min-h-[220px] w-full max-w-[520px] items-center justify-center gap-2 rounded-xl bg-white/60 text-[13px] text-[#475569]">
      <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />Đang tải ảnh…
    </div>
  }

  const map = { width: raster.width, height: raster.height, imageUrl: raster.imageUrl }
  const known = raster.known ?? { x: 0, y: 0, width: raster.width, height: raster.height }
  const fitted = viewOf(known)
  const robot = showRobot ? robotOn(session, raster) : null
  const robotAt = robot?.at ?? null
  const chosen = held ? carryView(held.view, held.frame, raster.frame, map) : null
  const following_ = following && robotAt !== null
  const view = following_ && chosen ? centreOn(map, chosen, robotAt) : chosen

  const changeView = (next: FittedView | null) => {
    if (!next) {
      setHeld(null)
      setFollowing(false)
      return
    }
    if (following_ && view && movedAway(view, next)) setFollowing(false)
    setHeld({ view: next, frame: raster.frame })
  }
  // Following from the whole map holds the zoomed-in view at once, so later frames (a larger map) keep the zoom.
  const toggleFollow = () => {
    if (!following_ && !held) setHeld({ view: zoomView(map, fitted, FOLLOW_ZOOM), frame: raster.frame })
    setFollowing(!following_)
  }
  const metresPerPixel = raster.frame?.metresPerPixel ?? (session.resolution && session.previewImage?.cellsPerPixel ? session.resolution * session.previewImage.cellsPerPixel : null)

  return (
    // The frame takes the scanned part's shape; a min height keeps the buttons, the screen caps a tall one.
    <div className={`relative w-full transition-opacity duration-200 motion-reduce:transition-none ${dimmed ? 'opacity-60' : ''}`}
      style={{ '--scan-map-aspect': `${known.width} / ${known.height}` } as CSSProperties}>
      <ScanPalette />
      <ZoomableMap map={map} fitted={fitted} view={view} onViewChange={changeView} role="img" label={label} fitLabel="Vừa khung"
        imageStyle={{ filter: `url(#${SCAN_PALETTE_ID})` }}
        className="h-auto max-h-[clamp(300px,100dvh-320px,680px)] min-h-[240px] border border-[#cbd5e1] bg-[#d5dee8] [aspect-ratio:var(--scan-map-aspect)]"
        tools={<button type="button" aria-label="Theo robot" title={robotAt ? 'Theo robot' : 'Chưa có vị trí robot'} aria-pressed={following_} disabled={!robotAt}
          onClick={toggleFollow} className={toolButton}><LocateFixed size={16} aria-hidden="true" /></button>}
        overlay={metresPerPixel ? place => <ScaleBar place={place} metresPerPixel={metresPerPixel} /> : undefined}>
        {drawn => robot && <g data-testid="robot-pose" role="img" aria-label="Vị trí robot">
          <RobotMark at={robot.at} heading={robot.heading} unit={drawn.unit} fresh
            length={metresPerPixel ? robotMarkLength(metresPerPixel, drawn.unit, ROBOT_MIN_LENGTH) : ROBOT_MIN_LENGTH * drawn.unit} />
        </g>}
      </ZoomableMap>
    </div>
  )
}

/** A round length in metres at the bottom left, so a zoomed corridor still reads at its real size. */
function ScaleBar({ place, metresPerPixel }: { place: (point: { u: number; v: number }) => { x: number; width: number }; metresPerPixel: number }) {
  const a = place({ u: 0, v: 0 }), b = place({ u: 1, v: 0 })
  if (!a.width) return null
  const pixelsPerMetre = (b.x - a.x) / metresPerPixel
  const metres = scaleBarMetres(pixelsPerMetre)
  if (!metres) return null
  return (
    <div aria-hidden="true" data-testid="scan-scale" className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-white/90 px-2 py-0.5 text-[11.5px] text-[#334155] tabular-nums shadow-xs">
      <span className="mb-0.5 block h-1 border-x-2 border-b-2 border-[#334155]" style={{ width: metres * pixelsPerMetre }} />
      {metres.toLocaleString('vi-VN')} m
    </div>
  )
}

/**
 * The robot's grey picture (ROS: black occupied, white free, mid grey unknown) in the page's colours: walls dark navy,
 * free floor white, unknown a light blue grey, so the scanned room stands out instead of sitting in a heavy grey box.
 * Both unknown greys robots send (128 and 205) land on the light tone; the filter works in sRGB so the table is exact.
 */
function ScanPalette() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      <filter id={SCAN_PALETTE_ID} colorInterpolationFilters="sRGB">
        <feComponentTransfer>
          <feFuncR type="table" tableValues="0.090 0.463 0.835 0.835 1" />
          <feFuncG type="table" tableValues="0.169 0.520 0.871 0.871 1" />
          <feFuncB type="table" tableValues="0.251 0.580 0.910 0.910 1" />
        </feComponentTransfer>
      </filter>
    </svg>
  )
}
