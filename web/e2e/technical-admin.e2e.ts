import { expect, test } from '@playwright/test'
import { capturePage } from './support/capture'
import { ACCOUNTS, at, mockApi, ok } from './support/mock-api'
import { robots, technicalHandlers } from './fixtures/technical'
import { adminHandlers } from './fixtures/admin'
import { MAP_ID, mapVersion } from './fixtures/map'
import type { MapVersionItem } from '../src/features/technical/api/technical'

// ADR-0095 update 2026-12-10: the one who pressed "Chạy tới điểm" confirms on site with one photo. The signed-in
// Technical account is `ACCOUNTS.TechnicalStaff`; a run started by anyone else only says who to wait for.
const SIGNED_IN_TECHNICAL = ACCOUNTS.TechnicalStaff.userId

function poiCheckRun(overrides: Record<string, unknown> = {}) {
  return {
    id: 'run-1',
    poiRevisionId: 'r-1',
    proposalId: 'p-1',
    mapVersionId: MAP_ID,
    physicalRobotId: 'robot-1',
    robotCode: 'AMR-01',
    robotDisplayName: 'Robot số 1',
    robotCommandId: 'cmd-1',
    startedByUserId: SIGNED_IN_TECHNICAL,
    startedByName: 'Kỹ thuật E2E',
    startedAt: at(-2),
    status: 'Arrived',
    arrivedX: 8.1,
    arrivedY: 4.05,
    arrivedYawDeg: 90,
    distanceErrorM: 0.11,
    yawErrorDeg: 3,
    failureCode: null,
    failureMessage: null,
    cameraConfirmedAt: null,
    cameraConfirmedByUserId: null,
    cameraNote: null,
    photoRef: null,
    result: null,
    finishedAt: null,
    ...overrides,
  }
}

function poiCheckRunsView(runs: unknown[]) {
  return {
    poiRevisionId: 'r-1',
    canStart: true,
    blockerCode: null,
    blockerMessage: null,
    mapAreaName: 'Campus Hồ Chí Minh',
    mapVersionNumber: 2,
    readyRobotId: 'robot-1',
    readyRobotCode: 'AMR-01',
    readyRobotDisplayName: 'Robot số 1',
    runs,
  }
}

test('technical: POI check panel asks the starter for an on-site photo before Xác nhận', async ({ page }) => {
  await mockApi(page, 'TechnicalStaff', [
    {
      method: 'GET',
      path: /^\/api\/technical\/poi-revisions\/r-1\/check-runs$/,
      reply: { json: ok(poiCheckRunsView([poiCheckRun()])) },
    },
    ...technicalHandlers(),
  ])
  await page.goto('/technical/pois')
  await expect(page.getByRole('heading', { level: 1, name: 'POI' })).toBeVisible()
  await capturePage(page, 'technical', 'poi-queue', { title: 'POI', technical: true })

  const panel = page.getByRole('region', { name: /^Kiểm chứng / })
  await expect(panel).toBeVisible()
  const block = panel.getByRole('region', { name: 'Xác nhận tại chỗ' })
  await expect(block.getByText('Đã tới · lệch 0,11 m', { exact: true })).toBeVisible()
  await expect(block.getByText('Chụp ảnh tại chỗ')).toBeVisible()
  await expect(block.getByRole('button', { name: 'Xác nhận' }), 'Xác nhận waits for the on-site photo').toBeDisabled()
  await expect(block.getByRole('button', { name: 'Không đạt' })).toBeEnabled()
  await capturePage(page, 'technical', 'poi-verify-form', { title: 'POI', technical: true })
})

