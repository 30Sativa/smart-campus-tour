import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './support/mock-api'
import { STUDENT_TOUR_ID, viewerTwinBallotHandlers, viewerTwinEndedHandlers, viewerTwinHandlers, viewerTwinWaitingHandlers } from './fixtures/student'

/**
 * ADR-0091: the Viewer's 3D Twin on the running Tour page. The scene itself is WebGL and is only looked at in the
 * screenshots; these checks cover where the Twin sits, when its model is downloaded, the stop card and what the page
 * asks the API (its own Tour only, never a robot command).
 */

// Software WebGL on the two-worker CI runner makes every step here slow: the desktop runs load the scene more than
// once and ran out of the 120 s default part-way through, at a different step each run. More time, same checks.
test.describe.configure({ timeout: 360_000 })

const glbRequests = (page: Page) => {
  const seen: string[] = []
  page.on('request', request => { if (/\.glb(\?|$)/.test(request.url())) seen.push(request.url()) })
  return seen
}

/** Everything the page asked the API is the Student's own Tour (or the anonymous auth probe); nothing writes to a robot. */
function expectOnlyOwnTour(requests: string[]) {
  const own = `/api/student/tours/${STUDENT_TOUR_ID}/`
  for (const request of requests) {
    const [method, path] = request.split(' ')
    if (method === 'OPTIONS' || path.startsWith('/api/auth/') || path.startsWith('/hubs/')) continue
    expect(path.startsWith(own), `${request} is outside this Tour`).toBe(true)
    expect(path, `${request} looks like a robot command`).not.toMatch(/command|robot\/|dispatch|next|retry|hold/i)
  }
}

/**
 * Headless Chromium draws WebGL in software at one to four frames a second, which the slow-device guard (ADR-0091)
 * rightly reads as too slow and swaps the Twin for the 2D map within seconds. The layout checks need the Twin to stay,
 * so every animation frame here advances the page clock by 0.6 s: each frame then reads as an idle gap the guard does
 * not count, and animations simply land sooner. The guard itself is covered by its unit tests.
 *
 * Frames are also spaced at least FRAME_GAP_MS apart. The live Twin never idles (the driving robot's pulse ring asks
 * for the next frame every frame), and headless Chromium reads each software-GL frame back on the page's main thread
 * (ReadPixels in the layer commit), which since the full-window Twin takes most of a second. Back to back, those frames
 * kept the main thread busy all the time: every click and check waited on one, and the longest test ran out of time
 * at a different step each run. The gap leaves the page idle between frames.
 */
const FRAME_GAP_MS = 1500

async function keepTwinOnSoftwareGl(page: Page) {
  await page.addInitScript(gap => {
    let ahead = 0
    let last = -Infinity
    let next = 0
    const now = performance.now.bind(performance)
    const frame = window.requestAnimationFrame.bind(window)
    const cancelFrame = window.cancelAnimationFrame.bind(window)
    // A waiting frame is a timeout (stored negative) until its turn, then a native frame: one id cancels either.
    const pending = new Map<number, number>()
    performance.now = () => now() + ahead
    window.requestAnimationFrame = callback => {
      const id = ++next
      const draw = () => pending.set(id, frame(time => {
        pending.delete(id)
        last = now()
        ahead += 600
        callback(time + ahead)
      }))
      const wait = last + gap - now()
      if (wait > 0) pending.set(id, -window.setTimeout(draw, wait))
      else draw()
      return id
    }
    window.cancelAnimationFrame = id => {
      const handle = pending.get(id)
      if (handle === undefined) return
      pending.delete(id)
      if (handle < 0) window.clearTimeout(-handle)
      else cancelFrame(handle)
    }
  }, FRAME_GAP_MS)
}

async function waitForScene(page: Page, name = 'Bản đồ 3D', robot = true) {
  const twin = page.getByRole('region', { name })
  // Off screen the Twin draws no frame (frameloop 'never'), so bring it into view first.
  await twin.scrollIntoViewIfNeeded()
  await expect(twin.getByRole('img', { name: robot ? 'Bản đồ 3D với 3 điểm dừng, có robot dẫn tour' : 'Bản đồ 3D với 3 điểm dừng' })).toBeVisible()
  await expect(twin.locator('canvas')).toBeVisible()
  await expect(page.getByText('Đang tải bản đồ 3D…')).toHaveCount(0, { timeout: 60_000 })
  // The campus model fades in and the camera flies to the robot: give the last frames time to land.
  await page.waitForTimeout(2500)
  return twin
}

