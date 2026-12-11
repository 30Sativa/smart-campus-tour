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

test('technical: the map tab thumb sits on the chosen map, and a pin picks its POI and its filter', async ({ page }) => {
  await mockApi(page, 'TechnicalStaff', technicalHandlers())
  await page.goto('/technical/pois')
  await expect(page.getByRole('heading', { level: 1, name: 'POI' })).toBeVisible()
  const tab = page.getByRole('tab', { name: /^Campus Hồ Chí Minh/ })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expectMarked(page.locator('.poi-tabs-thumb'), tab, 'pill')

  // The passed POI is numbered after the two that still wait, on the map and in the list alike.
  const pin = page.getByRole('button', { name: '3. Sảnh chính, Đã đạt' })
  await pin.locator('text').click()
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /^Đã đạt:/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('region', { name: 'Chi tiết POI' }).getByRole('heading', { name: 'Sảnh chính' })).toBeVisible()
  await capturePage(page, 'technical', 'poi-map-first', { title: 'POI', technical: true })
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