test('technical: POI check confirmation while running, arrived as the starter and arrived as another account', async ({ page }) => {
  let run = poiCheckRun({ status: 'Running', arrivedX: null, arrivedY: null, arrivedYawDeg: null, distanceErrorM: null, yawErrorDeg: null })
  await mockApi(page, 'TechnicalStaff', [
    {
      method: 'GET',
      path: /^\/api\/technical\/poi-revisions\/r-1\/check-runs$/,
      reply: () => ({ json: ok(poiCheckRunsView([run])) }),
    },
    ...technicalHandlers(),
  ])
  await page.goto('/technical/pois')
  const panel = page.getByRole('region', { name: /^Kiểm chứng / })
  const block = panel.getByRole('region', { name: 'Xác nhận tại chỗ' })
  await expect(block).toContainText('Hiện khi robot đã tới · người xác nhận: Kỹ thuật E2E')
  await expect(block).toHaveAttribute('aria-disabled', 'true')
  await capturePage(page, 'technical', 'poi-check-running', { title: 'POI', technical: true })

  run = poiCheckRun({ distanceErrorM: 0.12, yawErrorDeg: 37 })
  await page.reload()
  await expect(block.getByText('Đã tới · lệch 0,12 m', { exact: true })).toBeVisible()
  await expect(block.getByRole('button', { name: 'Xác nhận' })).toBeDisabled()
  await expect(block.getByRole('button', { name: 'Không đạt' })).toBeEnabled()
  await expect(panel.getByText(/37°/)).toHaveCount(0)
  await capturePage(page, 'technical', 'poi-check-arrived-starter', { title: 'POI', technical: true })

  run = poiCheckRun({ distanceErrorM: 0.12, yawErrorDeg: 37, startedByUserId: 'tech-other', startedByName: 'Trần Kỹ Thuật' })
  await page.reload()
  await expect(block).toContainText('Chờ Trần Kỹ Thuật xác nhận tại chỗ')
  await expect(block.getByRole('button', { name: 'Xác nhận' })).toHaveCount(0)
  await expect(block.getByText('Chụp ảnh tại chỗ')).toHaveCount(0)
  await capturePage(page, 'technical', 'poi-check-arrived-other', { title: 'POI', technical: true })
})

// One-way map assignment (#615): the POI check no longer opens a robot picker; its link goes to the Robot page. When a
// robot runs another map of the same area name, the link opens that robot's map step with the POI's map chosen.
test('technical: assigning a robot from the POI check opens the robot setup with the POI map, and closing cleans the URL', async ({ page }) => {
  const OLD_MAP_ID = '7a7a7a7a-0000-4000-8000-000000000000'
  const olderVersion = { ...mapVersion, map: { ...mapVersion.map, id: OLD_MAP_ID, versionNumber: 1, mapKey: 'campus-hcm-v1', uploadedAt: at(-60 * 24 * 60) } }
  const onOlderVersion = robots.map(robot => ({ ...robot, assignedMapVersionId: OLD_MAP_ID, assignedVersionNumber: 1, assignedMapKey: 'campus-hcm-v1', isDispatchEnabled: false,
    readiness: { ...robot.readiness, state: 'NOT_SET_UP', reasonCode: 'ROBOT_MAP_NOT_ASSIGNED', reason: 'Robot AMR-01 đang dùng bản đồ khác.', mapVersionId: OLD_MAP_ID, mapLabel: 'Campus Hồ Chí Minh · v1', deploymentCheckedAt: null, reportingOnAssignedMap: false } }))
  await mockApi(page, 'TechnicalStaff', [
    {
      method: 'GET',
      path: /^\/api\/technical\/poi-revisions\/([^/]+)\/check-runs$/,
      reply: (_route, url) => ({
        json: ok({
          poiRevisionId: url.pathname.split('/').at(-2) ?? 'r-1',
          canStart: false,
          blockerCode: 'NO_READY_ROBOT',
          blockerMessage: 'Chưa có robot sẵn sàng trên Campus Hồ Chí Minh · v2.',
          mapAreaName: 'Campus Hồ Chí Minh',
          mapVersionNumber: 2,
          readyRobotId: 'robot-1',
          readyRobotCode: 'AMR-01',
          readyRobotDisplayName: 'Robot số 1',
          runs: [],
        }),
      }),
    },
    { method: 'GET', path: /^\/api\/technical\/physical-robots(\?|$)/, reply: { json: ok(onOlderVersion) } },
    { method: 'GET', path: '/api/maps/versions', reply: { json: ok([{ ...mapVersion, runningRobot: null, currentlyDeployedOn: [] }, { ...olderVersion, runningRobot: null, currentlyDeployedOn: [] }]) } },
    { method: 'GET', path: '/api/technical/map-areas', reply: { json: ok([{ areaKey: 'campus-hcm', displayName: 'Campus Hồ Chí Minh' }]) } },
    ...technicalHandlers(),
  ])
  await page.goto('/technical/pois')
  await page.getByRole('link', { name: 'Mở trang Robot' }).click()

  // Round 3 W2: the robot page also carries the POI to come back to.
  await expect(page).toHaveURL(new RegExp(`/technical/robots\\?robot=robot-1&map=${MAP_ID}&returnTo=%2Ftechnical%2Fpois%3Fpoi%3D[^&]+$`))
  await expect(page.getByRole('note', { name: 'Quay lại' })).toContainText('Quay lại POI')
  const assignment = page.getByRole('dialog', { name: 'Bản đồ của AMR-01' })
  // The version list is a select now; the POI's map version is the chosen one, and it reads as its version number.
  await expect(assignment.getByRole('combobox', { name: 'Phiên bản bản đồ' })).toHaveValue(MAP_ID)
  await expect(assignment.getByRole('option', { name: /^Phiên bản 2/ })).toHaveAttribute('value', MAP_ID)
  await capturePage(page, 'technical', 'assign-from-poi-check', { title: 'Robot', technical: true })

  // W4: once the linked dialogs close, a reload must not reopen the map step.
  await assignment.getByRole('button', { name: 'Đóng' }).last().click()
  await expect(page).toHaveURL(/\/technical\/robots$/)
  await page.reload()
  await expect(page.getByRole('dialog', { name: 'Bản đồ của AMR-01' })).toHaveCount(0)
})