// Under 1200px (a tablet on its side) the page floats over the Twin; from 1200px it is a console (next test).
test('tablet landscape: the Twin is the main view and the robot camera floats in a lens tied to the robot', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 768 })
  const api = await mockApi(page, null, viewerTwinHandlers)
  const glb = glbRequests(page)
  await keepTwinOnSoftwareGl(page)
  await page.goto(`/tour/${STUDENT_TOUR_ID}`)
  const twin = await waitForScene(page)
  expect(glb.length).toBeGreaterThan(0)
  await expect(twin.getByRole('toolbar', { name: 'Điều khiển góc nhìn bản đồ 3D' })).toBeVisible()
  // The Twin is the map: no 2D map tab beside it.
  await expect(page.getByRole('tab', { name: /Bản đồ 2D/ })).toHaveCount(0)
  const lens = page.getByRole('region', { name: 'Video trực tiếp từ camera robot' })
  await expect(lens).toBeVisible()
  const stage = await twin.boundingBox()
  const small = await lens.boundingBox()
  expect(small!.width).toBeLessThan(stage!.width / 2)
  // Owner update 09/12/2026: the Twin fills the window; the header, the lens and the panel float over it.
  expect(stage!.width).toBeGreaterThan(1050)
  expect(stage!.height).toBeGreaterThan(700)
  await expect(page.locator('.st-tw')).not.toHaveAttribute('data-layout', 'console')
  const header = await page.locator('.st-header__inner').boundingBox()
  expect(small!.y).toBeGreaterThan(header!.y + header!.height)
  // Once the scene has placed the robot, a dotted line runs from the lens to it.
  await expect(page.locator('.st-tw__leader path')).toHaveAttribute('d', /^M/)
  await page.screenshot({ path: 'e2e-results/viewer-twin-1100.png' })

  // The side panel folds to a rail of tab icons and a tab opens it again.
  const panel = page.getByRole('region', { name: 'Thông tin buổi tham quan' })
  const wide = (await panel.boundingBox())!.width
  await page.getByRole('button', { name: 'Thu gọn bảng bên' }).click()
  // The click lands at once; the width follows a CSS transition, whose frames a busy software-GL runner can starve.
  await expect(page.locator('.st-tw')).toHaveAttribute('data-panel', 'rail')
  await expect.poll(async () => (await panel.boundingBox())!.width, { timeout: 30_000 }).toBeLessThan(100)
  await expect(panel.getByRole('tab', { name: 'Lộ trình' })).toBeVisible()
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'e2e-results/viewer-twin-1100-rail.png' })
  await panel.getByRole('tab', { name: 'Lộ trình' }).click()
  await expect(page.locator('.st-tw')).not.toHaveAttribute('data-panel', 'rail')
  await expect.poll(async () => (await panel.boundingBox())!.width, { timeout: 30_000 }).toBeGreaterThan(wide - 2)
  await expect(panel.getByRole('tabpanel', { name: /Lộ trình/ })).toBeVisible()
  await panel.getByRole('tab', { name: 'Thuyết minh' }).click()

  // Swapping trades the two boxes in place: the same player and the same scene, so the stream does not reconnect.
  await lens.locator('.st-video').evaluate(element => element.setAttribute('data-kept', 'yes'))
  await page.getByRole('button', { name: 'Đổi chỗ video và bản đồ' }).click()
  await expect(lens.locator('.st-video')).toHaveAttribute('data-kept', 'yes')
  await expect(twin.locator('canvas')).toHaveCount(1)
  expect((await lens.boundingBox())!.width).toBeGreaterThan(stage!.width * 0.9)
  await expect(page.locator('.st-tw__leader path')).toHaveAttribute('d', '')
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'e2e-results/viewer-twin-1100-swapped.png' })
  await page.getByRole('button', { name: 'Đổi chỗ video và bản đồ' }).click()

  // Folding the camera leaves one button to bring it back.
  await page.getByRole('button', { name: 'Thu nhỏ video' }).click()
  await expect(lens).toBeHidden()
  await page.getByRole('button', { name: 'Hiện camera robot' }).click()
  await expect(lens).toBeVisible()
  await expect(lens.locator('.st-video')).toHaveAttribute('data-kept', 'yes')

  // Turning 3D off brings back the video-first page with the 2D map tab; the choice is kept for this Tour.
  await twin.getByRole('button', { name: 'Tắt bản đồ 3D' }).click()
  await expect(page.getByRole('region', { name: 'Bản đồ 3D' })).toHaveCount(0)
  await page.reload()
  // ADR-0091 update 2026-12-10: the mode switch above the picture keeps "Xem nhẹ" too.
  await expect(page.getByRole('group', { name: 'Chế độ xem' }).getByRole('button', { name: 'Xem nhẹ' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('tab', { name: /Bản đồ 2D/ }).click()
  await expect(page.getByLabel('Bản đồ 2D').getByRole('button', { name: 'Xem 3D' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Bản đồ 3D' })).toHaveCount(0)
  expectOnlyOwnTour(api.requests)
})

test('console: from 1200px the stop, the route and the event log on the left, the Twin in the middle, the camera and the tabs on the right, light and dark', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const api = await mockApi(page, null, viewerTwinBallotHandlers())
  await keepTwinOnSoftwareGl(page)
  await page.goto(`/tour/${STUDENT_TOUR_ID}`)
  const twin = await waitForScene(page)
  await expect(page.locator('.st-tw')).toHaveAttribute('data-layout', 'console')
  // Owner update 10/12/2026: nothing floats over the Twin; it has the middle column to itself.
  const side = page.getByRole('complementary', { name: 'Hành trình buổi tham quan' })
  const panel = page.getByRole('region', { name: 'Thông tin buổi tham quan' })
  const lens = page.getByRole('region', { name: 'Video trực tiếp từ camera robot' })
  const [sideBox, twinBox, panelBox, lensBox] = await Promise.all([side, twin, panel, lens].map(async l => (await l.boundingBox())!))
  expect(twinBox.x).toBeGreaterThanOrEqual(sideBox.x + sideBox.width)
  expect(panelBox.x).toBeGreaterThanOrEqual(twinBox.x + twinBox.width)
  expect(lensBox.x).toBeGreaterThanOrEqual(twinBox.x + twinBox.width)
  expect(lensBox.y + lensBox.height).toBeLessThanOrEqual(panelBox.y)
  expect(twinBox.width).toBeGreaterThan(600)
  await expect(page.locator('.st-tw__leader')).toBeHidden()
  await expect(side.getByRole('progressbar', { name: 'Tiến độ hành trình' })).toBeVisible()
  await expect(side.getByRole('region', { name: 'Lộ trình' }).getByText('Bạn đang ở đây')).toBeVisible()
  await expect(panel.getByRole('tab', { name: 'Lộ trình' })).toHaveCount(0)
  const feed = side.getByRole('region', { name: 'Dòng sự kiện' })
  const mine = feed.getByRole('list', { name: 'Hoạt động của bạn' })
  await expect(mine).toBeVisible()
  await expect(feed.getByText('Bạn đã vào xem buổi tham quan')).toBeVisible()
  await expect(feed.getByText('Đang mở bầu chọn điểm đến tiếp theo')).toBeVisible()
  await expect(twin.getByRole('button', { name: 'Theo robot' })).toBeVisible()
  await page.screenshot({ path: 'e2e-results/viewer-layout-1366-light.png' })

  // Swapping still trades the two boxes in place: the video takes the middle, the Twin the camera card.
  await lens.locator('.st-video').evaluate(element => element.setAttribute('data-kept', 'yes'))
  await page.getByRole('button', { name: 'Đổi chỗ video và bản đồ' }).click()
  await expect(lens.locator('.st-video')).toHaveAttribute('data-kept', 'yes')
  await expect(twin.locator('canvas')).toHaveCount(1)
  await expect.poll(async () => (await lens.boundingBox())!.width).toBeGreaterThan(600)
  await page.getByRole('button', { name: 'Đổi chỗ video và bản đồ' }).click()
  await expect.poll(async () => (await twin.boundingBox())!.width).toBeGreaterThan(600)

  // A vote cast on the map is told in the strip and counted in the activity chips.
  await twin.getByRole('button', { name: 'Bầu Khu thực hành' }).click()
  await expect(feed.getByText('Bạn đã bầu cho Khu thực hành')).toBeVisible()
  await expect(mine.getByText('lần bầu chọn').locator('..')).toContainText('1')

  // The header switches to the dark theme, and the choice survives a reload.
  await page.getByRole('button', { name: 'Chuyển sang giao diện tối' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.reload()
  await waitForScene(page)
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.getByRole('button', { name: 'Chuyển sang giao diện sáng' })).toBeVisible()
  await page.screenshot({ path: 'e2e-results/viewer-layout-1366-dark.png' })

  // A phone keeps the Twin and the sheet: the strip is a toast of the newest event only, without the activity chips.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('tab', { name: /Bản đồ 2D/ }).click()
  await page.getByLabel('Bản đồ 2D').getByRole('button', { name: 'Xem 3D' }).click()
  await waitForScene(page)
  // Below 1200px the left column is gone and the strip floats over the Twin again (its toast fades after 3.6 s).
  await expect(side).toHaveCount(0)
  const strip = page.getByRole('region', { name: 'Dòng sự kiện' })
  await expect(strip.locator('ol > li')).not.toHaveCount(0)
  await expect(strip.getByRole('list', { name: 'Hoạt động của bạn' })).toBeHidden()
  await expect(strip.locator('ol > li').nth(1)).toBeHidden()
  await page.screenshot({ path: 'e2e-results/viewer-layout-390-dark.png' })
  expectOnlyOwnTour(api.requests)
})

test('phone: the 2D map first, and no 3D model is downloaded before "Xem 3D"', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const api = await mockApi(page, null, viewerTwinHandlers)
  const glb = glbRequests(page)
  await keepTwinOnSoftwareGl(page)
  await page.goto(`/tour/${STUDENT_TOUR_ID}`)
  await page.getByRole('tab', { name: /Bản đồ 2D/ }).click()
  const open3d = page.getByLabel('Bản đồ 2D').getByRole('button', { name: 'Xem 3D' })
  await expect(open3d).toBeVisible()
  await expect(page.getByRole('region', { name: 'Bản đồ 3D' })).toHaveCount(0)
  await page.screenshot({ path: 'e2e-results/viewer-twin-390-2d.png' })
  expect(glb).toEqual([])

  // "Xem 3D" makes the Twin the whole screen, with the camera top left and the panel as a sheet along the bottom.
  await open3d.click()
  const twin = await waitForScene(page)
  expect(glb.length).toBeGreaterThan(0)
  const lens = page.getByRole('region', { name: 'Video trực tiếp từ camera robot' })
  await expect(lens).toBeVisible()
  const grab = page.getByRole('button', { name: 'Mở bảng thông tin' })
  await expect(grab).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('tabpanel')).toBeHidden()
  await page.screenshot({ path: 'e2e-results/viewer-twin-390-3d.png' })

  // A tab opens the sheet all the way over the Twin; the handle folds it back.
  const root = page.locator('.st-tw')
  await page.getByRole('tab', { name: /Lộ trình/ }).click()
  await expect(root).toHaveAttribute('data-sheet', 'full')
  await expect(page.getByRole('tabpanel', { name: /Lộ trình/ })).toBeVisible()
  await page.screenshot({ path: 'e2e-results/viewer-twin-390-sheet.png' })
  await page.getByRole('button', { name: 'Thu gọn bảng thông tin' }).click()
  await expect(page.getByRole('tabpanel', { name: /Lộ trình/ })).toBeHidden()

  // A tap on the handle opens half way; dragging it up lets go at the nearest height.
  await grab.click()
  await expect(root).toHaveAttribute('data-sheet', 'half')
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'e2e-results/viewer-twin-390-half.png' })
  const handle = (await page.locator('.st-tw__grab').boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2, 60, { steps: 8 })
  await page.mouse.up()
  await expect(root).toHaveAttribute('data-sheet', 'full')
  await page.locator('.st-tw__grab').click()
  await expect(root).toHaveAttribute('data-sheet', 'peek')

  await twin.getByRole('button', { name: 'Tắt bản đồ 3D' }).click()
  await page.getByRole('tab', { name: /Bản đồ 2D/ }).click()
  await expect(page.getByLabel('Bản đồ 2D').getByRole('button', { name: 'Xem 3D' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  expectOnlyOwnTour(api.requests)
})

test('ballot: each candidate is voted for on the 3D map, the panel lists it under the tabs with "Thuyết minh", and the phone sheet calls it', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const api = await mockApi(page, null, viewerTwinBallotHandlers())
  await keepTwinOnSoftwareGl(page)
  await page.goto(`/tour/${STUDENT_TOUR_ID}`)
  const twin = await waitForScene(page)
  const panel = page.getByRole('region', { name: 'Thông tin buổi tham quan' })
  const choice = panel.getByRole('button', { name: /Khu thực hành/ }).first()
  await expect(choice).toBeVisible()
  expect((await choice.boundingBox())!.y).toBeGreaterThan((await panel.getByRole('tablist').boundingBox())!.y)
  // Another tab gets the whole panel; a bar jumps back to the open ballot.
  await panel.getByRole('tab', { name: 'Hướng dẫn viên' }).click()
  await expect(choice).toBeHidden()
  await panel.getByRole('button', { name: /Xem phiếu bầu/ }).click()
  await expect(panel.getByRole('tab', { name: 'Thuyết minh' })).toHaveAttribute('aria-selected', 'true')
  await expect(choice).toBeVisible()

  // The camera draws back from the robot to show the candidate, and the candidate carries its own vote button.
  await expect(twin.getByRole('button', { name: 'Theo robot' })).toHaveAttribute('aria-pressed', 'false')
  const onMap = twin.getByRole('button', { name: 'Bầu Khu thực hành' })
  await expect(onMap).toBeVisible()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: 'e2e-results/viewer-twin-ballot-1366.png' })
  await onMap.click()
  await expect(twin.getByRole('button', { name: 'Đã bầu Khu thực hành' })).toHaveAttribute('aria-pressed', 'true')
  expect(api.requests).toContain(`PUT /api/student/tours/${STUDENT_TOUR_ID}/vote`)
  await expect(panel.getByText('Bạn đã bầu Khu thực hành.')).toBeVisible()
  // The vote it holds stays at full strength and casts nothing a second time.
  await twin.getByRole('button', { name: 'Đã bầu Khu thực hành' }).click()
  expect(api.requests.filter(request => request.startsWith('PUT '))).toHaveLength(1)
  await page.screenshot({ path: 'e2e-results/viewer-twin-ballot-1366-voted.png' })

  // On a phone the sheet's peek has no room for the ballot: one call opens the sheet on it.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('tab', { name: /Bản đồ 2D/ }).click()
  await page.getByLabel('Bản đồ 2D').getByRole('button', { name: 'Xem 3D' }).click()
  await waitForScene(page)
  await expect(page.getByRole('button', { name: 'Mở bảng thông tin' })).toHaveAttribute('aria-expanded', 'false')
  await expect(choice).toBeHidden()
  await page.screenshot({ path: 'e2e-results/viewer-twin-ballot-390-peek.png' })
  // The vote is on the map itself, above the sheet's peek.
  await expect(page.getByRole('button', { name: 'Đã bầu Khu thực hành' })).toBeVisible()
  await page.getByRole('button', { name: /Mở phiếu bầu/ }).click()
  await expect(choice).toBeVisible()
  await page.screenshot({ path: 'e2e-results/viewer-twin-ballot-390.png' })
  expectOnlyOwnTour(api.requests)
})

