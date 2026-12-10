import { expect, test } from '@playwright/test'
import { capturePage } from './support/capture'
import { at, mockApi, ok, paged } from './support/mock-api'
import { technicalHandlers } from './fixtures/technical'
import { route as baseRoute } from './fixtures/staff'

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

  await view.getByRole('region', { name: /Lần chạy .*/ }).nth(1).getByRole('button').click()
  await expect(view.getByRole('region', { name: 'Chi tiết lần chạy' })).toContainText('Robot lệch hướng ở cửa Thư viện.')
  await capturePage(page, 'technical', 'route-result', { title: 'Chạy thử tuyến', technical: true })
})

// The list says what each route needs and who ran it last; the record form starts the driven order as the route's own numbered list.
test('technical: the route list and the driven order read at a glance', async ({ page }) => {
  const waiting = { ...route, routeId: 'route-w', revisionId: 'rev-w', name: 'Khuôn viên phía Đông', verificationStatus: 'LEGS_INCOMPLETE', effectiveTestRunId: null,
    testRuns: [{ ...runs[0], id: 'run-w', routeRevisionId: 'rev-w', checkedAt: at(-90), checkedByName: 'Lê Hoàng Kỹ' }],
    legCoverage: { requiredCount: 7, coveredCount: 5, missingLegs: [
      { fromStopId: 'stop-3', fromName: 'Khu thực hành', toStopId: 'stop-2', toName: 'Thư viện' },
      { fromStopId: 'stop-2', fromName: 'Thư viện', toStopId: null, toName: '' },
    ] } }
  const fresh = { ...baseRoute, routeId: 'route-n', revisionId: 'rev-n', name: 'Tham quan khu A', verificationStatus: 'NOT_TESTED', effectiveTestRunId: null, testRuns: [] }
  const failed = { ...baseRoute, routeId: 'route-f', revisionId: 'rev-f', name: 'Khu thể thao', verificationStatus: 'FAIL', effectiveTestRunId: 'run-f',
    testRuns: [{ ...runs[1], id: 'run-f', routeRevisionId: 'rev-f', checkedByName: 'Trần Minh' }] }
  await mockApi(page, 'TechnicalStaff', [
    { path: '/api/technical/route-verifications/queue', reply: { json: ok([waiting, fresh]) } },
    { path: /^\/api\/technical\/route-verifications\/participants/, reply: { json: ok([{ userId: baseRoute.testRuns[0].participatingStaffUserId, fullName: 'Lan Staff', username: 'lan' }]) } },
    { path: /^\/api\/routes\?/, reply: { json: paged([route, failed]) } },
    ...technicalHandlers(),
  ])
  await page.goto('/technical/route-tests')
  // The page opens on the passed routes; the waiting ones are one click away.
  await page.getByRole('button', { name: /^Chờ chạy thử:/ }).click()
  const list = page.getByRole('region', { name: 'Danh sách kiểm chứng tuyến' })
  await expect(list.getByText('Đã đi 5/7 chặng')).toBeVisible()
  await expect(list.getByText('Lê Hoàng Kỹ')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Không đạt: 1' })).toContainText('Gần nhất: Khu thể thao')
  await capturePage(page, 'technical', 'route-list', { title: 'Chạy thử tuyến', technical: true })

  await list.getByRole('button', { name: 'Ghi kết quả Khuôn viên phía Đông' }).click()
  const order = page.getByRole('group', { name: 'Thứ tự robot đã đi' })
  await expect(order.getByRole('listitem')).toHaveText(['Bắt đầu', '1Sảnh chínhĐiểm đầu, cố định', '2Thư viện', '3Khu thực hành', 'Kết thúc'])
  await order.getByRole('button', { name: 'Đưa Khu thực hành lên' }).click()
  await expect(order.getByRole('listitem')).toHaveText(['Bắt đầu', '1Sảnh chínhĐiểm đầu, cố định', '2Khu thực hành', '3Thư viện', 'Kết thúc'])
  await order.scrollIntoViewIfNeeded()
  await capturePage(page, 'technical', 'route-record-order', { title: 'Chạy thử tuyến', technical: true })
})
