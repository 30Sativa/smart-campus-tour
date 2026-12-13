/**
 * ADR-0099: the Viewer 2D map is the robot's own scanned SLAM map of the route's map version. `/view` says how to read
 * it (`map`), `GET map` serves the image only (a PGM), and the browser turns it into a picture once per package.
 */
import { useQuery } from '@tanstack/react-query'
import { zlibSync } from 'fflate'
import { apiClient } from '../../../api/client'
import type { GridGeometry } from '../../administration/pois/map/occupancy-grid'
import { parseMapPgm } from '../../administration/pois/map/versioned-package'

/** The `map` field of `/view`: the ROS map-server settings of the scanned map and the package's SHA-256. */
export type ScanMapMeta = {
  width: number
  height: number
  resolution: number
  origin: [number, number, number]
  negate: boolean
  occupiedThreshold: number
  freeThreshold: number
  sha256: string
}

/** The scanned map ready to draw: its geometry and a picture of it. */
export type ScanMapRaster = GridGeometry & { imageUrl: string }

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const fraction = (value: unknown): value is number => finite(value) && value >= 0 && value <= 1

/** The `map` field read tolerantly: anything incomplete is no map, so the page never draws a map it cannot place. */
export function readScanMap(raw: unknown): ScanMapMeta | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const { width, height, resolution, originX, originY, originYaw, negate, occupiedThreshold, freeThreshold, sha256 } = value
  if (!Number.isSafeInteger(width) || (width as number) <= 0 || !Number.isSafeInteger(height) || (height as number) <= 0) return null
  if (!finite(resolution) || resolution <= 0 || !finite(originX) || !finite(originY) || !finite(originYaw)) return null
  if (typeof negate !== 'boolean' || !fraction(occupiedThreshold) || !fraction(freeThreshold) || freeThreshold >= occupiedThreshold) return null
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256)) return null
  return { width: width as number, height: height as number, resolution, origin: [originX, originY, originYaw], negate,
    occupiedThreshold, freeThreshold, sha256: sha256.toLowerCase() }
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes: Uint8Array) {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/**
 * An 8-bit grayscale PNG as a data URL. Built here rather than on a canvas, so it needs no drawing surface; a data URL
 * lives in the query cache as plain text, so no screen owns an object URL to revoke.
 */
export function grayPngDataUrl(width: number, height: number, gray: Uint8Array): string {
  const rows = new Uint8Array((width + 1) * height)
  for (let row = 0; row < height; row++) rows.set(gray.subarray(row * width, (row + 1) * width), row * (width + 1) + 1)
  const header = new Uint8Array(13)
  const headerView = new DataView(header.buffer)
  headerView.setUint32(0, width)
  headerView.setUint32(4, height)
  header.set([8, 0, 0, 0, 0], 8)
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlibSync(rows)), chunk('IEND', new Uint8Array())]
  let binary = ''
  for (const part of parts) for (let i = 0; i < part.length; i += 0x8000) binary += String.fromCharCode(...part.subarray(i, i + 0x8000))
  return `data:image/png;base64,${btoa(binary)}`
}

/** ADR-0099: downloads the Tour's scanned map (same cookie session as the view) and makes the picture of it. */
export async function getStudentTourMap(tourId: string, meta: ScanMapMeta, signal?: AbortSignal): Promise<ScanMapRaster> {
  const bytes = await apiClient<ArrayBuffer>(`/api/student/tours/${encodeURIComponent(tourId)}/map`,
    { credentials: 'include', auth: false, signal, responseType: 'arrayBuffer' })
  const raster = parseMapPgm(new Uint8Array(bytes), meta)
  if (raster.width !== meta.width || raster.height !== meta.height) throw new Error('Ảnh bản đồ không khớp kích thước máy chủ báo.')
  const gray = new Uint8Array(raster.width * raster.height)
  for (let i = 0; i < gray.length; i++) gray[i] = raster.pixels[i * 4]
  return { width: raster.width, height: raster.height, resolution: meta.resolution, origin: meta.origin,
    imageUrl: grayPngDataUrl(raster.width, raster.height, gray) }
}

export type ScanMapState = { raster: ScanMapRaster | null; loading: boolean; failed: boolean; retry: () => void }

/**
 * The scanned map of the Tour, or nothing while `/view` names none. A package never changes after upload, so one
 * download serves the Tour for as long as its SHA-256 stays the same; the server marks it immutable too.
 */
export function useScanMap(tourId: string, meta: ScanMapMeta | null | undefined): ScanMapState {
  const query = useQuery({
    queryKey: ['student-tour-map', tourId, meta?.sha256 ?? null],
    queryFn: ({ signal }) => getStudentTourMap(tourId, meta!, signal),
    enabled: Boolean(meta),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
  })
  return { raster: query.data ?? null, loading: Boolean(meta) && query.isPending, failed: query.isError, retry: () => void query.refetch() }
}

/** ADR-0099: the robot is drawn on the scanned map only when it reports the very map the route runs on. */
export function robotOnRouteMap<T extends { mapKey: string }>(position: T | null | undefined, routeMapKey: string | null | undefined): T | null {
  return position && routeMapKey && position.mapKey === routeMapKey ? position : null
}
