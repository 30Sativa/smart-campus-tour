import { expect, test } from '@playwright/test'
import type { TourSummary } from '../src/features/administration/tours/types'
import { capturePage } from './support/capture'
import { at, mockApi, ok, type Handler } from './support/mock-api'
import { fleet, readyTour, runningTour, staffHandlers } from './fixtures/staff'
import { robots, technicalHandlers } from './fixtures/technical'

/**
 * Captures of the Staff pages the shared Staff fixture cannot fill on its own: history needs finished Tours,
 * the robot list has no Staff endpoint there, and its POI list is empty. Handlers listed first win.
 */

const finished = (id: string, name: string, state: TourSummary['state'], daysAgo: number, extra: Partial<TourSummary> = {}): TourSummary => ({
  ...readyTour, id, name, state, scheduledStartAt: at(-daysAgo * 24 * 60), execution: null, ...extra,
})
const history: TourSummary[] = [
  finished('9a1b2c3d-0000-4000-8000-000000000101', 'Tham quan Thư viện cho THPT Nguyễn Du', 'COMPLETED', 2, { startedAt: at(-2 * 24 * 60) }),
  finished('9a1b2c3d-0000-4000-8000-000000000102', 'Tham quan Khu thực hành sáng thứ Ba', 'COMPLETED', 5, { startedAt: at(-5 * 24 * 60) }),
  finished('9a1b2c3d-0000-4000-8000-000000000103', 'Tham quan campus buổi chiều', 'CANCELLED', 7, { startedAt: at(-7 * 24 * 60), endReason: 'Mất kết nối robot giữa buổi' }),
  finished('9a1b2c3d-0000-4000-8000-000000000104', 'Tour đón đoàn THCS Lê Lợi', 'CANCELLED', 9),
]

/** The Staff robot list carries only identity, connection and last sync; the Technical fixture robot plus two states. */
const staffRobots = [
  ...robots.map(robot => ({ id: robot.id, robotCode: robot.robotCode, displayName: robot.displayName, connectionStatus: robot.connectionStatus, lastSyncReceivedAt: robot.lastSyncReceivedAt })),
  { id: 'robot-2', robotCode: 'AMR-02', displayName: 'Robot số 2', connectionStatus: 'WRONG_MAP', lastSyncReceivedAt: at(-3) },
  { id: 'robot-3', robotCode: 'AMR-03', displayName: 'Robot số 3', connectionStatus: 'UNCONFIRMED', lastSyncReceivedAt: null },
]
const robotHandler: Handler = { method: 'GET', path: /^\/api\/staff\/physical-robots(\?|$)/, reply: { json: ok(staffRobots) } }
const poiHandlers = technicalHandlers().filter(handler => String(handler.path).includes('poi-proposals'))

test('staff look: tour history', async ({ page }) => {
  await mockApi(page, 'Staff', staffHandlers([runningTour, ...history]), { fleet })
  await page.goto('/staff/history')
  await expect(page.getByRole('link', { name: 'Tham quan Thư viện cho THPT Nguyễn Du', exact: true })).toBeVisible()
  await capturePage(page, 'staff', 'history', { title: 'Lịch sử Tour' })
})

test('staff look: robot list', async ({ page }) => {
  await mockApi(page, 'Staff', [robotHandler, ...staffHandlers()], { fleet })
  await page.goto('/staff/robot')
  await expect(page.getByRole('cell', { name: 'Robot số 1' })).toBeVisible()
  await capturePage(page, 'staff', 'robot', { title: 'Robot & thiết bị' })
})

test('staff look: POI management', async ({ page }) => {
  await mockApi(page, 'Staff', [...poiHandlers, ...staffHandlers()], { fleet })
  await page.goto('/staff/manage/pois')
  await expect(page.getByRole('list', { name: 'Điểm tham quan' })).toBeVisible()
  const map = page.getByRole('region', { name: 'Bản đồ POI' })
  await expect(map.getByRole('combobox', { name: 'Bản đồ' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Chỉ bản đồ đang chạy trên robot' })).toBeHidden()
  await capturePage(page, 'staff', 'pois', { title: 'Quản lý POI' })
  await page.getByRole('button', { name: /^Lọc/ }).click()
  await expect(page.getByRole('checkbox', { name: 'Chỉ bản đồ đang chạy trên robot' })).toBeVisible()
  await expect(map.getByRole('combobox', { name: 'Bản đồ' })).toBeVisible()
  await capturePage(page, 'staff', 'pois-filter', {
    title: 'Quản lý POI',
    ready: async page => {
      const condition = page.getByRole('checkbox', { name: 'Chỉ bản đồ đang chạy trên robot' })
      if (!await condition.isVisible()) await page.getByRole('button', { name: /^Lọc/ }).click()
      await expect(condition).toBeVisible()
      await page.waitForTimeout(500)
    },
  })
})