/** The header's theme button, so each screenshot pair shows the same screen light and dark. */
async function toDark(page: Page) {
  await page.getByRole('button', { name: 'Chuyển sang giao diện tối' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.waitForTimeout(400)
}

test('waiting room: the route preview stays folded, with no 3D download, until opened; then it fills the window', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const api = await mockApi(page, null, viewerTwinWaitingHandlers)
  const glb = glbRequests(page)
  await keepTwinOnSoftwareGl(page)
  await page.goto(`/tour/${STUDENT_TOUR_ID}`)
  const preview = page.getByRole('region', { name: 'Xem trước tuyến' })
  await expect(preview.getByRole('button', { name: 'Mở bản đồ 3D' })).toBeVisible()
  await expect(page.locator('.st-tw')).toHaveCount(0)
  expect(glb).toEqual([])
  await page.screenshot({ path: 'e2e-results/viewer-twin-waiting-1366-folded.png' })

  // Owner update 09/12/2026: opened, the Twin fills the window; the countdown floats in the camera lens and the tabs in
  // a panel on the right.
  await preview.getByRole('button', { name: 'Mở bản đồ 3D' }).click()
  const twin = await waitForScene(page, 'Xem trước tuyến', false)
  expect(glb.length).toBeGreaterThan(0)
  await expect(twin.getByRole('button', { name: 'Theo robot' })).toHaveCount(0)
  const stage = (await twin.boundingBox())!
  expect(stage.width).toBeGreaterThan(1300)
  expect(stage.height).toBeGreaterThan(700)
  const header = (await page.locator('.st-header__inner').boundingBox())!
  const lens = page.getByRole('region', { name: 'Camera robot' })
  await expect(lens.getByRole('timer')).toBeVisible()
  const lensBox = (await lens.boundingBox())!
  expect(lensBox.y).toBeGreaterThan(header.y + header.height)
  expect(lensBox.width).toBeLessThan(stage.width / 2)
  const panel = page.getByRole('region', { name: 'Phòng chờ' })
  await expect(panel.getByRole('heading', { name: 'Bạn đã vào phòng chờ' })).toBeVisible()
  await expect(panel.getByRole('tab', { name: /Chuẩn bị/ })).toBeVisible()
  expect((await panel.boundingBox())!.x).toBeGreaterThan(stage.width / 2)
  await page.screenshot({ path: 'e2e-results/viewer-twin-waiting-1366-light.png' })
  await toDark(page)
  await page.screenshot({ path: 'e2e-results/viewer-twin-waiting-1366-dark.png' })

  // The lens and the panel fold out of the way; closing the map brings back the waiting room as it was.
  await page.getByRole('button', { name: 'Thu nhỏ khung camera' }).click()
  await expect(lens).toBeHidden()
  await page.getByRole('button', { name: 'Hiện camera robot' }).click()
  await expect(lens).toBeVisible()
  await page.getByRole('button', { name: 'Thu gọn bảng bên' }).click()
  await expect.poll(async () => (await panel.boundingBox())!.width).toBeLessThan(100)
  await panel.getByRole('tab', { name: /Chuẩn bị/ }).click()
  await expect.poll(async () => (await panel.boundingBox())!.width).toBeGreaterThan(200)
  await twin.getByRole('button', { name: 'Thu gọn bản đồ 3D' }).click()
  await expect(preview.getByRole('button', { name: 'Mở bản đồ 3D' })).toBeVisible()
  await expect(page.locator('.st-tw')).toHaveCount(0)
  expectOnlyOwnTour(api.requests)
})

test('waiting room on a phone: the opened preview fills the screen above a sheet, light and dark', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const api = await mockApi(page, null, viewerTwinWaitingHandlers)
  const glb = glbRequests(page)
  await keepTwinOnSoftwareGl(page)
  await page.goto(`/tour/${STUDENT_TOUR_ID}`)
  const open = page.getByRole('region', { name: 'Xem trước tuyến' }).getByRole('button', { name: 'Mở bản đồ 3D' })
  await open.scrollIntoViewIfNeeded()
  expect(glb).toEqual([])
  await open.click()
  const twin = await waitForScene(page, 'Xem trước tuyến', false)
  expect((await twin.boundingBox())!.width).toBeGreaterThan(380)
  await expect(page.getByRole('region', { name: 'Camera robot' }).getByRole('timer')).toBeVisible()
  const root = page.locator('.st-tw')
  await expect(root).toHaveAttribute('data-sheet', 'peek')
  await page.screenshot({ path: 'e2e-results/viewer-twin-waiting-390-light.png' })
  await page.getByRole('button', { name: 'Mở phòng chờ' }).click()
  await expect(root).toHaveAttribute('data-sheet', 'half')
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'e2e-results/viewer-twin-waiting-390-half.png' })
  await page.getByRole('button', { name: 'Thu gọn phòng chờ' }).click()
  await toDark(page)
  await page.screenshot({ path: 'e2e-results/viewer-twin-waiting-390-dark.png' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  expectOnlyOwnTour(api.requests)
})