test('technical: the robot deactivation confirmation stays above the scrollable robot dialog', async ({ page }) => {
  const api = await mockApi(page, 'TechnicalStaff', [
    { path: '/api/technical/physical-robots/robot-1/affected-tours', reply: { json: ok([]) } },
    ...technicalHandlers(),
  ])
  await page.goto('/technical/robots?robot=robot-1')
  const robot = page.getByRole('dialog', { name: 'Robot số 1' })
  await robot.getByRole('tab', { name: /Vận hành/ }).click()
  const deactivate = robot.getByRole('button', { name: 'Ngừng sử dụng', exact: true })
  const confirmation = page.getByRole('dialog', { name: 'Ngừng sử dụng AMR-01?' })

  for (const viewport of [{ width: 1088, height: 760 }, { width: 375, height: 640 }]) {
    await page.setViewportSize(viewport)
    await deactivate.click()
    await expect(confirmation.getByRole('heading')).toBeInViewport({ ratio: 1 })
    await expect(confirmation.getByRole('textbox', { name: /Lý do ngừng sử dụng/ })).toBeInViewport({ ratio: 1 })
    await expect(confirmation.getByRole('button', { name: 'Ngừng sử dụng' })).toBeDisabled()
    await expect(robot.getByRole('dialog')).toHaveCount(0)
    await page.screenshot({ path: `e2e-results/screenshots/technical-robot-deactivate-${viewport.width}.png`, animations: 'disabled' })
    await confirmation.getByRole('button', { name: 'Quay lại' }).click()
    await expect(confirmation).toHaveCount(0)
    await expect(deactivate).toBeFocused()
  }
  expect(api.requests).not.toContain('POST /api/technical/physical-robots/robot-1/deactivate')
})

test('admin: audit log has no "Thao tác khác"', async ({ page }) => {
  await mockApi(page, 'Admin', adminHandlers())
  await page.goto('/admin/audit-logs')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText('Nguyễn Minh Anh').first()).toBeVisible()
  await expect(page.getByText('Thao tác khác')).toHaveCount(0)
  await capturePage(page, 'admin', 'audit-log', { title: 'Nhật ký hệ thống' })
})

test('admin: reset password dialog', async ({ page }) => {
  await mockApi(page, 'Admin', adminHandlers())
  await page.goto('/admin/accounts')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await capturePage(page, 'admin', 'accounts', { title: 'Tài khoản' })
  await page.getByRole('button', { name: 'Sửa tài khoản staff.e2e' }).locator('visible=true').first().click()
  await page.getByRole('button', { name: 'Đặt lại mật khẩu' }).click()
  await expect(page.getByRole('dialog').filter({ hasText: 'Đặt lại mật khẩu?' })).toBeVisible()
  await capturePage(page, 'admin', 'reset-password', { title: 'Tài khoản' })
})

