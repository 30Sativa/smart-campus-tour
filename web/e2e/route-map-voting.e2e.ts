import { expect, test } from '@playwright/test'
import { mapPackage, mapVersion, MAP_ID } from './fixtures/map'
import { route as baseRoute, staffHandlers } from './fixtures/staff'
import { mockApi, ok, paged } from './support/mock-api'
import type { PoiProposal } from '../src/features/technical/api/technical'

test('Staff keeps five voting POIs and opens a reviewed draft on the latest map', async ({ page }) => {
  const stops = [...baseRoute.stops,
    { ...baseRoute.stops[0], id: 'stop-4', poiRevisionId: 'poi-r4', stopOrder: 4, name: 'Phòng lab', x: 5, y: 7 },
    { ...baseRoute.stops[0], id: 'stop-5', poiRevisionId: 'poi-r5', stopOrder: 5, name: 'Hội trường', x: 11, y: 7 },
  ]
  const route = { ...baseRoute, stops, viewerChoosesNextStop: false, revisionHistory: [{ revisionId: baseRoute.revisionId,
    revisionNumber: 3, createdAt: '2026-11-10T00:00:00Z', isSubmitted: true, verificationStatus: 'PASS' }] }
  const latest = { ...mapVersion, map: { ...mapVersion.map, id: 'map-new', versionNumber: 3, mapKey: 'campus-hcm-v3' } }
  const pois: PoiProposal[] = [MAP_ID, 'map-new'].flatMap(mapVersionId => stops.map(stop => ({
    id: `${mapVersionId}-${stop.id}`, currentRevision: 1, rowVersion: 'row',
    revision: { id: mapVersionId === MAP_ID ? stop.poiRevisionId : `new-${stop.poiRevisionId}`, revisionNumber: 1, mapVersionId,
      mapKey: mapVersionId === MAP_ID ? mapVersion.map.mapKey : latest.map.mapKey, name: stop.name, purpose: 'TOUR_STOP',
      description: null, x: stop.x, y: stop.y, yaw: stop.yaw, cameraPreset: stop.cameraPreset,
      isSubmitted: true, createdAt: '2026-11-10T00:00:00Z', submittedAt: '2026-11-10T00:00:00Z', navigationStatus: 'PASS', verificationSourceRevisionId: 'verified' },
    narration: { approved: { revisionNumber: 1, approvedByUserId: 'staff-2', approvedByName: 'Lan', approvedAt: '2026-11-10T00:00:00Z' }, draft: null },
  })))
  await mockApi(page, 'Staff', [
    { path: '/api/maps/versions', reply: { json: ok([mapVersion, latest]) } },
    { path: '/api/maps/versions/map-new/package', reply: { raw: mapPackage, contentType: 'application/zip' } },
    { path: '/api/maps/versions/map-new', reply: { json: ok(latest) } },
    { path: '/api/staff/poi-proposals', reply: { json: ok(pois) } },
    { path: `/api/routes/${route.routeId}/revisions`, reply: { json: ok(route) } },
    { path: `/api/staff/routes/${route.routeId}/scheduled-tours`, reply: { json: ok([]) } },
    { path: /^\/api\/routes\?/, reply: { json: paged([route]) } },
    ...staffHandlers(),
  ])
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`/staff/manage/routes/${route.routeId}`)
  const update = page.getByRole('link', { name: 'Cập nhật map mới nhất' })
  await expect(update).toBeVisible()
  await page.screenshot({ path: 'e2e-results/screenshots/route-update-map-desktop.png', fullPage: true })
  await page.getByRole('link', { name: 'Sửa tuyến', exact: true }).click()
  await page.getByRole('button', { name: /Bước 2/ }).click()
  await page.getByRole('switch', { name: /Cho Viewer chọn điểm tiếp theo/ }).check()
  const next = page.getByRole('button', { name: /^Tiếp/ })
  await expect(next).toBeEnabled()
  await next.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'e2e-results/screenshots/route-vote-five-desktop.png', fullPage: true })
  await next.click()
  await page.getByRole('button', { name: /^Tiếp/ }).click()
  await expect(page.getByRole('button', { name: 'Lưu, chưa gửi chạy thử' })).toBeEnabled()
  // Navigate explicitly in this isolated fixture: no real draft is saved.
  page.once('dialog', dialog => dialog.accept())
  await page.goto(`/staff/manage/routes/${route.routeId}`)
  await page.getByRole('link', { name: 'Cập nhật map mới nhất' }).click()
  await expect(page.getByLabel('Bản đồ', { exact: true })).toHaveValue('map-new')
  await expect(page.getByText(/Đang cập nhật sang map mới nhất/)).toBeVisible()
  await page.screenshot({ path: 'e2e-results/screenshots/route-new-map-draft-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByLabel('Bản đồ', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: 'e2e-results/screenshots/route-new-map-draft-mobile.png', fullPage: true })
})
