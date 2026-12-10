import { expect, test, type WebSocketRoute } from '@playwright/test'
import { mockApi, ok } from './support/mock-api'
import { OPEN_TOUR_ID, openTour, representativeHandlers, rosterXlsx } from './fixtures/representative'
import { E2E_API_ORIGIN } from './support/constants'

test('Staff capacity changes reach an open Representative draft without reloading', async ({ page }) => {
  let tour = { ...openTour }
  let socket: WebSocketRoute | undefined
  let connected = false
  await mockApi(page, 'Representative', representativeHandlers())
  await page.route(`${E2E_API_ORIGIN}/api/representative/tours/${OPEN_TOUR_ID}`, route => route.fulfill({ json: ok(tour) }))
  await page.route(`${E2E_API_ORIGIN}/hubs/representative-tours/negotiate*`, route => route.fulfill({ json: {
    negotiateVersion: 1, connectionId: 'rep-tours', connectionToken: 'rep-tours',
    availableTransports: [{ transport: 'WebSockets', transferFormats: ['Text', 'Binary'] }],
  } }))
  await page.routeWebSocket(/\/hubs\/representative-tours/, ws => {
    socket = ws
    ws.onMessage(message => {
      if (typeof message === 'string' && message.includes('"protocol"')) {
        ws.send('{}\u001e')
        connected = true
      }
    })
  })
  await page.goto(`/dai-dien/buoi/${OPEN_TOUR_ID}/dang-ky`)
  await expect.poll(() => connected).toBe(true)
  await page.getByLabel('Tên trường').fill('THPT Lê Quý Đôn')
  await page.getByLabel('Tên đoàn').fill('Bản nháp đang nhập')
  await page.getByLabel('Người liên hệ').fill('Phạm Thu Hà')
  await page.getByLabel('Email liên hệ').fill('thuha.pham@lqd.edu.vn')
  await page.getByRole('button', { name: 'Tiếp tục' }).click()
  await page.getByLabel('Chọn file Excel danh sách lời mời').setInputFiles({
    name: 'danh-sach.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: rosterXlsx(),
  })
  await page.getByRole('button', { name: 'Xác nhận sử dụng danh sách này' }).click()
  await expect(page.getByText('Còn 9/12 chỗ')).toBeVisible()

  // Simulate the server's committed Staff capacity change and actual SignalR wire message.
  tour = { ...tour, capacity: 5, remainingSeats: 2, rowVersion: 'rv-capacity-reduced' }
  socket!.send('{"type":1,"target":"TourUpdated","arguments":[]}\u001e')
  await expect(page.getByText('Còn 2/5 chỗ')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Vượt số chỗ còn lại' })).toContainText('Danh sách có 3 dòng')
  await page.getByRole('button', { name: 'Tiếp tục' }).click()
  await expect(page.getByRole('alert')).toContainText('Tour chỉ còn 2 chỗ')
  await page.screenshot({ path: 'e2e-results/representative-capacity-reduced.png', fullPage: true })

  tour = { ...tour, capacity: 15, remainingSeats: 12, rowVersion: 'rv-capacity-increased' }
  socket!.send('{"type":1,"target":"TourUpdated","arguments":[]}\u001e')
  await expect(page.getByText('Còn 12/15 chỗ')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText(/Đã xác nhận 3 dòng lời mời/)).toBeVisible()
  await page.getByRole('button', { name: 'Quay lại bước trước' }).click()
  await expect(page.getByLabel('Tên đoàn')).toHaveValue('Bản nháp đang nhập')
  await expect(page.getByLabel('Email liên hệ')).toHaveValue('thuha.pham@lqd.edu.vn')
  await page.screenshot({ path: 'e2e-results/representative-capacity-increased.png', fullPage: true })
})
