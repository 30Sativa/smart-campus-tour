import { expect, test, type Page } from '@playwright/test'
import { capturePage } from './support/capture'
import { mockApi, ok } from './support/mock-api'
import { fleet, QUICK_ID, READY_ID, RUNNING_ID, scheduledTour, staffHandlers } from './fixtures/staff'

const signIn = (page: Page) => mockApi(page, 'Staff', staffHandlers(), { fleet })
const heading = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible()

test('staff: overview', async ({ page }) => {
  await signIn(page)
  await page.goto('/staff')
  await heading(page, 'Tổng quan')
  const diagram = page.getByRole('region', { name: 'Sơ đồ tuyến theo thứ tự điểm dừng' })
  await expect(diagram.getByRole('listitem')).toHaveCount(3)
  await expect(diagram.locator('[aria-current="step"]')).toContainText('Thư viện')
  await expect(page.getByRole('region', { name: 'Lịch Tour 7 ngày' })).toContainText('4 Tour theo ngày bắt đầu')
  await capturePage(page, 'staff', 'overview', { title: 'Tổng quan' })
})

test('staff: overview with no Tours today', async ({ page }) => {
  await mockApi(page, 'Staff', staffHandlers([scheduledTour]), { fleet })
  await page.goto('/staff')
  await heading(page, 'Tổng quan')
  await expect(page.getByLabel('Tóm tắt hôm nay')).toBeVisible()
  const planned = page.getByRole('region', { name: 'Tuyến Tour dự kiến' })
  const diagram = planned.getByRole('region', { name: 'Sơ đồ tuyến theo thứ tự điểm dừng' })
  await expect(diagram.getByRole('listitem')).toHaveCount(3)
  await expect(diagram.locator('[aria-current="step"]')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Lịch Tour 7 ngày' })).toContainText('1 Tour theo ngày bắt đầu')
  await capturePage(page, 'staff', 'overview-no-tours-today', { title: 'Tổng quan' })
})

test('staff: schedule', async ({ page }) => {
  await signIn(page)
  await page.goto('/staff/schedule')
  await heading(page, 'Lịch Tour')
  await capturePage(page, 'staff', 'schedule', { title: 'Lịch Tour' })
})

test('staff: normal Tour date picked from the calendar', async ({ page }) => {
  // The shifts of whichever day was picked: one free morning shift.
  const slots = {
    method: 'GET', path: /^\/api\/staff\/manage\/tours\/slots\?/,
    reply: (_route: unknown, url: URL) => {
      const date = url.searchParams.get('from')!
      return { json: ok({ routeRevisionId: url.searchParams.get('routeRevisionId'), robotCode: url.searchParams.get('robotCode'),
        measuredDurationSeconds: 1200, expectedDurationSeconds: 1320, recommendedMaxSeconds: 3600,
        days: [{ date, slots: [{ time: '08:15', startsAt: `${date}T01:15:00Z`, available: true, reasonCode: null, reason: null,
          reservationStartsAt: `${date}T01:00:00Z`, reservationEndsAt: `${date}T03:00:00Z`, registrationClosesAt: `${date}T01:15:00Z`,
          shiftCode: 'S1', shiftName: 'Ca sáng', maxDurationSeconds: 5400 }] }] }) }
    },
  }
  await mockApi(page, 'Staff', [slots, ...staffHandlers()], { fleet })
  await page.goto('/staff/manage/tours/new?kind=normal')
  await heading(page, 'Tạo Tour')
  await page.getByLabel('Tuyến đã chạy thử đạt').selectOption({ index: 1 })
  await expect(page.getByLabel('Robot', { exact: true })).toBeEnabled()
  await page.getByLabel('Robot', { exact: true }).selectOption('AMR-01')
  await page.getByLabel('Người vận hành').selectOption({ index: 1 })
  const field = page.getByLabel(/Ngày tổ chức/)
  const calendar = page.getByRole('dialog', { name: 'Chọn ngày' })

  for (const width of [1366, 375]) {
    await page.setViewportSize({ width, height: 900 })
    await field.scrollIntoViewIfNeeded()
    // The field itself opens the calendar on today's month (13/11/2026); the days before today are shut.
    await field.click()
    await expect(calendar).toBeVisible()
    await expect(calendar).toContainText('Tháng 11 năm 2026')
    await expect(calendar.getByRole('button', { name: /12\/11\/2026/ })).toHaveAttribute('aria-disabled', 'true')
    const box = await calendar.boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(width)
    await page.screenshot({ path: `e2e-results/screenshots/staff-tour-date-calendar-${width}.png` })
    await calendar.getByRole('button', { name: /20\/11\/2026/ }).click()
    await expect(calendar).toBeHidden()
    await expect(field).toHaveValue('20/11/2026')
    await expect(page.getByRole('button', { name: /Ca sáng/ })).toBeVisible()
    await page.screenshot({ path: `e2e-results/screenshots/staff-tour-date-picked-${width}.png` })
    // The calendar icon opens it too, on the picked month.
    await page.getByTitle('Mở lịch').click()
    await expect(calendar.getByRole('button', { name: /20\/11\/2026/ })).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(calendar).toBeHidden()
    await field.fill('')
  }
})

test('staff: quick Tour create, then "Link đăng ký cho đại diện"', async ({ page }) => {
  const api = await signIn(page)
  await page.goto('/staff/manage/tours/new?kind=quick')
  await heading(page, 'Tạo Tour')
  await page.getByLabel('Tên Tour').fill('Tour nhanh đón đoàn khách')
  await page.getByLabel('Lý do tạo gấp').fill('Đoàn khách của nhà trường tới sớm hơn dự kiến.')
  await page.getByLabel('Tuyến đã chạy thử đạt').selectOption({ index: 1 })
  await expect(page.getByLabel('Robot')).toBeEnabled()
  await page.getByLabel('Robot').selectOption('AMR-01')
  await capturePage(page, 'staff', 'quick-tour-form', { title: 'Tạo Tour' })

  await page.getByRole('button', { name: 'Tạo Tour' }).click()
  await expect(page).toHaveURL(new RegExp(`/staff/manage/tours/${QUICK_ID}$`))
  expect(api.requests.some((line) => line === 'POST /api/staff/manage/tours')).toBe(true)
  await expect(page.getByRole('heading', { name: 'Link đăng ký cho đại diện' })).toBeVisible()
  await capturePage(page, 'staff', 'quick-tour-share', { title: 'Tour nhanh đón đoàn khách' })
})

test('staff: start check', async ({ page }) => {
  await signIn(page)
  await page.goto(`/staff/tours/${READY_ID}/start`)
  // ADR-0059: this page opens the Tour without moving the robot; the departure is on the live console.
  await expect(page.getByRole('button', { name: /Mở Tour/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tự canh chỉnh đầu camera' })).toBeVisible()
  // Brief WS-0 item 3: the start check page names itself, not the Tour.
  await capturePage(page, 'staff', 'start-check', { title: 'Mở Tour' })
})

test('staff: live console while RUNNING', async ({ page }) => {
  const api = await signIn(page)
  await page.goto(`/staff/live/${RUNNING_ID}`)
  await expect(page.getByRole('region', { name: 'Camera', exact: true })).toBeVisible()
  await expect(page.locator('section[aria-label="Camera"] video')).toBeAttached()
  const head = page.getByRole('group', { name: 'Nút xoay đầu camera' })
  await expect(head.getByRole('button').first()).toBeEnabled()
  await expect(page.getByRole('region', { name: 'Kết thúc sớm' })).toBeVisible()
  await capturePage(page, 'staff', 'live', { title: 'Tham quan Thư viện sáng thứ Sáu' })

  await head.getByRole('button').first().click()
  await expect.poll(() => api.requests.filter((line) => line.endsWith('/head-commands')).length).toBeGreaterThan(0)

  await page.getByRole('button', { name: 'Kết thúc sớm Tour' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await capturePage(page, 'staff', 'live-end-early', { title: 'Tham quan Thư viện sáng thứ Sáu' })
})

test('staff: registration row review and email-change review', async ({ page }) => {
  await signIn(page)
  await page.goto('/staff/manage/registrations/pending')
  await heading(page, 'Đăng ký đoàn')
  await capturePage(page, 'staff', 'registrations', { title: 'Đăng ký đoàn' })

  await page.getByRole('button', { name: /Xem & duyệt/ }).first().click()
  await expect(page.getByRole('region', { name: 'Yêu cầu đổi email chờ duyệt' })).toBeVisible()
  await capturePage(page, 'staff', 'registration-review', { title: 'Đăng ký đoàn' })

  await page.getByRole('button', { name: 'Chấp nhận Lê Gia Huy' }).click()
  await expect(page.getByRole('dialog').last()).toBeVisible()
  await capturePage(page, 'staff', 'registration-row-confirm', { title: 'Đăng ký đoàn' })
  await page.getByRole('dialog').last().getByRole('button', { name: 'Quay lại' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(1)

  // The drawer re-renders on its own refresh, so the button is never "stable" for long; skip that wait.
  await page.getByRole('button', { name: 'Duyệt đổi email dòng 2' }).click({ force: true })
  await expect(page.getByRole('dialog').last()).toBeVisible()
  await capturePage(page, 'staff', 'email-change-review', { title: 'Đăng ký đoàn' })
})
