import { expect, test, type Locator } from '@playwright/test'
import { capturePage } from './support/capture'
import { mockApi } from './support/mock-api'
import { technicalHandlers } from './fixtures/technical'

/** Where the marker sits against the control it should mark, in CSS pixels. */
async function offset(marker: Locator, target: Locator, shape: 'bar' | 'pill') {
  const [m, t] = await Promise.all([marker.boundingBox(), target.boundingBox()])
  if (!m || !t) return Number.POSITIVE_INFINITY
  const top = shape === 'bar' ? t.y + t.height - 2 : t.y
  return Math.max(Math.abs(m.x - t.x), Math.abs(m.width - t.width), Math.abs(m.y - top))
}

async function expectMarked(marker: Locator, target: Locator, shape: 'bar' | 'pill') {
  await expect.poll(() => offset(marker, target, shape), { message: `${shape} sits on the pressed control` }).toBeLessThan(1.5)
  await expect(marker).toHaveCSS('opacity', '1')
}

test('technical: the filter bar slides to the POI tile in force', async ({ page }) => {
  await mockApi(page, 'TechnicalStaff', technicalHandlers())
  await page.goto('/technical/pois')
  await expect(page.getByRole('heading', { level: 1, name: 'POI' })).toBeVisible()
  const marker = page.locator('[data-filter-marker]')
  await expectMarked(marker, page.getByRole('button', { name: /^Chờ kiểm chứng:/ }), 'bar')

  const passed = page.getByRole('button', { name: /^Đã đạt:/ })
  await passed.click()
  await expect(passed).toHaveAttribute('aria-pressed', 'true')
  await expectMarked(marker, passed, 'bar')
  await capturePage(page, 'technical', 'poi-filter-marker', { title: 'POI', technical: true })
})

test('technical: the map view switch slides its pill, and jumps with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockApi(page, 'TechnicalStaff', technicalHandlers())
  await page.goto('/technical/maps')
  await expect(page.getByRole('heading', { level: 1, name: 'Bản đồ' })).toBeVisible()
  const marker = page.locator('[data-switch-marker]')
  await expectMarked(marker, page.getByRole('button', { name: 'Đang dùng' }), 'pill')

  const retired = page.getByRole('button', { name: /^Ngừng sử dụng/ })
  await retired.click()
  await expect(retired).toHaveAttribute('aria-pressed', 'true')
  // Reduced motion: no tween, so the pill is already in place on the next frame.
  expect(await offset(marker, retired, 'pill')).toBeLessThan(1.5)
  await capturePage(page, 'technical', 'maps-switch-marker', { title: 'Bản đồ', technical: true })
})
