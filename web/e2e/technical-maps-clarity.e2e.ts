import { expect, test } from '@playwright/test'
import { mockApi, ok } from './support/mock-api'
import { mapVersion } from './fixtures/map'
import { technicalHandlers } from './fixtures/technical'
import type { MapVersionItem } from '../src/features/technical/api/technical'

test('maps: latest-area counts, separate robot readiness, empty areas and responsive layout', async ({ page }) => {
  const newest: MapVersionItem = {
    ...mapVersion,
    map: { ...mapVersion.map, id: 'newest-map', versionNumber: 3 },
    technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false,
    preparationBlockReason: 'Chưa kiểm tra triển khai.',
    latestPassedDeployment: null, preparationEvidence: null,
    runningRobot: null, assignedRobots: [], currentlyDeployedOn: [],
  }
  const api = await mockApi(page, 'TechnicalStaff', [
    { method: 'GET', path: '/api/maps/versions', reply: { json: ok([mapVersion, newest]) } },
    { method: 'GET', path: '/api/technical/map-areas', reply: { json: ok([
      { areaKey: 'campus-hcm', displayName: 'Campus Hồ Chí Minh', activeVersionCount: 2 },
      { areaKey: 'new-area', displayName: 'Khu vực mới', activeVersionCount: 0, versionCount: 0, canDelete: true, deleteBlockedBy: [] },
    ]) } },
    ...technicalHandlers(),
  ])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 1050 })
  await page.goto('/technical/maps')
  await expect(page.getByRole('button', { name: 'Có bản đồ: 1', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Chưa kiểm triển khai: 1' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Dùng được để soạn POI: 0' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Có robot sẵn sàng: 0' })).toBeVisible()
  const row = page.getByRole('list', { name: 'Các khu vực', exact: true }).getByRole('listitem').first()
  await expect(row).toContainText('Phiên bản 3')
  await expect(row).toContainText('Chưa gán robot')
  await expect(row.getByRole('button', { name: 'Gán robot', exact: true })).toBeVisible()
  await page.screenshot({ path: 'e2e-results/maps-desktop.png', fullPage: true })
  await page.getByRole('button', { name: 'Dùng được để soạn POI: 0' }).click()
  await expect(page.getByText('Không có khu vực nào phù hợp')).toBeVisible()
  await page.getByRole('button', { name: 'Có bản đồ: 1', exact: true }).click()
  await page.getByRole('button', { name: '1 phiên bản cũ', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Xem chi tiết Campus Hồ Chí Minh · v2' })).toBeVisible()
  await page.getByRole('button', { name: 'Chưa có bản đồ: 1' }).click()
  const empty = page.getByRole('region', { name: 'Khu vực chưa có bản đồ' })
  await expect(empty).toContainText('Chưa có bản đồ. Quét bằng robot để tạo phiên bản 1.')
  await expect(empty.getByText('Khu vực mới')).toBeVisible()
  await expect(empty.getByRole('button', { name: 'Quét bằng robot', exact: true })).toBeVisible()
  await expect(empty.getByRole('button', { name: 'Xóa khu vực Khu vực mới' })).toBeVisible()
  await expect(empty.getByRole('button', { name: /Nhập bản đồ|Tải phiên bản mới|Quét lại/ })).toHaveCount(0)
  await empty.getByRole('button', { name: 'Quét bằng robot', exact: true }).click()
  const scanDialog = page.getByRole('dialog', { name: 'Quét bằng robot' })
  await expect(scanDialog).toBeVisible()
  await expect(scanDialog.getByLabel('Khu vực')).toHaveValue('Khu vực mới')
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click()
  await page.getByRole('button', { name: 'Có bản đồ: 1', exact: true }).click()
  await page.setViewportSize({ width: 375, height: 900 })
  await expect(page.getByRole('list', { name: 'Các khu vực', exact: true }).getByRole('button', { name: 'Gán robot', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: 'e2e-results/maps-mobile.png', fullPage: true })
  expect(api.requests.filter(request => /^(POST|PUT|DELETE|PATCH) .*\/api\/(maps|technical)/.test(request))).toEqual([])
})

test('maps: assignment filter uses assigned robots even before a robot reports on the map', async ({ page }) => {
  const free: MapVersionItem = {
    ...mapVersion,
    map: { ...mapVersion.map, id: 'free-map', areaKey: 'free-area', areaName: 'Bản đồ cần robot' },
    runningRobot: null, assignedRobots: [],
  }
  const held: MapVersionItem = {
    ...free,
    map: { ...free.map, id: 'held-map', areaKey: 'held-area', areaName: 'Bản đồ đã gán' },
    assignedRobots: [{ robotId: 'robot-1', robotCode: 'AMR-01' }],
  }
  await mockApi(page, 'TechnicalStaff', [
    { method: 'GET', path: '/api/maps/versions', reply: { json: ok([free, held]) } },
    { method: 'GET', path: '/api/technical/map-areas', reply: { json: ok([]) } },
    ...technicalHandlers(),
  ])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/technical/maps')
  await expect(page.getByRole('button', { name: 'Dùng được để soạn POI: 2', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cần gán robot: 1', exact: true }).click()
  const rows = page.getByRole('list', { name: 'Các khu vực', exact: true })
  await expect(rows.getByRole('listitem')).toHaveCount(1)
  await expect(rows).toContainText('Bản đồ cần robot')
  await expect(rows).not.toContainText('Bản đồ đã gán')
})