test('end screen: recap and journey action fit on desktop and mobile', async ({ page }) => {
  await mockApi(page, null, viewerTwinEndedHandlers)
  await keepTwinOnSoftwareGl(page)
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`/tour/${STUDENT_TOUR_ID}`)
    await expect(page.getByRole('heading', { name: 'Hoàn thành chuyến tham quan!' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Điểm dừng trong tour' }).getByRole('listitem')).toHaveCount(3)
    await expect(page.getByRole('button', { name: 'Mở bản đồ 3D' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `e2e-results/student-tour-end-${width}.png`, fullPage: true, animations: 'disabled' })
  }
  await toDark(page)
  await page.screenshot({ path: 'e2e-results/student-tour-end-390-dark.png', fullPage: true, animations: 'disabled' })
})

test('end screen: "Hành trình của bạn" fills the window and replays the stops the Tour went through', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const api = await mockApi(page, null, viewerTwinEndedHandlers)
  const glb = glbRequests(page)
  await keepTwinOnSoftwareGl(page)
  await page.goto(`/tour/${STUDENT_TOUR_ID}`)
  const journey = page.getByRole('region', { name: 'Hành trình của bạn' })
  await expect(journey.getByRole('button', { name: 'Mở bản đồ 3D' })).toBeVisible()
  expect(glb).toEqual([])
  await journey.getByRole('button', { name: 'Mở bản đồ 3D' }).click()
  const twin = await waitForScene(page, 'Hành trình của bạn', false)
  const stage = (await twin.boundingBox())!
  expect(stage.width).toBeGreaterThan(1300)
  // The result card floats on the left, where its text starts, and keeps the way out.
  const panel = page.getByRole('region', { name: 'Kết quả buổi tham quan' })
  await expect(panel).toBeVisible()
  expect((await panel.boundingBox())!.x).toBeLessThan(stage.width / 2)
  await expect(twin.getByText('Bạn đã đi qua 3 điểm dừng.')).toBeVisible()
  // The replay moves on every 2 s (REPLAY_STEP_MS). On a busy software-GL runner a check alone can take longer, and
  // the page clock running in real time then carried the replay past a stop before it was looked at. Hold the clock
  // and step it: each stop stays up until the test moves on.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await twin.getByRole('button', { name: 'Xem lại hành trình' }).click()
  await expect(twin.getByText('Điểm 1/3: Sảnh chính')).toBeVisible()
  await page.clock.runFor(2000)
  await expect(twin.getByText('Điểm 2/3: Thư viện')).toBeVisible()
  await page.clock.resume()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'e2e-results/viewer-twin-journey-1366-light.png' })
  await toDark(page)
  await page.screenshot({ path: 'e2e-results/viewer-twin-journey-1366-dark.png' })
  await twin.getByRole('button', { name: 'Thu gọn bản đồ 3D' }).click()
  await expect(journey.getByRole('button', { name: 'Mở bản đồ 3D' })).toBeVisible()
  await expect(page.locator('.st-tw')).toHaveCount(0)
  expectOnlyOwnTour(api.requests)
})

