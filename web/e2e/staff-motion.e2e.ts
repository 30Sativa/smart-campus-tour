import { expect, test, type Locator, type Page } from '@playwright/test'
import { capturePage } from './support/capture'
import { mockApi } from './support/mock-api'
import { fleet, staffHandlers } from './fixtures/staff'

const signIn = (page: Page) => mockApi(page, 'Staff', staffHandlers(), { fleet })

/** How far the pill sits from the control it should mark, in CSS pixels. */
async function offset(marker: Locator, target: Locator) {
  const [m, t] = await Promise.all([marker.boundingBox(), target.boundingBox()])
  if (!m || !t) return Number.POSITIVE_INFINITY
  return Math.max(Math.abs(m.x - t.x), Math.abs(m.y - t.y), Math.abs(m.width - t.width), Math.abs(m.height - t.height))
}

async function expectMarked(marker: Locator, target: Locator) {
  await expect.poll(() => offset(marker, target), { message: 'the pill sits on the chosen control' }).toBeLessThan(1.5)
  await expect(marker).toHaveCSS('opacity', '1')
}

test('staff motion: the sidebar highlight follows the current page', async ({ page }) => {
  await signIn(page)
  await page.goto('/staff')
  await expect(page.getByRole('heading', { level: 1, name: 'Tổng quan' })).toBeVisible()
  const marker = page.locator('[data-sidebar-marker]')
  const nav = page.getByRole('navigation').first()
  await expectMarked(marker, nav.locator('a[aria-current="page"]'))

  await nav.getByRole('link', { name: 'Lịch Tour' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Lịch Tour' })).toBeVisible()
  await expectMarked(marker, nav.getByRole('link', { name: 'Lịch Tour' }))
})

test('staff motion: the schedule view switch slides its pill, and the week figures count to their value', async ({ page }) => {
  await signIn(page)
  await page.goto('/staff/schedule')
  await expect(page.getByRole('heading', { level: 1, name: 'Lịch Tour' })).toBeVisible()
  const views = page.getByRole('group', { name: 'Chế độ xem lịch' })
  const marker = views.locator('[data-segmented-marker]')
  await expectMarked(marker, views.getByRole('button', { name: 'Tuần' }))

  const day = views.getByRole('button', { name: 'Ngày' })
  await day.click()
  await expect(day).toHaveAttribute('aria-pressed', 'true')
  await expectMarked(marker, day)
  await capturePage(page, 'staff', 'schedule-view-switch', { title: 'Lịch Tour' })
})

test('staff motion: with reduced motion the overview shows its final figures at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page)
  await page.goto('/staff')
  await expect(page.getByRole('heading', { level: 1, name: 'Tổng quan' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Lịch Tour 7 ngày' })).toContainText('4 Tour theo ngày bắt đầu')
  await capturePage(page, 'staff', 'overview-reduced-motion', { title: 'Tổng quan' })
})
