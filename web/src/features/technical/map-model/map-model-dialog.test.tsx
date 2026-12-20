import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TechnicalMapsPage from '../../../routes/technical/TechnicalMapsPage'
import { useAuthStore } from '../../../stores/auth-store'
import { useToastStore } from '../../../components/ui/toast-store'
import type { MapVersion, MapVersionItem, MapVersionModel } from '../api/technical'
import { MapModelDialog } from './MapModelDialog'

// ADR-0100: "Mô hình 3D" of a map version. No WebGL here: the preview is never opened, and Cloudinary is replaced.

const upload = vi.hoisted(() => ({ calls: [] as Array<{ url: string; fields: Record<string, string>; name: string }> }))
vi.mock('../../../api/cloudinary-upload', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/cloudinary-upload')>()),
  uploadToCloudinary: async (url: string, fields: Record<string, string>, file: File, _what: string, onProgress: (percent: number) => void) => {
    upload.calls.push({ url, fields, name: file.name })
    onProgress(100)
  },
}))
vi.mock('./MapModelPreview', () => ({
  default: ({ source, fit, showScan, drag }: { source: { url?: string }; fit: { theta: number; scale: number; x0: number; y0: number; z0: number }; showScan: boolean;
    drag?: { pivot: { x: number; y: number }; onChange: (fit: unknown) => void } | null }) =>
    <div data-testid="model-preview" data-url={source.url} data-x0={fit.x0} data-y0={fit.y0} data-z0={fit.z0} data-theta={fit.theta} data-scale={fit.scale}
      data-scan={String(showScan)} data-drag={drag ? `${drag.pivot.x},${drag.pivot.y}` : ''}>
      {/* Stands in for a mouse drag on the canvas: moves the scan 2 m along x. */}
      {drag && <button type="button" onClick={() => drag.onChange({ ...fit, x0: fit.x0 + 2, medianResidualMeters: null, maxResidualMeters: null })}>drag</button>}
    </div>,
}))
// The decoded scan: '#' wall, '.' free. Kept as one stable object, as the real hook keeps its result between renders.
const raster = vi.hoisted(() => ({ map: null as unknown, error: null as string | null, retry: () => {} }))
vi.mock('../../administration/pois/map/use-map-raster', () => ({ useMapRaster: () => raster }))
function scanOf(rows: string[]) {
  const height = rows.length, width = rows[0].length
  const pixels = new Uint8ClampedArray(width * height * 4)
  rows.forEach((row, r) => [...row].forEach((cell, c) => {
    const value = cell === '#' ? 0 : 255
    pixels.set([value, value, value, 255], (r * width + c) * 4)
  }))
  return { width, height, resolution: 0.05, origin: [0, 0, 0], pixels }
}

const mapVersion = (versionNumber: number): MapVersion => ({
  id: `tang-6-${versionNumber}`, areaKey: 'tang-6', areaName: 'Tầng 6', versionNumber, mapKey: `tang-6-v${versionNumber}`,
  packageFileName: `tang-6-v${versionNumber}.zip`, packageSha256: 'a'.repeat(64), imageFileName: 'map.pgm',
  imageWidth: 100, imageHeight: 80, resolution: 0.05, originX: 0, originY: 0, originYaw: 0, negate: false,
  occupiedThreshold: 0.65, freeThreshold: 0.2, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-10-27T10:00:00Z',
  status: 'ACTIVE', retiredAt: null, retiredByName: null, retirementReason: null, rowVersion: 'YWN0aXZl',
})
const model = (versionNumber: number, overrides: Partial<MapVersionModel> = {}): MapVersionModel => ({
  id: `model-${versionNumber}`, mapVersionId: `tang-6-${versionNumber}`, url: `https://res.cloudinary.com/demo/raw/upload/v1/tang-6-v${versionNumber}.glb`,
  sha256: 'b'.repeat(64), sizeBytes: 2_500_000, fitMethod: 'IDENTITY', theta: 0, scale: 1, x0: 0, y0: 0, landmarks: null,
  medianResidualMeters: null, maxResidualMeters: null, uploadedAt: '2026-11-01T03:00:00Z', ...overrides,
})
const item = (versionNumber: number, withModel: MapVersionModel | null = null): MapVersionItem => ({
  map: mapVersion(versionNumber), latestDeployment: null, technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false,
  preparationBlockReasonCode: 'TECHNICAL_CHECK_PENDING', preparationBlockReason: 'Chưa có kết quả kiểm tra.', preparationEvidence: null,
  currentlyDeployedOn: [], model: withModel,
} as unknown as MapVersionItem)

