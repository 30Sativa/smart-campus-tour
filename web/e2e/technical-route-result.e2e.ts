import { expect, test } from '@playwright/test'
import { capturePage } from './support/capture'
import { at, mockApi, ok, paged, type Handler } from './support/mock-api'
import { technicalHandlers } from './fixtures/technical'
import { route as baseRoute } from './fixtures/staff'
import type { RouteRobotTestLegView, RouteRobotTestRunView } from '../src/features/technical/api/route-tests'

/** The robot route test of a revision (schema v1.34): nothing to start on a PASS revision, nothing driven yet. */
const robotRuns = (revisionId: string, extra: Record<string, unknown> = {}) => ({
  routeRevisionId: revisionId, canStart: false, blockerCode: 'ROUTE_ALREADY_PASSED', blockerMessage: null, unverifiedPois: [],
  readyRobotId: 'robot-1', readyRobotCode: 'AMR-01', readyRobotDisplayName: 'Robot số 1', mapAreaName: 'Campus Hồ Chí Minh', mapVersionNumber: 2, runs: [], ...extra,
})
const robotTestHandlers = (runs: (revisionId: string) => unknown): Handler[] => [
  { path: /^\/api\/technical\/route-revisions\/[^/]+\/test-runs$/, reply: (_route, url) => ({ json: ok(runs(url.pathname.split('/')[4])) }) },
  { path: /^\/api\/technical\/route-revisions\/[^/]+\/leg-evidence$/, reply: (_route, url) => ({ json: ok({ routeRevisionId: url.pathname.split('/')[4], legs: [] }) }) },
]

// A voting route with three runs: the result opens in the page as a summary strip and three columns, not a long dialog.
const runs = [
  { ...baseRoute.testRuns[0], id: 'run-1', resultCode: 'PASS', evidenceNote: 'Đi Sảnh chính, Thư viện, Khu thực hành.', checkedAt: at(-3 * 24 * 60),
    traversedStopIds: ['stop-1', 'stop-2', 'stop-3'] },
  { ...baseRoute.testRuns[0], id: 'run-2', resultCode: 'FAIL', allStopsReached: false, failureReason: 'Robot lệch hướng ở cửa Thư viện.',
    evidenceNote: 'Dừng ở hành lang tầng 1.', checkedAt: at(-2 * 24 * 60) },
  { ...baseRoute.testRuns[0], id: 'run-3', resultCode: 'PASS', evidenceNote: 'Đi Sảnh chính, Khu thực hành, Thư viện.', checkedAt: at(-24 * 60),
    traversedStopIds: ['stop-1', 'stop-3', 'stop-2'] },
]
const route = {
  ...baseRoute, viewerChoosesNextStop: true, verificationStatus: 'PASS', effectiveTestRunId: 'run-3', testRuns: runs,
  legCoverage: { requiredCount: 7, coveredCount: 7, missingLegs: [] },
}

test('technical: a route result fits one screen and picks a run from its history', async ({ page }) => {
  await mockApi(page, 'TechnicalStaff', [
    { path: /^\/api\/technical\/route-verifications\/participants/, reply: { json: ok([{ userId: baseRoute.testRuns[0].participatingStaffUserId, fullName: 'Lan Staff', username: 'lan' }]) } },
    { path: `/api/routes/${route.routeId}/revisions`, reply: { json: ok(route) } },
    { path: /^\/api\/routes\?/, reply: { json: paged([route]) } },
    ...robotTestHandlers(revisionId => robotRuns(revisionId)),
    ...technicalHandlers(),
  ])
  await page.goto(`/technical/route-tests?route=${route.revisionId}`)
  const view = page.getByRole('region', { name: `Kết quả ${route.name}` })
  await expect(view).toBeVisible()
  await expect(view.getByText('Đã đi 7/7 chặng')).toBeVisible()
  await expect(view.getByRole('region', { name: 'Chi tiết lần chạy' })).toContainText('Đi Sảnh chính, Khu thực hành, Thư viện.')

  await page.setViewportSize({ width: 1366, height: 768 })
  // The three columns sit side by side, so the page ends close to one 768px screen instead of stacking them.
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  expect(height, 'result view height at 1366×768').toBeLessThanOrEqual(1000)

  // A passed route reads as a result sheet: the verdict in words, the journey the robot drove, then the runs as a table.
  await expect(view.getByText('Tuyến đã chạy thử đạt')).toBeVisible()
  const journey = view.getByRole('region', { name: 'Hành trình robot đã chạy' })
  await expect(journey.getByText('Bắt đầu')).toBeVisible()
  await expect(journey.getByText('Kết thúc')).toBeVisible()

  await view.getByRole('table', { name: 'Lần chạy đã ghi' }).locator('tr', { hasText: 'Không đạt' }).getByRole('button').click()
  await expect(view.getByRole('region', { name: 'Chi tiết lần chạy' })).toContainText('Robot lệch hướng ở cửa Thư viện.')
  await capturePage(page, 'technical', 'route-result', { title: 'Chạy thử tuyến', technical: true })
})

