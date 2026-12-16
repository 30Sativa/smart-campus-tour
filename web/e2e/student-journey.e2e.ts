import { expect, test } from '@playwright/test'
import { mockApi, ok } from './support/mock-api'
import { runningHandlers, runningView, STUDENT_TOUR_ID } from './fixtures/student'

for (const width of [1366, 390]) {
  test(`viewer journey bar and the way to the route at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    let view = runningView
    const base = `/api/student/tours/${STUDENT_TOUR_ID}`
    await mockApi(page, null, [
      ...runningHandlers.filter(handler => handler.path !== `${base}/view`),
      { path: `${base}/view`, reply: () => ({ json: ok(view) }) },
      { path: `${base}/talk`, reply: { json: ok({ epoch: 'journey', lastSeq: 0, open: true, canSend: true, messages: [] }) } },
    ])
    await page.goto(`/tour/${STUDENT_TOUR_ID}`)
    const journey = page.getByRole('region', { name: 'Hành trình' })
    const current = journey.locator('li[aria-current="step"]')
    await expect(current).toBeVisible()
    await expect(current).toContainText('2. Thư viện: Đang xem')
    await expect(journey.locator('ol > li').first()).toContainText('1. Sảnh chính: Đã xem')
    // One short line and a thin bar: the card under the picture stays low.
    expect((await journey.boundingBox())!.height).toBeLessThan(width > 600 ? 80 : 72)
    await page.screenshot({ path: `e2e-results/student-journey-${width}.png`, fullPage: true })

    // The full route is one tap away: a button on wide screens, the bottom tab bar on a phone.
    const routeButton = journey.getByRole('button', { name: 'Xem lộ trình' })
    if (width > 600) await routeButton.click()
    else {
      await expect(routeButton).toBeHidden()
      await page.getByRole('tab', { name: 'Lộ trình' }).click()
    }
    await expect(page.getByRole('tab', { name: 'Lộ trình', selected: true })).toBeVisible()
    await expect(page.getByRole('tabpanel', { name: 'Lộ trình' })).toContainText('Thư viện')

    // A long route still fits the bar without scrolling sideways.
    const stops = Array.from({ length: 12 }, (_, index) => ({ ...runningView.stops[0],
      poiId: `station-${index + 1}`, order: index + 1, name: `Điểm tham quan ${index + 1}` }))
    view = { stops, progress: { ...runningView.progress!, currentPoiId: 'station-9', lastArrivedPoiId: 'station-9' } }
    await page.reload()
    await expect(current).toContainText('9. Điểm tham quan 9: Đang xem')
    await expect(current).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `e2e-results/student-journey-long-${width}.png`, fullPage: true })
  })
}
