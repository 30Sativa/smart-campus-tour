import { expect, test } from '@playwright/test'
import { mockApi, ok } from './support/mock-api'
import { runningHandlers, runningView, STUDENT_TOUR_ID } from './fixtures/student'

for (const width of [1366, 390]) {
  test(`viewer metro stations and details at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    let view = runningView
    const base = `/api/student/tours/${STUDENT_TOUR_ID}`
    await mockApi(page, null, [
      ...runningHandlers.filter(handler => handler.path !== `${base}/view`),
      { path: `${base}/view`, reply: () => ({ json: ok(view) }) },
      { path: `${base}/talk`, reply: { json: ok({ epoch: 'metro', lastSeq: 0, open: true, canSend: true, messages: [] }) } },
    ])
    await page.goto(`/tour/${STUDENT_TOUR_ID}`)
    const journey = page.getByRole('region', { name: 'Hành trình' })
    const library = journey.getByRole('button', { name: 'Điểm 2: Thư viện, Đang xem' })
    await expect(library).toBeVisible()
    await expect(journey.getByRole('button', { name: 'Điểm 1: Sảnh chính, Đã xem' })).toBeAttached()
    await page.screenshot({ path: `e2e-results/student-metro-${width}.png`, fullPage: true })
    await library.click()
    const detail = page.getByRole('dialog', { name: 'Thư viện' })
    await expect(detail).toBeVisible()
    await expect(detail).toContainText('Không gian đọc sách bốn tầng.')
    await expect(detail).toContainText('Thời gian dừng khoảng 2 phút')
    await page.screenshot({ path: `e2e-results/student-metro-detail-${width}.png`, fullPage: true })
    await page.keyboard.press('Escape')
    await expect(detail).not.toBeVisible()
    await expect(library).toBeFocused()

    // A long route should reveal the current station within its own scroll area, without moving the page.
    const stops = Array.from({ length: 12 }, (_, index) => ({ ...runningView.stops[0],
      poiId: `station-${index + 1}`, order: index + 1, name: `Điểm tham quan ${index + 1}` }))
    view = { stops, progress: { ...runningView.progress!, currentPoiId: 'station-9', lastArrivedPoiId: 'station-9' } }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    const current = journey.getByRole('button', { name: 'Điểm 9: Điểm tham quan 9, Đang xem' })
    await expect(current).toBeVisible()
    await expect.poll(async () => {
      const viewport = await page.getByRole('group', { name: 'Các trạm trong hành trình' }).boundingBox()
      const station = await current.boundingBox()
      return !!viewport && !!station && station.x >= viewport.x && station.x + station.width <= viewport.x + viewport.width
    }).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `e2e-results/student-metro-long-${width}.png`, fullPage: true })
  })
}
