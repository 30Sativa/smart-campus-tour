import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import TechnicalPoiFileImportPage from '../../routes/technical/TechnicalPoiFileImportPage'
import TechnicalPoisPage from '../../routes/technical/TechnicalPoisPage'
import { useAuthStore } from '../../stores/auth-store'
import { useToastStore } from '../../components/ui/toast-store'

const map = { id: 'map-v1', areaKey: 'floor6', areaName: 'Tầng 6', versionNumber: 2, mapKey: 'floor6-v2' }
const robot = { id: 'robot-1', robotCode: 'amr-01', displayName: 'AMR 01', connectionStatus: 'CONNECTED', latestDeployedMapKey: 'floor6-v2', latestDeploymentPassed: true,
  readiness: { state: 'READY', reasonCode: null, reason: null, mapVersionId: 'map-v1', mapLabel: 'Tầng 6 · v2', deploymentCheckedAt: '2026-11-20T03:00:00Z', reportingOnAssignedMap: true } }
const otherRobot = { ...robot, id: 'robot-2', robotCode: 'amr-02', displayName: 'AMR 02',
  readiness: { ...robot.readiness, state: 'NOT_READY', reasonCode: 'ROBOT_MAP_NOT_ASSIGNED', reason: 'Robot amr-02 đang gán Betea · betea · phiên bản 1, không phải bản đồ này.', mapVersionId: 'map-betea' } }
let previewReadiness: unknown = { ready: true, code: null, message: null }
const okFile = { fileName: 'poi_02.yaml', fileSha256: 'a'.repeat(64), poiId: 'POI_02', name: 'POI 02', x: 29.692, y: -5.439, yaw: -0.291, verified: true, action: 'CREATE', errorCode: null, errorMessage: null }
const badFile = { ...okFile, fileName: 'poi_03.yaml', fileSha256: 'b'.repeat(64), poiId: 'POI_03', action: null, errorCode: 'FRAME_MISMATCH', errorMessage: 'Tệp dùng frame odom, phiên bản bản đồ dùng frame map.' }

const envelope = (data: unknown, status = 200) => new Response(JSON.stringify({ success: status < 300, message: 'OK', data, errors: null }), { status, headers: { 'Content-Type': 'application/json' } })
let previewFiles: unknown[] = [okFile]
let importRefusal: Response | null = null
let requests: { path: string; body?: FormData }[] = []
let importedFiles: unknown[] = [okFile]
let proposals: unknown[] = []

function renderPage() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><TechnicalPoiFileImportPage /></MemoryRouter></QueryClientProvider>)
}

async function pickEverything() {
  renderPage()
  await screen.findByRole('option', { name: 'Tầng 6 · v2' })
  fireEvent.change(screen.getByLabelText('Phiên bản bản đồ'), { target: { value: 'map-v1' } })
  await screen.findByRole('option', { name: /amr-01/ })
  fireEvent.change(screen.getByLabelText('Robot đã ghi pose'), { target: { value: 'amr-01' } })
  const input = document.getElementById('import-files') as HTMLInputElement
  fireEvent.change(input, { target: { files: [new File(['id: POI_02'], 'poi_02.yaml')] } })
}

