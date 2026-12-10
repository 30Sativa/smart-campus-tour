import { expect, test, type Locator } from '@playwright/test'
import { mapVersion } from './fixtures/map'
import { route as baseRoute, staffHandlers } from './fixtures/staff'
import { mockApi, ok, paged } from './support/mock-api'

const routes = [
  baseRoute,
  { ...baseRoute, routeId: 'route-b', revisionId: 'rev-b', name: 'Tuyến Sảnh và Hội trường' },
  { ...baseRoute, routeId: 'route-c', revisionId: 'rev-c', name: 'Tuyến Khu thực hành', verificationStatus: 'FAIL' },
  { ...baseRoute, routeId: 'route-d', revisionId: 'rev-d', name: 'Tuyến Thư viện cũ', retiredPoiNames: ['Thư viện'] },
]

/** The marker is absolutely placed inside the same parent as the chosen button, so their boxes must agree. */
async function sitsOn(marker: Locator, target: Locator, bar = false) {
  await expect.poll(async () => {
    const [m, t] = await Promise.all([marker.boundingBox(), target.boundingBox()])
    if (!m || !t) return Infinity
    const top = bar ? t.y + t.height - 2 : t.y
    return Math.max(Math.abs(m.x - t.x), Math.abs(m.y - top), Math.abs(m.width - t.width))
  }).toBeLessThan(1.5)
}

test('Staff route catalog keeps the metro line and slides its markers onto the chosen filter', async ({ page }) => {
  await mockApi(page, 'Staff', [
    { path: '/api/maps/versions', reply: { json: ok([mapVersion]) } },
    { path: /^\/api\/routes\?/, reply: (_r, url) => ({ json: paged(url.searchParams.get('isActive') === 'false' ? [] : routes, 1, 100) }) },
    ...staffHandlers(),
  ])
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/staff/manage/routes')
  await expect(page.locator('[data-catalog-card]')).toHaveCount(4)
  await expect(page.getByRole('group', { name: /Các điểm dừng của/ })).toHaveCount(4)

  const usage = page.getByRole('group', { name: 'Lọc theo tình trạng sử dụng' })
  const pill = usage.locator('span[aria-hidden="true"]').first()
  await sitsOn(pill, usage.getByRole('button', { name: /Đang sử dụng/ }))

  const strip = page.getByRole('region', { name: 'Tổng hợp tuyến' }).locator('..')
  const bar = strip.locator(':scope > span[aria-hidden="true"]')
  await sitsOn(bar, strip.getByRole('button', { pressed: true }), true)
  await page.screenshot({ path: 'e2e-results/screenshots/route-catalog-desktop.png', fullPage: true })

  const issues = page.getByRole('button', { name: /^Cần xử lý/ })
  await issues.click()
  await expect(issues).toHaveAttribute('aria-pressed', 'true')
  await sitsOn(bar, issues, true)
  await expect(page.locator('[data-catalog-card]')).toHaveCount(2)
  await page.screenshot({ path: 'e2e-results/screenshots/route-catalog-issues-desktop.png', fullPage: true })

  await usage.getByRole('button', { name: /Ngừng sử dụng/ }).click()
  await sitsOn(pill, usage.getByRole('button', { name: /Ngừng sử dụng/ }))
  await expect(page.getByText('Không có tuyến ngừng sử dụng')).toBeVisible()

  await usage.getByRole('button', { name: /Đang sử dụng/ }).click()
  await expect(page.locator('[data-catalog-card]')).toHaveCount(4)
  await page.setViewportSize({ width: 390, height: 844 })
  await sitsOn(pill, usage.getByRole('button', { name: /Đang sử dụng/ }))
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: 'e2e-results/screenshots/route-catalog-mobile.png', fullPage: true })
})
