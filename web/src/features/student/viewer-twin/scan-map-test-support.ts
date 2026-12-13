import { readScanMap, type ScanMapMeta } from './scan-map'

/** A 20 x 10 scanned map at 0.1 m per pixel, origin at its bottom-left corner: (x, y) metres -> (10x, 10 - 10y) pixels. */
export const SCAN_MAP_FIELD = {
  width: 20, height: 10, resolution: 0.1, originX: 0, originY: 0, originYaw: 0, negate: false,
  occupiedThreshold: 0.65, freeThreshold: 0.196, sha256: 'ab'.repeat(32),
}
export const SCAN_MAP: ScanMapMeta = readScanMap(SCAN_MAP_FIELD)!

/** A binary (P5) PGM of the given size: free white, with a black wall along the top row. */
export function pgmBytes(width = SCAN_MAP.width, height = SCAN_MAP.height): ArrayBuffer {
  const header = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`)
  const out = new Uint8Array(header.length + width * height)
  out.set(header)
  out.fill(254, header.length)
  out.fill(0, header.length, header.length + width)
  return out.buffer
}

/** The `GET map` answer: the raw image, as the server sends it. */
export function mapResponse(bytes: ArrayBuffer = pgmBytes()) {
  return new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/x-portable-graymap' } })
}