describe('Technical POI file import', () => {
  beforeEach(() => {
    previewFiles = [okFile]
    previewReadiness = { ready: true, code: null, message: null }
    importedFiles = [{ ...okFile, proposalId: 'p-1', proposalRevisionId: 'p-1-r1' }]
    proposals = []
    importRefusal = null
    requests = []
    useToastStore.setState({ toasts: [] })
    useAuthStore.setState({ status: 'authenticated', accessToken: 'token', role: 'TechnicalStaff' } as never)
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), 'http://test.local').pathname
      requests.push({ path, body: init?.body as FormData })
      if (path === '/api/maps/versions') return envelope([{ map, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, currentlyDeployedOn: [] }])
      if (path === '/api/technical/physical-robots') return envelope([otherRobot, robot])
      if (path === '/api/technical/poi-imports/preview') return envelope({ mapVersionId: map.id, robotCode: robot.robotCode, canImport: previewFiles.every(file => !(file as typeof okFile).errorCode), files: previewFiles, robotReadiness: previewReadiness })
      if (path === '/api/technical/poi-imports') return importRefusal ?? envelope({ requestId: 'r', mapVersionId: map.id, createdProposalIds: ['p-1'], updatedProposalIds: [], files: importedFiles })
      if (path === '/api/staff/poi-proposals') return envelope(proposals)
      return envelope(null, 404)
    }))
  })
  afterEach(() => vi.unstubAllGlobals())

  // Round 2 W3: a passed check is history (ADR-0028), not proof a robot can use the map now.
  it('reads the chosen map\'s passed check as Từng kiểm tra triển khai đạt', async () => {
    renderPage()
    await screen.findByRole('option', { name: 'Tầng 6 · v2' })
    fireEvent.change(screen.getByLabelText('Phiên bản bản đồ'), { target: { value: 'map-v1' } })
    expect(await screen.findByText('Từng kiểm tra triển khai đạt')).toBeInTheDocument()
    expect(screen.queryByText('Đã kiểm tra triển khai đạt')).not.toBeInTheDocument()
  })

  it('says a passed map has no ready robot now, without the green, when no robot is ready on it (3.6)', async () => {
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'http://test.local').pathname
      if (path === '/api/maps/versions') return envelope([{ map, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, currentlyDeployedOn: [] }])
      if (path === '/api/technical/physical-robots') return envelope([otherRobot])
      return envelope(null, 404)
    })
    renderPage()
    await screen.findByRole('option', { name: /amr-02/ })
    fireEvent.change(screen.getByLabelText('Phiên bản bản đồ'), { target: { value: 'map-v1' } })
    const badge = await screen.findByText('Từng kiểm tra triển khai đạt · chưa có robot sẵn sàng')
    expect(badge.className).toMatch(/f6f8fb/)
    expect(screen.getByLabelText('Robot đã ghi pose')).toHaveValue('')
  })

  it('chooses the robot ready on the chosen version, and warns before import when another robot is chosen', async () => {
    renderPage()
    await screen.findByRole('option', { name: 'Tầng 6 · v2' })
    await waitFor(() => expect(requests.some(item => item.path === '/api/technical/physical-robots')).toBe(true))
    await screen.findByRole('option', { name: /amr-01/ })
    fireEvent.change(screen.getByLabelText('Phiên bản bản đồ'), { target: { value: 'map-v1' } })
    expect(screen.getByLabelText('Robot đã ghi pose')).toHaveValue('amr-01')
    // Round 7 (3.6): the connection status left the option; readiness on the chosen map is what matters here.
    expect(screen.getByRole('option', { name: 'AMR 01 · amr-01 · sẵn sàng trên bản đồ này' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'AMR 02 · amr-02 · chưa sẵn sàng trên bản đồ này' })).toBeInTheDocument()
    expect(screen.queryByText(/Robot chưa sẵn sàng trên bản đồ này/)).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Robot đã ghi pose'), { target: { value: 'amr-02' } })
    // Said at once, before any file is chosen (ADR-0066 robotReadiness).
    expect(screen.getByText('Robot chưa sẵn sàng trên bản đồ này: POI vẫn nhập được nhưng không được ghi Đạt, sẽ vào hàng chờ kiểm chứng.')).toBeInTheDocument()
    previewReadiness = { ready: false, code: 'ROBOT_MAP_NOT_ASSIGNED', message: 'Robot amr-02 đang gán Betea · betea · phiên bản 1, không phải bản đồ này.' }
    const input = document.getElementById('import-files') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['id: POI_02'], 'poi_02.yaml')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }))
    expect(await screen.findByText('Robot amr-02 đang gán Betea · betea · phiên bản 1, không phải bản đồ này. Các tệp sẽ vào hàng chờ kiểm chứng, không được ghi Đạt.')).toBeInTheDocument()
  })

  it('previews the server verdict, then imports with the evidence note', async () => {
    await pickEverything()
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }))

    expect(await screen.findByText('POI_02')).toBeInTheDocument()
    expect(screen.getByText('Tạo POI mới')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nhập 1 điểm' })).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Ghi chú bằng chứng'), { target: { value: 'Ghi tại Tầng 6.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Nhập 1 điểm' }))

    const result = within(await screen.findByRole('region', { name: 'Kết quả nhập POI' }))
    expect(result.getByText('POI_02')).toBeInTheDocument()
    expect(result.getByText('Đạt · Ghi pose trực tiếp trên robot')).toBeInTheDocument()
    expect(result.getByText(/Tour Staff thấy các POI này ở Quản lý POI/)).toBeInTheDocument()
    // Nothing waits for a manual check, so there is no queue to send Technical to.
    expect(result.queryByRole('link', { name: 'Mở hàng chờ kiểm chứng' })).not.toBeInTheDocument()
    const sent = requests.find(item => item.path === '/api/technical/poi-imports')!.body!
    expect(sent.get('evidenceNote')).toBe('Ghi tại Tầng 6.')
    expect(sent.get('mapVersionId')).toBe('map-v1')
    expect(sent.get('robotCode')).toBe('amr-01')
    expect(sent.get('requestId')).toBeTruthy()
    expect(sent.getAll('files')).toHaveLength(1)
  })

  it('sends Technical to the check queue when an imported file still needs a manual check', async () => {
    previewFiles = [{ ...okFile, verified: false }]
    importedFiles = [{ ...okFile, verified: false, proposalId: 'p-1', proposalRevisionId: 'p-1-r1' }]
    await pickEverything()
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }))
    await screen.findByText('POI_02')
    fireEvent.change(screen.getByLabelText('Ghi chú bằng chứng'), { target: { value: 'Ghi tại Tầng 6.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Nhập 1 điểm' }))
    const result = within(await screen.findByRole('region', { name: 'Kết quả nhập POI' }))
    expect(result.getByText('Chờ kiểm chứng')).toBeInTheDocument()
    expect(result.getByText(/1 POI chờ kiểm chứng nằm ở trang Kiểm chứng POI/)).toBeInTheDocument()
    expect(result.getByRole('link', { name: 'Mở hàng chờ kiểm chứng' })).toHaveAttribute('href', '/technical/pois')
  })

  it('lists POIs that came from pose files, with their check and their narration state (ADR-0060)', async () => {
    const revision = { id: 'r', revisionNumber: 1, mapVersionId: 'map-v1', mapKey: 'floor6-v2', name: 'POI 02', purpose: 'Nhập từ tệp', x: 1, y: 2, yaw: 0, cameraPreset: 'FRONT', isSubmitted: true, navigationStatus: 'NOT_CHECKED', verificationMethod: null }
    proposals = [
      { id: 'p-1', currentRevision: 1, rowVersion: 'x', sourcePoiId: 'POI_02', revision },
      { id: 'p-2', currentRevision: 2, rowVersion: 'x', sourcePoiId: 'POI_03', narration: { approved: { revisionNumber: 1, approvedByUserId: 'u2', approvedByName: 'Lan', approvedAt: '2026-11-15T02:00:00Z' }, draft: null }, revision: { ...revision, id: 'r2', name: 'Thư viện', navigationStatus: 'PASS', verificationMethod: 'POSE_CAPTURE' } },
      { id: 'p-3', currentRevision: 1, rowVersion: 'x', sourcePoiId: null, revision: { ...revision, id: 'r3', name: 'Tạo tay' } },
    ]
    renderPage()
    const list = within(await screen.findByRole('region', { name: 'POI đã nhập từ file' }))
    const rows = await list.findAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(rows[1]).toHaveTextContent('POI_02')
    expect(rows[1]).toHaveTextContent('Tầng 6 · v2')
    expect(rows[1]).toHaveTextContent('Chờ kiểm chứng')
    expect(rows[1]).toHaveTextContent('Chưa có')
    expect(rows[2]).toHaveTextContent('Đạt · Ghi pose trực tiếp trên robot')
    expect(rows[2]).toHaveTextContent('Đã duyệt')
    expect(list.queryByText('Tạo tay')).not.toBeInTheDocument()
  })

  it('shows each file error and keeps Nhập off', async () => {
    previewFiles = [okFile, badFile]
    await pickEverything()
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }))

    expect(await screen.findByText(badFile.errorMessage)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Ghi chú bằng chứng'), { target: { value: 'Ghi chú' } })
    expect(screen.getByRole('button', { name: 'Nhập 2 điểm' })).toBeDisabled()
  })

  it('refreshes the preview when the server refuses the import', async () => {
    importRefusal = envelope(null, 409)
    await pickEverything()
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }))
    await screen.findByText('POI_02')
    previewFiles = [badFile]
    fireEvent.change(screen.getByLabelText('Ghi chú bằng chứng'), { target: { value: 'Ghi chú' } })
    fireEvent.click(screen.getByRole('button', { name: 'Nhập 1 điểm' }))

    expect(await screen.findByText(badFile.errorMessage)).toBeInTheDocument()
    await waitFor(() => expect(requests.filter(item => item.path === '/api/technical/poi-imports/preview')).toHaveLength(2))
  })

  it('shows a pose-capture result without inventing observations', async () => {
    const revision = { id: 'rev-1', revisionNumber: 1, mapVersionId: 'map-v1', mapKey: 'floor6-v2', name: 'POI 02', purpose: 'Nhập từ tệp', description: null, x: 1, y: 1, yaw: 0, cameraPreset: 'FRONT', createdAt: '2026-11-01T00:00:00Z', isSubmitted: true, submittedAt: '2026-11-01T00:00:00Z', navigationStatus: 'PASS', verificationSourceRevisionId: 'rev-1', verificationMethod: 'POSE_CAPTURE' }
    const record = { id: 'check-1', proposalId: 'p-1', proposalRevisionId: 'rev-1', revisionNumber: 1, mapVersionId: 'map-v1', mapKey: 'floor6-v2', robotCode: 'amr-01', resultCode: 'PASS', reached: null, stopped: null, localizationPassed: null, cameraPresetConfirmed: null, reason: null, evidenceNote: 'Ghi tại Tầng 6.', checkedByUserId: 'u', checkedAt: '2026-11-01T00:00:00Z', verificationMethod: 'POSE_CAPTURE', sourceFileSha256: 'c'.repeat(64) }
    const realFetch = vi.mocked(fetch).getMockImplementation()!
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), 'http://test.local').pathname
      if (path === '/api/technical/poi-verifications') return envelope([])
      if (path === '/api/staff/poi-proposals') return envelope([{ id: 'p-1', currentRevision: 1, rowVersion: 'AAAAAAAAAAA=', revision, sourcePoiId: 'POI_02' }])
      if (path === '/api/staff/poi-proposals/p-1/history') return envelope({ proposalId: 'p-1', revisions: [revision], verificationRecords: [record] })
      return realFetch(input, init)
    }))
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><TechnicalPoisPage /></MemoryRouter></QueryClientProvider>)

    fireEvent.click(await screen.findByRole('button', { name: /Đã đạt: 1/ }))
    expect(await screen.findByText('Ghi pose trực tiếp trên robot')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Xem kết quả' }))

    expect(await screen.findByText(/Không có quan sát tới nơi/)).toBeInTheDocument()
    expect(screen.getByText(/SHA-256 c{64}/)).toBeInTheDocument()
    expect(screen.queryByText(/Chưa đạt:/)).not.toBeInTheDocument()
  })

  it('drops the old verdict once the selection changes', async () => {
    await pickEverything()
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }))
    await screen.findByText('POI_02')

    fireEvent.change(document.getElementById('import-files') as HTMLInputElement, { target: { files: [new File(['x'], 'other.yaml')] } })

    expect(screen.queryByText('POI_02')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Nhập \d+ điểm$/ })).not.toBeInTheDocument()
  })
})