test('end screen on a phone: the journey above a half sheet with the result, light and dark', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const api = await mockApi(page, null, viewerTwinEndedHandlers)
  await keepTwinOnSoftwareGl(page)
  await page.goto(`/tour/${STUDENT_TOUR_ID}`)
  const open = page.getByRole('region', { name: 'Hành trình của bạn' }).getByRole('button', { name: 'Mở bản đồ 3D' })
  await open.scrollIntoViewIfNeeded()
  await open.click()
  await waitForScene(page, 'Hành trình của bạn', false)
  await expect(page.locator('.st-tw')).toHaveAttribute('data-sheet', 'half')
  await expect(page.getByRole('region', { name: 'Kết quả buổi tham quan' })).toBeVisible()
  await page.screenshot({ path: 'e2e-results/viewer-twin-journey-390-light.png' })
  await toDark(page)
  await page.screenshot({ path: 'e2e-results/viewer-twin-journey-390-dark.png' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  expectOnlyOwnTour(api.requests)
})

test('desktop: AI chat keeps the composer visible and wraps suggested questions', async ({ page }) => {
  await page.setViewportSize({ width: 1536, height: 800 })
  await mockApi(page, null, viewerTwinHandlers)
  await keepTwinOnSoftwareGl(page)
  await page.goto(`/tour/${STUDENT_TOUR_ID}`)
  await waitForScene(page)

  await page.getByRole('tab', { name: 'Hỏi AI' }).click()
  const thread = page.getByRole('log', { name: 'Cuộc trò chuyện với Trợ lý AI' })
  const input = page.getByRole('textbox', { name: 'Câu hỏi cho Trợ lý AI' })
  const send = page.getByRole('button', { name: 'Gửi câu hỏi' })
  await input.fill('Robot dùng cảm biến gì?')
  await send.click()
  await expect(thread.getByText('Robot dùng cảm biến LiDAR')).toBeVisible()
  await expect(input).toBeFocused()
  await expect(send).toBeInViewport()
  expect((await thread.boundingBox())?.height ?? 0).toBeGreaterThan(160)

  await page.getByRole('button', { name: 'Câu hỏi gợi ý' }).click()
  const suggestions = page.getByRole('group', { name: 'Câu hỏi gợi ý' })
  expect(await suggestions.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await expect(send).toBeInViewport()
  await page.screenshot({ path: 'e2e-results/viewer-twin-ai-chat.png' })

  await page.getByRole('button', { name: 'Câu hỏi gợi ý' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Xem 3D', exact: true }).click()
  await page.getByRole('tab', { name: 'Hỏi AI' }).click()
  await expect(input).toBeInViewport()
  await expect(send).toBeInViewport()
  expect(await thread.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await page.screenshot({ path: 'e2e-results/viewer-twin-ai-chat-phone.png' })
})

test('keyboard: the view controls and every stop are reachable without a mouse', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await mockApi(page, null, viewerTwinHandlers)
  await keepTwinOnSoftwareGl(page)
  await page.goto(`/tour/${STUDENT_TOUR_ID}`)
  const twin = await waitForScene(page)

  const follow = twin.getByRole('button', { name: 'Theo robot' })
  await follow.focus()
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Tab')
  const wide = twin.getByRole('button', { name: 'Toàn cảnh' })
  await expect(wide).toBeFocused()
  await page.keyboard.press('Space')
  await expect(wide).toHaveAttribute('aria-pressed', 'true')
  await expect(follow).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Tab')
  await expect(twin.getByRole('button', { name: 'Từ trên cao' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(twin.getByRole('button', { name: 'Ẩn tên điểm dừng' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(twin.getByRole('button', { name: 'Tắt bản đồ 3D' })).toBeFocused()

  // The 3D stops are pointer targets; the list under the scene opens the same card.
  const stops = twin.getByRole('list', { name: 'Các điểm dừng trên bản đồ 3D' })
  await stops.getByRole('button', { name: 'Sảnh chính, xem thông tin điểm' }).focus()
  await page.keyboard.press('Tab')
  const library = stops.getByRole('button', { name: 'Thư viện, xem thông tin điểm' })
  await expect(library).toBeFocused()
  await page.keyboard.press('Enter')
  const card = page.getByRole('dialog', { name: 'Thư viện' })
  await expect(card).toBeVisible()
  await expect(card).toBeFocused()
  await page.screenshot({ path: 'e2e-results/viewer-twin-card-1366.png' })
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
})
