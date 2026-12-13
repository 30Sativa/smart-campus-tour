import { afterEach, describe, expect, it, vi } from 'vitest'
import { unzlibSync } from 'fflate'
import { getStudentTourMap, grayPngDataUrl } from './scan-map'
import { mapResponse, pgmBytes, SCAN_MAP } from './scan-map-test-support'

const decode = (dataUrl: string) => Uint8Array.from(atob(dataUrl.slice('data:image/png;base64,'.length)), c => c.charCodeAt(0))

/** The PNG chunks as [type, data]. */
function chunks(png: Uint8Array) {
  const view = new DataView(png.buffer)
  const out: [string, Uint8Array][] = []
  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at)
    out.push([String.fromCharCode(...png.subarray(at + 4, at + 8)), png.subarray(at + 8, at + 8 + length)])
    at += 12 + length
  }
  return out
}

describe('grayPngDataUrl (ADR-0099)', () => {
  it('makes an 8-bit grayscale PNG of the rows, each behind a no-filter byte', () => {
    const png = decode(grayPngDataUrl(3, 2, Uint8Array.from([0, 128, 255, 10, 20, 30])))
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const parts = chunks(png)
    expect(parts.map(([type]) => type)).toEqual(['IHDR', 'IDAT', 'IEND'])
    const header = new DataView(parts[0][1].buffer, parts[0][1].byteOffset)
    expect([header.getUint32(0), header.getUint32(4), parts[0][1][8], parts[0][1][9]]).toEqual([3, 2, 8, 0])
    expect([...unzlibSync(parts[1][1])]).toEqual([0, 0, 128, 255, 0, 10, 20, 30])
  })
})

describe('getStudentTourMap (ADR-0099)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads the image with the map settings of /view: occupied black, free white', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => mapResponse()))
    const raster = await getStudentTourMap('t 1', SCAN_MAP)
    expect(raster).toMatchObject({ width: 20, height: 10, resolution: 0.1, origin: [0, 0, 0] })
    const [, idat] = chunks(decode(raster.imageUrl))[1]
    const rows = unzlibSync(idat)
    expect(rows[1]).toBe(0) // the wall along the top row
    expect(rows[21 + 1]).toBe(255) // free floor on the next row
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0] as unknown as [string, RequestInit]
    expect(new URL(url, 'http://test.invalid').pathname).toBe('/api/student/tours/t%201/map')
    expect(init.credentials).toBe('include')
  })

  it('refuses an image whose size is not the one /view announced', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => mapResponse(pgmBytes(20, 9))))
    await expect(getStudentTourMap('t', SCAN_MAP)).rejects.toThrow('không khớp kích thước')
  })
})
