import { expect, test } from '@playwright/test'
import type { EngagementOverview, TourEngagement } from '../src/features/staff/engagement/engagement-api'
import { mockApi, ok } from './support/mock-api'

const audience = [
  { rowType: 'INDIVIDUAL', acceptedRows: 80, joinedRows: 64, votedRows: 42, questions: 96 },
  { rowType: 'SHARED_VIEWING', acceptedRows: 4, joinedRows: 3, votedRows: 2, questions: 0 },
]
const questions = { total: 96, waitingRoom: 18, duringTour: 78, atStops: 70, outOfScope: 4 }
const fullRouteName = 'Tuyến tham quan thư viện, phòng thực hành công nghệ và không gian sáng tạo của Campus'
const names = ['Thư viện trung tâm', 'Phòng Lab công nghệ', 'Hội trường', 'Khu thể thao', 'Không gian sáng tạo', 'Khu tự học', 'Khuôn viên ngoài trời']
const overview: EngagementOverview = {
  from: '2026-10-14T00:00:00Z', to: '2026-11-13T00:00:00Z', tourCount: 8, joinRate: 67 / 84, questionsPerTour: 12,
  audience, questions, truncated: false,
  pois: names.map((name, i) => ({ poiId: `p-${i}`, name, tours: 8, visits: 8, skips: 0, questions: 28 - i * 4,
    questionsPerVisit: (28 - i * 4) / 8, averageDwellSeconds: 180, averagePlannedDwellSeconds: 120,
    votesReceived: 3 + i * 2, viewersLeft: i, signals: i === 0 ? ['MOST_QUESTIONS', 'OVER_DWELL'] : [] })),
  tours: Array.from({ length: 8 }, (_, index) => ({ tourId: `tour-${index + 1}`, name: index === 0 ? 'Khám phá khuôn viên' : `Tour đoàn trường ${index}`,
    state: 'COMPLETED', startedAt: `2026-11-${String(12 - index).padStart(2, '0')}T02:00:00Z`,
    routeName: index === 0 ? fullRouteName : `Tuyến khám phá ${index}`, acceptedRows: [12, 17, 9, 10, 12, 8, 9, 7][index],
    joinedRows: [10, 14, 7, 8, 10, 6, 7, 5][index], questions: [15, 20, 8, 11, 16, 9, 10, 7][index], viewersLeft: index === 0 ? 2 : 0 })),
}
const tour: TourEngagement = {
  tourId: 'tour-1', name: 'Khám phá khuôn viên', state: 'COMPLETED', scheduledStartAt: '2026-11-12T02:00:00Z',
  startedAt: '2026-11-12T02:00:00Z', endedAt: '2026-11-12T02:30:00Z', routeName: fullRouteName,
  audience, questions, viewersLeftDuringTour: 2,
  stops: overview.pois.map((poi, i) => ({ ...poi, stopId: `s-${i}`, plannedOrder: i + 1, visitOrder: i + 1,
    outcome: 'VISITED', arrivedAt: '2026-11-12T02:05:00Z', actualDwellSeconds: 180, plannedDwellSeconds: 120, ballotVoters: 4 })),
}

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test(`engagement charts and detail navigation at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockApi(page, 'Staff', [
      { path: /^\/api\/staff\/engagement\?/, reply: { json: ok(overview) } },
      { path: '/api/staff/manage/tours/tour-1/engagement', reply: { json: ok(tour) } },
    ])
    await page.goto('/staff/engagement')
    const chart = page.getByRole('region', { name: 'Biểu đồ tương tác theo điểm dừng' })
    await expect(chart.getByRole('listitem')).toHaveCount(6)
    const timeline = page.getByRole('region', { name: 'Biểu đồ tương tác theo buổi' })
    await expect(timeline.getByRole('img', { name: 'Tương tác của 8 buổi: lời mời đã vào xem và câu hỏi AI' })).toBeVisible()
    if (viewport.width >= 1280) {
      const comparison = await chart.boundingBox()
      const history = await timeline.boundingBox()
      const detailBox = await page.getByRole('region', { name: 'Số liệu chi tiết' }).boundingBox()
      expect(history!.y).toBeCloseTo(comparison!.y, 0)
      expect(history!.x - (comparison!.x + comparison!.width)).toBeCloseTo(20, 0)
      expect(detailBox!.y - (comparison!.y + comparison!.height)).toBeCloseTo(24, 0)
    }
    await page.screenshot({ path: `e2e-results/engagement-${viewport.width}.png`, fullPage: true })
    await timeline.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `e2e-results/engagement-timeline-${viewport.width}.png`, fullPage: true })
    const detail = page.getByRole('region', { name: 'Số liệu chi tiết' })
    await expect(detail.getByRole('table', { name: 'Tương tác theo POI', exact: true })).toBeVisible()
    await page.getByRole('region', { name: 'Ai tham gia tương tác' }).scrollIntoViewIfNeeded()
    await expect(page.getByRole('table', { name: 'Tham gia theo loại lời mời' })).toBeVisible()
    await page.screenshot({ path: `e2e-results/engagement-details-${viewport.width}.png`, fullPage: true })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await chart.getByRole('button', { name: 'Được bầu' }).click()
    await expect(chart.getByRole('listitem').first()).toContainText('Khuôn viên ngoài trời')
    await chart.getByRole('button', { name: 'Xem tất cả 7 điểm' }).click()
    await expect(chart.getByRole('listitem')).toHaveCount(7)
    await page.getByRole('button', { name: 'Theo buổi (8)' }).click()
    const names = page.locator('details').filter({ has: page.getByText('Tên đầy đủ', { exact: true }) })
    await names.locator('summary').click()
    await expect(names.getByText(fullRouteName, { exact: true })).toBeVisible()
    await expect(page).toHaveURL(/view=tours/)
    await page.reload()
    await expect(page.getByRole('table', { name: 'Tương tác từng buổi' })).toBeVisible()
    await page.getByRole('link', { name: 'Khám phá khuôn viên' }).click()
    await expect(page.getByRole('heading', { name: 'Khám phá khuôn viên', exact: true })).toBeVisible()
    await expect(chart.getByRole('listitem').first()).toContainText('Thư viện trung tâm')
    await page.screenshot({ path: `e2e-results/engagement-tour-${viewport.width}.png`, fullPage: true })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
}