// The list says what each route needs and who ran it last; a waiting route opens in the page, where the robot run shows each leg.
test('technical: opens a route, starts a robot run and shows the measured result', async ({ page }) => {
  const waiting = { ...route, routeId: 'route-w', revisionId: 'rev-w', name: 'Khuôn viên phía Đông', verificationStatus: 'LEGS_INCOMPLETE', effectiveTestRunId: null,
    testRuns: [{ ...runs[0], id: 'run-w', routeRevisionId: 'rev-w', checkedAt: at(-90), checkedByName: 'Lê Hoàng Kỹ' }],
    legCoverage: { requiredCount: 7, coveredCount: 5, missingLegs: [
      { fromStopId: 'stop-3', fromName: 'Khu thực hành', toStopId: 'stop-2', toName: 'Thư viện' },
      { fromStopId: 'stop-2', fromName: 'Thư viện', toStopId: null, toName: '' },
    ] } }
  const fresh = { ...baseRoute, routeId: 'route-n', revisionId: 'rev-n', name: 'Tham quan khu A', verificationStatus: 'NOT_TESTED', effectiveTestRunId: null, testRuns: [] }
  const failed = { ...baseRoute, routeId: 'route-f', revisionId: 'rev-f', name: 'Khu thể thao', verificationStatus: 'FAIL', effectiveTestRunId: 'run-f',
    testRuns: [{ ...runs[1], id: 'run-f', routeRevisionId: 'rev-f', checkedByName: 'Trần Minh' }] }
  // The robot left from where it stood, reached S, Sảnh chính and Thư viện, and is driving to Khu thực hành.
  const leg = (legIndex: number, fromNode: string, toNode: string, fromName: string, toName: string, status: RouteRobotTestLegView['status'], distanceErrorM: number | null, isApproach = false): RouteRobotTestLegView =>
    ({ legIndex, fromNode, toNode, fromName, toName, isApproach, status, distanceErrorM, failureCode: null, startedAt: at(-10 + legIndex), finishedAt: status === 'Arrived' ? at(-9 + legIndex) : null })
  const running: RouteRobotTestRunView = {
    id: 'run-e2e', routeRevisionId: 'rev-w', mapVersionId: route.mapVersionId, robotId: 'robot-1', robotCode: 'AMR-01', robotDisplayName: 'Robot số 1',
    startedByUserId: 'e2e-technical', startedByName: 'Đỗ Kỹ Thuật', startedAt: at(-10), status: 'Running', currentLegIndex: 3, legCount: 5,
    failureCode: null, failureMessage: null, abortReason: null, finishedAt: null, passedRouteTestRunId: null, failedStops: [],
    legs: [
      leg(0, 'CURRENT', 'S', 'Vị trí hiện tại', 'Điểm xuất phát', 'Arrived', 0.41, true),
      leg(1, 'S', 'poi-r1', 'Điểm xuất phát', 'Sảnh chính', 'Arrived', 0.12),
      leg(2, 'poi-r1', 'poi-r2', 'Sảnh chính', 'Thư viện', 'Arrived', 0.28),
      leg(3, 'poi-r2', 'poi-r3', 'Thư viện', 'Khu thực hành', 'Running', null),
      leg(4, 'poi-r3', 'S', 'Khu thực hành', 'Điểm xuất phát', 'Pending', null),
    ],
  }
  const finished: RouteRobotTestRunView = {
    ...running, status: 'Passed', currentLegIndex: 4, finishedAt: at(0), passedRouteTestRunId: 'run-w-result',
    legs: running.legs.map(leg => ({ ...leg, status: 'Arrived', distanceErrorM: leg.distanceErrorM ?? 0.24, finishedAt: leg.finishedAt ?? at(0) })),
  }
  let activeRun: RouteRobotTestRunView | null = null
  await mockApi(page, 'TechnicalStaff', [
    { path: '/api/technical/route-verifications/queue', reply: { json: ok([waiting, fresh]) } },
    { path: /^\/api\/technical\/route-verifications\/participants/, reply: { json: ok([{ userId: baseRoute.testRuns[0].participatingStaffUserId, fullName: 'Lan Staff', username: 'lan' }]) } },
    { path: /^\/api\/routes\?/, reply: { json: paged([route, failed]) } },
    { path: '/api/routes/route-w/revisions', reply: () => ({ json: ok(activeRun?.status === 'Passed' ? {
      ...waiting, verificationStatus: 'PASS', effectiveTestRunId: 'run-w-result',
      testRuns: [{ ...runs[0], id: 'run-w-result', routeRevisionId: 'rev-w', checkedAt: finished.finishedAt, verificationMethod: 'ROBOT_RUN' }, ...waiting.testRuns],
    } : waiting) }) },
    { method: 'POST', path: '/api/technical/route-revisions/rev-w/test-runs', reply: () => {
      activeRun = running
      return { json: ok(activeRun) }
    } },
    { path: '/api/technical/route-test-runs/run-e2e', reply: () => ({ json: ok(activeRun) }) },
    // Where the robot says it is: between Thư viện and Khu thực hành, the stop it is driving to.
    { path: /^\/api\/technical\/robots\/[^/]+\/diagnostics$/, reply: { json: ok({
      robotCode: 'AMR-01', displayName: 'Robot số 1', connectionStatus: 'CONNECTED', assignedMapKey: 'campus-hcm', assignedFrameId: 'map',
      assignedAreaName: 'Campus Hồ Chí Minh', assignedVersionNumber: 2, latestDeployedMapKey: 'campus-hcm', latestDeployedFrameId: 'map',
      latestDeploymentPassed: true, needsInspection: false, currentTourName: null, currentTourState: null, lastSeenAt: at(0),
      telemetryFresh: true, pose: { x: 10.5, y: 3.2, yaw: -0.3, capturedAt: at(0) }, batteryPercent: 82, operationalStatus: 'NORMAL',
      localized: true, motionReady: true, faultCode: null, lastDiagnosticsReceivedAt: at(0), diagnosticsFresh: true,
      miniPc: null, ros2: null, sensors: null,
      // The robot's own Nav2 plan to Khu thực hành (14, 2), around the obstacle instead of straight at it (ADR-0082).
      plannedPath: { capturedAt: at(0), points: [{ x: 10.5, y: 3.2 }, { x: 12.2, y: 3.4 }, { x: 13.4, y: 2.6 }, { x: 14, y: 2 }] },
      plannedPathAgeSeconds: 0.6, plannedPathFresh: true,
    }) } },
    ...robotTestHandlers(revisionId => revisionId === 'rev-w' && activeRun
      ? robotRuns(revisionId, { canStart: false, blockerCode: activeRun.status === 'Passed' ? 'ROUTE_ALREADY_PASSED' : 'ROBOT_BUSY', runs: [activeRun] })
      : robotRuns(revisionId, { canStart: true, blockerCode: null })),
    ...technicalHandlers(),
  ])
  await page.goto('/technical/route-tests')
  // The page opens on the passed routes; the waiting ones are one click away.
  await page.getByRole('button', { name: /^Chờ chạy thử:/ }).click()
  const list = page.getByRole('region', { name: 'Danh sách kiểm chứng tuyến' })
  // The Kết quả column keeps the count short; the legs still to drive are in its title.
  const legs = list.getByText('5/7 chặng', { exact: true })
  await expect(legs).toBeVisible()
  await expect(legs).toHaveAttribute('title', 'Còn thiếu 2 chặng: Khu thực hành → Thư viện, Thư viện → Điểm kết thúc')
  await expect(list.getByText('Lê Hoàng Kỹ')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Không đạt: 1' })).toContainText('Gần nhất: Khu thể thao')
  await capturePage(page, 'technical', 'route-list', {
    title: 'Chạy thử tuyến', technical: true,
    ready: async page => {
      const filters = page.getByRole('region', { name: 'Lọc tuyến theo kết quả chạy thử' })
      await expect(filters.getByRole('button')).toHaveCount(4)
      expect((await filters.boundingBox())?.height).toBeLessThan(84)
    },
  })

  await list.getByRole('button', { name: 'Chạy thử Khuôn viên phía Đông' }).click()
  const robot = page.getByRole('region', { name: 'Chạy thử bằng robot' })
  const preparation = robot.getByRole('region', { name: 'Chuẩn bị chạy thử' })
  await expect(preparation.getByText('Robot số 1 (AMR-01)')).toBeVisible()
  await expect(preparation.getByRole('button', { name: 'Chạy thử tuyến' })).toBeEnabled()
  await capturePage(page, 'technical', 'route-test-ready', { title: 'Chạy thử tuyến', technical: true })
  await preparation.getByRole('button', { name: 'Chạy thử tuyến' }).click()

  await expect(robot.getByText('Chặng 3/4 · đang đi Thư viện → Khu thực hành')).toBeVisible()
  await page.getByRole('button', { name: 'Đóng thông báo' }).click()
  await expect(robot.getByRole('progressbar', { name: 'Số chặng đạt' })).toHaveAttribute('aria-valuenow', '2')
  const points = robot.getByRole('list', { name: 'Các điểm của lần chạy' }).getByRole('listitem')
  await expect(points).toHaveText([
    'SVị trí hiện tại về điểm xuất phát✓ Đã tới · lệch 0,41 m',
    '1Sảnh chính✓ Đã tới · lệch 0,12 m',
    '2Thư viện✓ Đã tới · lệch 0,28 m',
    '3Khu thực hànhĐang đi',
    'SĐiểm xuất phátChưa đi',
  ])
  await expect(robot.getByRole('button', { name: 'Hủy' })).toBeVisible()

  // The map reads beside the run: the robot where it says it is, and only the leg it is driving, along the Nav2 path
  // the robot reported. The legs behind it are not drawn, so nothing cuts back across the map.
  const mapView = robot.getByRole('region', { name: 'Vị trí robot trên bản đồ' })
  await expect(mapView.getByText('AMR-01')).toBeVisible()
  const drawnLeg = mapView.locator('[data-testid="route-test-leg"]')
  await expect(drawnLeg).toHaveCount(1)
  await expect(drawnLeg).toHaveAttribute('data-source', 'nav2')
  await expect(mapView.getByText(/vẽ thẳng/)).toHaveCount(0)
  await robot.scrollIntoViewIfNeeded()
  await capturePage(page, 'technical', 'route-test-running', { title: 'Chạy thử tuyến', technical: true })

  activeRun = finished
  await expect(robot.getByRole('heading', { name: 'Kết quả lần chạy' })).toBeVisible()
  await expect(robot.getByRole('button', { name: 'Hủy' })).toHaveCount(0)
  const result = robot.getByRole('region', { name: 'Lần chạy', exact: true })
  await expect(result.getByText('4/4', { exact: true })).toBeVisible()
  await expect(result.getByText('0,28 m', { exact: true })).toBeVisible()
  await expect(page.getByText('Tuyến đã chạy thử đạt')).toBeVisible()
  await capturePage(page, 'technical', 'route-test-finished', { title: 'Chạy thử tuyến', technical: true })
})
