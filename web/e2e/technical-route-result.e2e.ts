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