test('technical: map management splits in-use and retired versions, and retiring names what blocks it', async ({ page }) => {
  const floor = (id: string, areaKey: string, versionNumber: number, overrides: Partial<MapVersionItem['map']> = {}): MapVersionItem => ({
    ...mapVersion,
    // Only the Campus version is held by Robot số 1; the floors are not on any robot.
    runningRobot: null,
    currentlyDeployedOn: [],
    map: { ...mapVersion.map, id, areaKey, areaName: 'Tầng 6', versionNumber, mapKey: `${areaKey}-v${versionNumber}`, status: 'ACTIVE', rowVersion: 'YWN0aXZl', ...overrides },
  })
  const maps = [
    { ...mapVersion, map: { ...mapVersion.map, status: 'ACTIVE' as const, rowVersion: 'YWN0aXZl' } },
    floor('floor-a-2', 'toa-a-tang-6', 2),
    floor('floor-b-1', 'toa-b-tang-6', 1),
    floor('floor-a-1', 'toa-a-tang-6', 1, { status: 'RETIRED', retiredAt: at(-3 * 24 * 60), retiredByName: 'Đỗ Kỹ Thuật', retirementReason: 'Quét lại sau khi sửa vách ngăn' }),
  ]
  await mockApi(page, 'TechnicalStaff', [
    { method: 'GET', path: '/api/maps/versions', reply: { json: ok(maps) } },
    // ADR-0097: the Campus area has data; the Tòa B area has none, so only it offers "Xóa khu vực".
    { method: 'GET', path: '/api/technical/map-areas', reply: { json: ok([
      { areaKey: mapVersion.map.areaKey, displayName: mapVersion.map.areaName, activeVersionCount: 1, canDelete: false },
      { areaKey: 'toa-a-tang-6', displayName: 'Tầng 6', activeVersionCount: 1, canDelete: false },
      { areaKey: 'toa-b-tang-6', displayName: 'Tầng 6', activeVersionCount: 1, canDelete: true },
    ]) } },
    { method: 'GET', path: `/api/technical/map-versions/${MAP_ID}/retirement-impact`, reply: { json: ok({
      mapVersionId: MAP_ID,
      routes: [{ routeId: 'route-1', name: 'Tuyến tham quan chính', isActive: true }],
      assignedRobots: [{ robotId: 'robot-1', robotCode: 'AMR-01' }],
      pendingPois: [{ proposalId: 'p-1', name: 'Thư viện', revisionNumber: 1 }],
      pendingRoutes: [],
      upcomingTours: [{ tourId: 'tour-1', name: 'Tour sáng thứ Hai', scheduledStartAt: at(3 * 24 * 60), state: 'SCHEDULED' }],
    }) } },
    ...technicalHandlers(),
  ])
  await page.goto('/technical/maps')
  await expect(page.getByRole('heading', { level: 1, name: 'Bản đồ' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Đang dùng' })).toHaveAttribute('aria-pressed', 'true')
  await capturePage(page, 'technical', 'maps-in-use', { title: 'Bản đồ', technical: true })

  await page.getByRole('button', { name: 'Xem chi tiết Campus Hồ Chí Minh · v2' }).click()
  await page.getByRole('button', { name: 'Ngừng phiên bản v2' }).click()
  const dialog = page.getByRole('dialog', { name: 'Ngừng sử dụng Campus Hồ Chí Minh · v2?' })
  await expect(dialog.getByRole('link', { name: 'AMR-01' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Ngừng sử dụng' })).toBeDisabled()
  await capturePage(page, 'technical', 'map-retire-blocked', { title: 'Bản đồ', technical: true })
  await dialog.getByRole('button', { name: 'Quay lại' }).click()

  // ADR-0097: an area a robot holds names that robot instead of offering the delete; an unused one offers a typed-key delete.
  await page.getByRole('button', { name: 'Xem chi tiết Campus Hồ Chí Minh · v2' }).click()
  await expect(page.getByRole('region', { name: 'Thao tác với khu vực' })).toContainText('Robot số 1 đang giữ bản đồ của khu vực này. Gỡ gán trước khi ngừng sử dụng hoặc xóa khu vực.')
  await capturePage(page, 'technical', 'map-area-has-data', { title: 'Bản đồ', technical: true })
  await page.getByRole('button', { name: 'Đóng', exact: true }).click()
  await page.getByRole('button', { name: 'Xem chi tiết Tầng 6 · toa-b-tang-6 · v1' }).click()
  await page.getByRole('button', { name: 'Xóa khu vực' }).click()
  const remove = page.getByRole('dialog', { name: 'Xóa khu vực Tầng 6 · toa-b-tang-6?' })
  await expect(remove.getByRole('button', { name: 'Xóa khu vực' })).toBeDisabled()
  await remove.getByLabel(/Gõ mã khu vực/).fill('toa-b-tang-6')
  await expect(remove.getByRole('button', { name: 'Xóa khu vực' })).toBeEnabled()
  await capturePage(page, 'technical', 'map-area-delete', { title: 'Bản đồ', technical: true })
  await remove.getByRole('button', { name: 'Quay lại' }).click()

  await page.getByRole('button', { name: 'Ngừng sử dụng (1)' }).click()
  await expect(page.getByRole('region', { name: 'Khu vực ngừng sử dụng' })).toContainText('Quét lại sau khi sửa vách ngăn')
  await capturePage(page, 'technical', 'maps-retired', { title: 'Bản đồ', technical: true })
})

test('technical: overview charts summarise connection, readiness, queues and per-robot load', async ({ page }) => {
  const fleet = [
    robots[0],
    { ...robots[0], id: 'robot-2', robotCode: 'AMR-02', displayName: 'Robot số 2', connectionStatus: 'DISCONNECTED',
      readiness: { ...robots[0].readiness, state: 'NOT_READY' as const, reasonCode: 'ROBOT_NOT_CONNECTED', reason: 'Robot AMR-02 đang ngoại tuyến.' } },
    { ...robots[0], id: 'robot-3', robotCode: 'AMR-03', displayName: 'Robot số 3', assignedMapVersionId: null, assignedMapKey: null,
      readiness: { ...robots[0].readiness, state: 'NOT_SET_UP' as const, reasonCode: 'ROBOT_MAP_NOT_ASSIGNED', reason: 'Robot AMR-03 chưa được gán bản đồ.', mapVersionId: null, mapLabel: null } },
  ]
  const summary = (id: string, robotCode: string, displayName: string, overrides: Record<string, unknown>) => ({
    id, robotCode, displayName, connectionStatus: 'CONNECTED', syncFresh: true, lastSeenAt: at(0), batteryPercent: 76, assignedMapKey: 'campus-hcm', assignedFrameId: 'map',
    latestDeployedMapKey: 'campus-hcm', latestDeployedFrameId: 'map', latestDeploymentPassed: true, contextMismatch: false, localized: true, motionReady: true,
    needsInspection: false, currentTourId: null, currentTourName: null, currentTourState: null, rowVersion: 'rv', hasDiagnostics: true, diagnosticsFresh: true,
    cpuPercent: 42, cpuTemperatureCelsius: 58, lidarStatus: 'OK', imuStatus: 'OK', ...overrides,
  })
  const dashboard = {
    collectedAt: at(0),
    kpis: { totalRobots: 3, connectedRobots: 2, awaitingDataRobots: 0, disconnectedRobots: 1, unconfirmedRobots: 0, wrongMapRobots: 0,
      heldForInspectionCount: 1, pendingPoiVerificationsCount: 5, pendingRouteTestsCount: 2, routeRerunsCount: 1, activeMapVersionsCount: 2 },
    actionItems: [
      { type: 'ROBOT_OFFLINE', severity: 'DANGER', title: 'AMR-02 mất kết nối', description: 'Không nhận được đồng bộ từ robot.', targetId: 'robot-2', linkUrl: '/technical/monitoring?robot=AMR-02' },
      { type: 'ROUTE_RERUN', severity: 'WARNING', title: '1 tuyến cần chạy lại', description: 'Cần ghi lần chạy mới.', targetId: null, linkUrl: '/technical/route-tests' },
      { type: 'POI_QUEUE', severity: 'INFO', title: '5 POI đang chờ kiểm chứng kỹ thuật', description: 'Có đề xuất POI mới.', targetId: null, linkUrl: '/technical/pois' },
    ],
    robots: [
      summary('robot-1', 'AMR-01', 'Robot số 1', {}),
      summary('robot-2', 'AMR-02', 'Robot số 2', { connectionStatus: 'DISCONNECTED', syncFresh: false, lastSeenAt: at(-90), batteryPercent: 18, diagnosticsFresh: false, cpuPercent: 12 }),
      summary('robot-3', 'AMR-03', 'Robot số 3', { assignedMapKey: null, batteryPercent: 14, cpuPercent: 91, cpuTemperatureCelsius: 77, needsInspection: true }),
    ],
  }
  await mockApi(page, 'TechnicalStaff', [
    { method: 'GET', path: /^\/api\/technical\/dashboard(\?|$)/, reply: { json: ok(dashboard) } },
    { method: 'GET', path: /^\/api\/technical\/physical-robots(\?|$)/, reply: { json: ok(fleet) } },
    ...technicalHandlers(),
  ])
  await page.goto('/technical')
  await expect(page.getByRole('heading', { level: 1, name: 'Tổng quan' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Sẵn sàng: 1, Chưa sẵn sàng: 1, Chưa thiết lập: 1' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'POI chờ kiểm chứng: 5' })).toBeVisible()
  await capturePage(page, 'technical', 'overview-charts', { title: 'Tổng quan', technical: true })
})

test('technical: the robot list keeps each name on one line and the readiness chip short', async ({ page }) => {
  const fleet = [
    robots[0],
    { ...robots[0], id: 'robot-3', robotCode: 'AMR-03', displayName: 'Robot vỏ xanh tầng trệt', assignedMapVersionId: null, assignedMapKey: null,
      readiness: { ...robots[0].readiness, state: 'NOT_SET_UP' as const, reasonCode: 'ROBOT_MAP_NOT_ASSIGNED', reason: 'Robot AMR-03 chưa được gán bản đồ.', mapVersionId: null, mapLabel: null } },
  ]
  await mockApi(page, 'TechnicalStaff', [
    { method: 'GET', path: /^\/api\/technical\/physical-robots(\?|$)/, reply: { json: ok(fleet) } },
    ...technicalHandlers(),
  ])
  await page.goto('/technical/robots')
  const row = page.getByRole('row').filter({ hasText: 'AMR-03' })
  await expect(row).toBeVisible()
  await expect(row.getByText('Chưa thiết lập', { exact: true })).toBeVisible()
  await capturePage(page, 'technical', 'robots-list', { title: 'Robot', technical: true })
})


test('technical: map status tiles filter areas and POI map versions use a compact dropdown', async ({ page }) => {
  await mockApi(page, 'TechnicalStaff', technicalHandlers())
  await page.setViewportSize({ width: 1366, height: 850 })
  await page.goto('/technical/maps')
  const status = page.getByRole('group', { name: 'Tình trạng bản đồ' })
  await expect(status).toBeVisible()
  await expect(status.getByRole('button')).toHaveCount(4)
  const ready = status.getByRole('button', { name: /^Có robot sẵn sàng:/ })
  await ready.click()
  await expect(ready).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('list', { name: 'Các khu vực', exact: true })).toContainText('Campus Hồ Chí Minh')
  await page.screenshot({ path: 'e2e-results/technical-map-status-tiles.png' })
  await page.goto('/technical/pois')
  const maps = page.getByRole('combobox', { name: 'Bản đồ có POI' })
  await expect(maps).toBeVisible()
  await expect(maps.getByRole('option').first()).toContainText('v2')
  await page.screenshot({ path: 'e2e-results/technical-poi-map-dropdown.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(maps).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: 'e2e-results/technical-poi-map-dropdown-phone.png' })
})