const envelope = (data: unknown, status = 200, message = 'OK', errors: unknown = null) =>
  new Response(JSON.stringify({ success: status < 400, message, data, errors }), { status, headers: { 'Content-Type': 'application/json' } })

/** A minimal self-contained binary glTF. */
function glbFile(name: string, json: object = { asset: { version: '2.0' } }) {
  let text = JSON.stringify(json)
  while (text.length % 4) text += ' '
  const body = new TextEncoder().encode(text)
  const bytes = new Uint8Array(20 + body.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, bytes.length, true)
  view.setUint32(12, body.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  bytes.set(body, 20)
  return new File([bytes], name, { type: 'model/gltf-binary' })
}

let maps: MapVersionItem[] = []
let requests: Array<{ url: URL; init?: RequestInit }> = []
const ticket = { uploadUrl: 'https://api.cloudinary.com/v1_1/demo/raw/upload', fields: { signature: 'sig' },
  storedUrl: 'https://res.cloudinary.com/demo/raw/upload/v2/tang-6-v2.glb', maxBytes: 10 * 1024 * 1024, budgetBytes: 4 * 1024 * 1024 }

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
const showDialog = (target: MapVersionItem, versions: MapVersionItem[] = [target]) => {
  const onClose = vi.fn()
  render(<QueryClientProvider client={client()}><MemoryRouter><MapModelDialog item={target} versions={versions} onClose={onClose} /></MemoryRouter></QueryClientProvider>)
  return { onClose, dialog: screen.getByRole('dialog', { name: 'Mô hình 3D' }) }
}
const bodyOf = (path: string, method: string) => {
  const request = requests.find(r => r.url.pathname === path && r.init?.method === method)
  return request ? JSON.parse(String(request.init?.body)) : undefined
}

describe('Map version 3D model', () => {
  beforeEach(() => {
    requests = []
    upload.calls = []
    maps = [item(2), item(1)]
    Object.assign(raster, { map: null, error: null })
    useToastStore.setState({ toasts: [] })
    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost')
      requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return envelope(maps)
      if (url.pathname.endsWith('/model-upload')) return envelope(ticket)
      if (url.pathname.endsWith('/model') && init?.method === 'POST') {
        const json = JSON.parse(String(init.body))
        return envelope(model(2, { url: json.modelUrl, fitMethod: json.fitMethod, landmarks: json.landmarks }))
      }
      if (url.pathname.endsWith('/model') && init?.method === 'DELETE') return envelope({ mapVersionId: 'tang-6-2', removed: true })
      return envelope([])
    }))
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('opens from the version detail of Map Management', async () => {
    render(<QueryClientProvider client={client()}><MemoryRouter><TechnicalMapsPage /></MemoryRouter></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết Tầng 6 · v2' }))
    const detail = screen.getByRole('dialog', { name: 'Tầng 6 · v2' })
    expect(detail).toHaveTextContent('Mô hình 3DChưa có')
    fireEvent.click(within(detail).getByRole('button', { name: 'Thêm mô hình 3D' }))
    const dialog = await screen.findByRole('dialog', { name: 'Mô hình 3D' })
    expect(dialog).toHaveTextContent('Tầng 6 · phiên bản 2')
    expect(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' })).toBeDisabled()
  })

  it('uploads a picked .glb once to Cloudinary and saves its address, checksum and a 1:1 fit', async () => {
    const { onClose, dialog } = showDialog(item(2))
    fireEvent.change(within(dialog).getByLabelText('Tệp mô hình .glb'), { target: { files: [glbFile('tang6.glb')] } })
    await within(dialog).findByText('tang6.glb')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(upload.calls).toEqual([{ url: ticket.uploadUrl, fields: ticket.fields, name: 'tang6.glb' }])
    const saved = bodyOf('/api/technical/map-versions/tang-6-2/model', 'POST')
    expect(saved).toMatchObject({ modelUrl: ticket.storedUrl, fitMethod: 'IDENTITY', landmarks: null, sizeBytes: glbFile('tang6.glb').size, z0: 0 })
    expect(saved.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(saved.requestId).toMatch(/^[0-9a-f-]{36}$/)
    expect(useToastStore.getState().toasts.map(toast => toast.title)).toContain('Đã lưu mô hình 3D')
  })

  it('builds a model from the scan, previews it on the scan frame and saves it like a picked file (ADR-0103)', async () => {
    raster.map = scanOf(['######', '#....#', '#....#', '######'])
    const { onClose, dialog } = showDialog(item(2))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo từ bản quét' }))
    expect(await within(dialog).findByText('Mô hình tạo từ bản quét', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(dialog).toHaveTextContent(/tường cao 1,2 m · \d+ đoạn tường thẳng · \d+ khối tường · \d+ khối bàn ghế · bỏ 0 ô nhiễu/)
    expect(dialog).toHaveTextContent('không có cửa kính hay đồ đạc')
    expect(await within(dialog).findByTestId('model-preview')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(upload.calls).toEqual([{ url: ticket.uploadUrl, fields: ticket.fields, name: 'tang-6-v2-tu-ban-quet.glb' }])
    expect(bodyOf('/api/technical/map-versions/tang-6-2/model', 'POST')).toMatchObject({ modelUrl: ticket.storedUrl, fitMethod: 'IDENTITY', landmarks: null })
  })

  it('lets the built model be downloaded to finish in a 3D tool', async () => {
    raster.map = scanOf(['######', '#....#', '#....#', '######'])
    const createObjectURL = vi.fn(() => 'blob:mo-hinh'), revokeObjectURL = vi.fn()
    const saved = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL }
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const { dialog } = showDialog(item(2))
    expect(within(dialog).queryByRole('button', { name: 'Tải về .glb' })).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo từ bản quét' }))
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Tải về .glb' }, { timeout: 5000 }))
    expect((createObjectURL.mock.calls[0] as unknown as [File])[0].name).toBe('tang-6-v2-tu-ban-quet.glb')
    expect(click).toHaveBeenCalled()
    click.mockRestore()
    Object.assign(URL, saved)
  })

  it('says why no model was built from a scan without walls, or from a scan that did not load', async () => {
    raster.map = scanOf(['...', '...'])
    const { dialog } = showDialog(item(2))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo từ bản quét' }))
    expect(await within(dialog).findByText('Bản quét không có tường nào để dựng mô hình 3D.', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' })).toBeDisabled()
    Object.assign(raster, { map: null, error: 'Không tải được bản quét.' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo từ bản quét' }))
    expect(await within(dialog).findByText('Không tải được bản quét.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Tạo từ bản quét' })).toBeEnabled()
  })

  it('names what is wrong with a file and does not send it', async () => {
    const { dialog } = showDialog(item(2))
    fireEvent.change(within(dialog).getByLabelText('Tệp mô hình .glb'), { target: { files: [glbFile('nha.glb', { asset: { version: '2.0' }, images: [{ uri: 'tuong.png' }] })] } })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('tham chiếu file ngoài')
    expect(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' })).toBeDisabled()
    expect(requests.some(r => r.url.pathname.endsWith('/model-upload'))).toBe(false)
  })

  it('offers no landmark fit: a new model is saved as built on the scan', async () => {
    const { onClose, dialog } = showDialog(item(2))
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument()
    expect(within(dialog).queryByText(/điểm mốc/)).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('Tệp mô hình .glb'), { target: { files: [glbFile('tang6.glb')] } })
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Lưu mô hình 3D' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(bodyOf('/api/technical/map-versions/tang-6-2/model', 'POST')).toMatchObject({ fitMethod: 'IDENTITY', landmarks: null })
  })

  it('keeps the fit of a model saved earlier with landmarks', async () => {
    const landmarks = [{ mapX: 0, mapY: 0, modelX: 5, modelZ: -2 }, { mapX: 10, mapY: 0, modelX: 15, modelZ: -2 }, { mapX: 0, mapY: 6, modelX: 5, modelZ: -8 }]
    const { onClose, dialog } = showDialog(item(2, model(2, { fitMethod: 'LANDMARKS', x0: 5, y0: 2, landmarks })))
    expect(dialog).toHaveTextContent('được đặt lên bản quét bằng điểm mốc')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xem trước trên bản quét' }))
    expect(await within(dialog).findByTestId('model-preview')).toHaveAttribute('data-x0', '5')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(bodyOf('/api/technical/map-versions/tang-6-2/model', 'POST')).toMatchObject({ modelUrl: model(2).url, fitMethod: 'LANDMARKS', landmarks })
  })

  it('turns, moves and scales the scan on a new model by hand and saves it as generated landmark pairs', async () => {
    // A 1 m x 0.5 m scan from the map origin: turning keeps its middle (0.5, 0.25) in place.
    raster.map = scanOf(['.'.repeat(20), ...Array(9).fill('.'.repeat(20))])
    const { onClose, dialog } = showDialog(item(2))
    fireEvent.change(within(dialog).getByLabelText('Tệp mô hình .glb'), { target: { files: [glbFile('tang6.glb')] } })
    await within(dialog).findByText('tang6.glb')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xem trước trên bản quét' }))
    const preview = await within(dialog).findByTestId('model-preview')
    const panel = within(dialog).getByRole('group', { name: 'Căn chỉnh bản quét trên mô hình' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Xoay trái 90 độ' }))
    expect(within(panel).getByLabelText('Xoay (độ)')).toHaveValue(90)
    expect(Number(preview.dataset.theta)).toBeCloseTo(Math.PI / 2)
    expect(Number(preview.dataset.x0)).toBeCloseTo(0.75)
    expect(Number(preview.dataset.y0)).toBeCloseTo(-0.25)
    fireEvent.change(within(panel).getByLabelText('Dời X (m)'), { target: { value: '3' } })
    expect(preview).toHaveAttribute('data-x0', '3')
    fireEvent.change(within(panel).getByLabelText('Tỉ lệ'), { target: { value: '5' } })
    expect(preview).toHaveAttribute('data-scale', '2')
    fireEvent.change(within(panel).getByLabelText('Tỉ lệ'), { target: { value: '1' } })
    expect(panel).toHaveTextContent('Đã chỉnh tay, chưa lưu')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const saved = bodyOf('/api/technical/map-versions/tang-6-2/model', 'POST')
    expect(saved.fitMethod).toBe('LANDMARKS')
    expect(saved.landmarks).toEqual([
      { mapX: 0, mapY: 0, modelX: 3, modelZ: 0.25 }, { mapX: 10, mapY: 0, modelX: 3, modelZ: -9.75 },
      { mapX: 10, mapY: 10, modelX: -7, modelZ: -9.75 }, { mapX: 0, mapY: 10, modelX: -7, modelZ: 0.25 },
    ])
  })

  it('drags the scan by mouse on the preview only while "Kéo bản quét" is on, and saves where it was left', async () => {
    raster.map = scanOf(['.'.repeat(20), ...Array(9).fill('.'.repeat(20))])
    const { onClose, dialog } = showDialog(item(2))
    fireEvent.change(within(dialog).getByLabelText('Tệp mô hình .glb'), { target: { files: [glbFile('tang6.glb')] } })
    await within(dialog).findByText('tang6.glb')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xem trước trên bản quét' }))
    const preview = await within(dialog).findByTestId('model-preview')
    expect(preview).toHaveAttribute('data-drag', '')
    const toggle = within(dialog).getByRole('button', { name: 'Kéo bản quét' })
    fireEvent.click(toggle)
    expect(within(dialog).getByRole('button', { name: 'Xong kéo bản quét' })).toHaveAttribute('aria-pressed', 'true')
    expect(dialog).toHaveTextContent('giữ Shift khi kéo để xoay')
    // Turning by drag keeps the middle of the scan in place, as the buttons do.
    expect(preview).toHaveAttribute('data-drag', '0.5,0.25')
    fireEvent.click(within(preview).getByRole('button', { name: 'drag' }))
    expect(preview).toHaveAttribute('data-x0', '2')
    expect(within(dialog).getByLabelText('Dời X (m)')).toHaveValue(2)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xong kéo bản quét' }))
    expect(preview).toHaveAttribute('data-drag', '')
    // Hiding the scan leaves nothing to drag.
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Hiện bản quét 2D' }))
    expect(within(dialog).queryByRole('button', { name: 'Kéo bản quét' })).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(bodyOf('/api/technical/map-versions/tang-6-2/model', 'POST')).toMatchObject({ fitMethod: 'LANDMARKS' })
  })

  it('saves a 1:1 fit again after the hand alignment is undone', async () => {
    const { onClose, dialog } = showDialog(item(2))
    fireEvent.change(within(dialog).getByLabelText('Tệp mô hình .glb'), { target: { files: [glbFile('tang6.glb')] } })
    await within(dialog).findByText('tang6.glb')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xem trước trên bản quét' }))
    const preview = await within(dialog).findByTestId('model-preview')
    const panel = within(dialog).getByRole('group', { name: 'Căn chỉnh bản quét trên mô hình' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Xoay phải 1 độ' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Xoay trái 1 độ' }))
    expect(within(panel).getByLabelText('Xoay (độ)')).toHaveValue(0)
    fireEvent.change(within(panel).getByLabelText('Dời Y (m)'), { target: { value: '-1.5' } })
    expect(preview).toHaveAttribute('data-y0', '-1.5')
    fireEvent.click(within(panel).getByRole('button', { name: 'Đặt lại' }))
    expect(preview).toHaveAttribute('data-y0', '0')
    expect(within(panel).queryByRole('button', { name: 'Đặt lại' })).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(bodyOf('/api/technical/map-versions/tang-6-2/model', 'POST')).toMatchObject({ fitMethod: 'IDENTITY', landmarks: null })
  })

  it('lifts the scan with "Dời Z", reopens at the saved height, undoes to it and saves the new one', async () => {
    const { onClose, dialog } = showDialog(item(2, model(2, { z0: 1.5 })))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xem trước trên bản quét' }))
    const preview = await within(dialog).findByTestId('model-preview')
    const panel = within(dialog).getByRole('group', { name: 'Căn chỉnh bản quét trên mô hình' })
    expect(within(panel).getByLabelText('Dời Z (m)')).toHaveValue(1.5)
    expect(preview).toHaveAttribute('data-z0', '1.5')
    expect(panel).not.toHaveTextContent('Đã chỉnh tay')
    fireEvent.change(within(panel).getByLabelText('Dời Z (m)'), { target: { value: '3' } })
    expect(preview).toHaveAttribute('data-z0', '3')
    expect(panel).toHaveTextContent('Đã chỉnh tay, chưa lưu')
    fireEvent.click(within(panel).getByRole('button', { name: 'Đặt lại' }))
    expect(within(panel).getByLabelText('Dời Z (m)')).toHaveValue(1.5)
    fireEvent.change(within(panel).getByLabelText('Dời Z (m)'), { target: { value: '80' } })
    expect(within(panel).getByLabelText('Dời Z (m)')).toHaveValue(50) // the server's ±50 m
    fireEvent.change(within(panel).getByLabelText('Dời Z (m)'), { target: { value: '-0.4' } })
    // Turning keeps the height.
    fireEvent.click(within(panel).getByRole('button', { name: 'Xoay trái 1 độ' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Xoay phải 1 độ' }))
    expect(preview).toHaveAttribute('data-z0', '-0.4')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(bodyOf('/api/technical/map-versions/tang-6-2/model', 'POST')).toMatchObject({ fitMethod: 'IDENTITY', landmarks: null, z0: -0.4 })
  })

  it('keeps measured landmark pairs when only the height changes', async () => {
    const landmarks = [{ mapX: 0, mapY: 0, modelX: 5, modelZ: -2 }, { mapX: 10, mapY: 0, modelX: 15, modelZ: -2 }, { mapX: 0, mapY: 6, modelX: 5, modelZ: -8 }]
    const { onClose, dialog } = showDialog(item(2, model(2, { fitMethod: 'LANDMARKS', x0: 5, y0: 2, landmarks })))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xem trước trên bản quét' }))
    const panel = within(dialog).getByRole('group', { name: 'Căn chỉnh bản quét trên mô hình' })
    expect(within(panel).getByLabelText('Dời Z (m)')).toHaveValue(0)
    fireEvent.change(within(panel).getByLabelText('Dời Z (m)'), { target: { value: '2.25' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(bodyOf('/api/technical/map-versions/tang-6-2/model', 'POST')).toMatchObject({ fitMethod: 'LANDMARKS', landmarks, z0: 2.25 })
  })

  it('names a model aligned by hand as such, without a residual', async () => {
    const landmarks = [{ mapX: 0, mapY: 0, modelX: 3, modelZ: 0 }, { mapX: 10, mapY: 0, modelX: 13, modelZ: 0 },
      { mapX: 10, mapY: 10, modelX: 13, modelZ: -10 }, { mapX: 0, mapY: 10, modelX: 3, modelZ: -10 }]
    const saved = model(2, { fitMethod: 'LANDMARKS', x0: 3, landmarks, maxResidualMeters: 0 })
    const { dialog } = showDialog(item(2, saved))
    expect(dialog).toHaveTextContent('được căn chỉnh tay trên bản quét')
    maps = [item(2, saved), item(1)]
    render(<QueryClientProvider client={client()}><MemoryRouter><TechnicalMapsPage /></MemoryRouter></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết Tầng 6 · v2' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Tầng 6 · v2' })).getByRole('button', { name: 'Xem 3D' }))
    const view = await screen.findByRole('dialog', { name: 'Xem mô hình 3D' })
    expect(view).toHaveTextContent('căn chỉnh tay')
    expect(view).not.toHaveTextContent('sai lệch')
  })

  it('offers the model of another version of the area and warns to check it on the new scan', async () => {
    const { onClose, dialog } = showDialog(item(2), [item(2), item(1, model(1))])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dùng lại mô hình của phiên bản 1' }))
    expect(dialog).toHaveTextContent('Mô hình của phiên bản 1')
    expect(dialog).toHaveTextContent('kiểm lại bản quét trên mô hình')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu mô hình 3D' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(bodyOf('/api/technical/map-versions/tang-6-2/model', 'POST')).toMatchObject({ modelUrl: model(1).url, fitMethod: 'IDENTITY' })
  })

  it('shows a saved model on its own, with the saved fit, and can switch to editing it', async () => {
    maps = [item(2, model(2, { fitMethod: 'LANDMARKS', x0: 5, maxResidualMeters: 0.04 })), item(1)]
    render(<QueryClientProvider client={client()}><MemoryRouter><TechnicalMapsPage /></MemoryRouter></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết Tầng 6 · v2' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Tầng 6 · v2' })).getByRole('button', { name: 'Xem 3D' }))
    const view = await screen.findByRole('dialog', { name: 'Xem mô hình 3D' })
    expect(view).toHaveTextContent('Tầng 6 · phiên bản 2')
    expect(view).toHaveTextContent('khớp bằng điểm mốc · sai lệch lớn nhất 0.04 m')
    const preview = await within(view).findByTestId('model-preview')
    expect(preview).toHaveAttribute('data-url', model(2).url)
    expect(preview).toHaveAttribute('data-x0', '5')
    expect(preview).toHaveAttribute('data-scan', 'false')
    fireEvent.click(within(view).getByRole('checkbox', { name: 'Hiện bản quét 2D' }))
    expect(preview).toHaveAttribute('data-scan', 'true')
    expect(within(view).queryByRole('button', { name: 'Lưu mô hình 3D' })).not.toBeInTheDocument()
    fireEvent.click(within(view).getByRole('button', { name: 'Sửa mô hình 3D' }))
    expect(await screen.findByRole('dialog', { name: 'Mô hình 3D' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Xem mô hình 3D' })).not.toBeInTheDocument()
  })

  it('offers no 3D view for a version without a model', async () => {
    render(<QueryClientProvider client={client()}><MemoryRouter><TechnicalMapsPage /></MemoryRouter></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết Tầng 6 · v2' }))
    expect(within(screen.getByRole('dialog', { name: 'Tầng 6 · v2' })).queryByRole('button', { name: 'Xem 3D' })).not.toBeInTheDocument()
  })

  it('removes the model after a confirmation', async () => {
    const { onClose, dialog } = showDialog(item(2, model(2)))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Gỡ mô hình 3D' }))
    const confirm = within(dialog).getByRole('group', { name: 'Xác nhận gỡ mô hình' })
    expect(confirm).toHaveTextContent('Gỡ mô hình khỏi phiên bản này?')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Gỡ' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(requests.some(r => r.url.pathname === '/api/technical/map-versions/tang-6-2/model' && r.init?.method === 'DELETE')).toBe(true)
  })
})
