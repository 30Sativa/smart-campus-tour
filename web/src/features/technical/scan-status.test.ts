import { describe, expect, it } from 'vitest'
import { formatTime } from '../../components/ui/date-time'
import type { MappingSessionView } from './api/mapping-sessions'
import { poseOnPreview, scanStatusLine } from './scan-status'
import { mappingEndReasonText } from './technical-format'

const NOW = Date.parse('2026-12-10T03:00:00Z')
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const command = (status: string, failureReason: string | null = null) => ({ status, failureReason, updatedAt: ago(1_000) })
const session = (overrides: Partial<MappingSessionView> = {}): MappingSessionView => ({
  id: 'scan-1', robotId: 'robot-5', robotCode: 'amr_05', robotDisplayName: null, areaKey: 'a', areaName: 'A', state: 'RUNNING', endReason: null,
  startedAt: ago(20_000), startedByUserId: null, startedByName: null, endedAt: null, lastPreviewAt: null, firstPreviewAt: null,
  resultMapVersionId: null, resultVersionNumber: null, robotMapRunning: false, rowVersion: 'AAAA', endNote: null,
  startCommand: command('PENDING'), stopCommand: null, lastPollAt: ago(2_000), ...overrides,
})
const scanning = (overrides: Partial<MappingSessionView> = {}) => session({
  startCommand: command('ACCEPTED'), firstPreviewAt: ago(60_000), lastPreviewAt: ago(4_000), lastMapChangeAt: ago(2_000), ...overrides,
})
const line = (overrides: Partial<MappingSessionView>) => scanStatusLine(session(overrides), NOW)

describe('scan status line', () => {
  it('says nothing for a finished session', () => {
    expect(line({ state: 'COMPLETED' })).toBeNull()
  })

  it('falls back to the earlier way for an old DTO with none of the new fields: "Đang chờ robot" from the start, then scanning', () => {
    const old = (overrides: Partial<MappingSessionView>): MappingSessionView => {
      const { startCommand: _s, stopCommand: _t, lastPollAt: _p, ...rest } = session(overrides)
      void _s; void _t; void _p
      return rest
    }
    expect(scanStatusLine(old({ startedAt: ago(20_000) }), NOW)).toEqual({ kind: 'waiting_robot', tone: 'info', text: 'Đang chờ robot (20 giây)', hint: null })
    expect(scanStatusLine(old({ startedAt: ago(65_000) }), NOW)).toEqual({
      kind: 'waiting_robot', tone: 'warn', text: 'Đang chờ robot (1 phút 5 giây)',
      hint: { before: 'Chưa nhận ảnh từ robot sau 1 phút. Kiểm', command: 'robot fleet status', after: 'trên MiniPC hoặc Hủy phiên.' },
    })
    expect(scanStatusLine(old({ firstPreviewAt: ago(30_000), lastPreviewAt: ago(5_000) }), NOW)?.text).toBe('Đang quét · ảnh mới 5 giây trước')
  })

  it('falls back the same way while the live fields are still null right after a server restart', () => {
    expect(line({ startCommand: null, lastPollAt: null, startedAt: ago(10_000) })?.text).toBe('Đang chờ robot (10 giây)')
  })

  it('waits for the MiniPC with the seconds counted from the start, and warns with the command after 60 s', () => {
    expect(line({ startedAt: ago(60_000) })).toEqual({ kind: 'waiting_command', tone: 'info', text: 'Chờ MiniPC nhận lệnh (60 giây)', hint: null })
    expect(line({ startedAt: ago(61_000), startCommand: command('DELIVERED') })).toEqual({
      kind: 'waiting_command', tone: 'warn', text: 'Chờ MiniPC nhận lệnh (61 giây)', hint: { before: 'Kiểm', command: 'robot fleet status', after: 'trên MiniPC.' },
    })
  })

  it('says the robot is turning the scan on once it accepted (or reported done), until the first picture', () => {
    expect(line({ startCommand: command('ACCEPTED') })).toMatchObject({ kind: 'enabling', text: 'Robot đang bật chế độ quét', hint: null })
    expect(line({ startCommand: command('ARRIVED') })?.kind).toBe('enabling')
  })

  it('reports the scan with the picture age and the area known so far (knownCells × resolution²)', () => {
    expect(scanStatusLine(scanning({ knownCells: 40_000, resolution: 0.05 }), NOW)?.text).toBe('Đang quét · ảnh mới 4 giây trước · đã quét 100 m²')
    expect(scanStatusLine(scanning({ knownCells: 1_234, resolution: 0.05 }), NOW)?.text).toBe('Đang quét · ảnh mới 4 giây trước · đã quét 3,1 m²')
    // Without the cell count the area is left out, not guessed.
    expect(scanStatusLine(scanning(), NOW)?.text).toBe('Đang quét · ảnh mới 4 giây trước')
  })

  it('says the robot stands still once the picture has not changed for more than 30 s', () => {
    expect(scanStatusLine(scanning({ lastMapChangeAt: ago(30_000) }), NOW)?.kind).toBe('scanning')
    expect(scanStatusLine(scanning({ lastMapChangeAt: ago(31_000) }), NOW)).toMatchObject({ kind: 'idle', tone: 'warn', text: 'Robot đứng yên quá 30 giây, bản đồ không thay đổi' })
  })

  it('says the MiniPC is lost after 30 s without a poll, since when and for how long, with what to do', () => {
    expect(line({ lastPollAt: ago(30_000) })?.kind).toBe('waiting_command')
    const lost = ago(95_000)
    expect(line({ lastPollAt: lost })).toEqual({
      kind: 'lost', tone: 'danger', text: `Mất kết nối với MiniPC từ ${formatTime(lost)} (1 phút)`, hint: { before: 'Hủy phiên rồi bắt đầu lại.' },
    })
    expect(scanStatusLine(scanning({ lastPollAt: ago(31_000), lastMapChangeAt: ago(60_000) }), NOW)?.kind).toBe('lost')
  })

  it('says the scan could not be turned on, with the robot\'s reason in words, or its code when unknown', () => {
    expect(line({ startCommand: command('FAILED', 'LAUNCH_FAILED') })).toMatchObject({ kind: 'start_failed', tone: 'danger', text: 'Không bật được chế độ quét: Robot không khởi động được chế độ quét bản đồ.' })
    expect(line({ startCommand: command('EXPIRED', 'START_TIMEOUT') })?.text).toBe('Không bật được chế độ quét: Robot không báo đã bắt đầu quét trong thời gian chờ.')
    expect(line({ startCommand: command('FAILED', 'WEIRD_THING') })?.text).toBe('Không bật được chế độ quét: Lỗi chưa rõ (mã WEIRD_THING).')
    expect(line({ startCommand: command('CANCELLED') })?.kind).toBe('start_failed')
  })

  it('says a command the bridge could not read is invalid, and to update the bridge', () => {
    expect(line({ startCommand: command('FAILED', 'BAD_COMMAND') })).toMatchObject({
      kind: 'start_failed', tone: 'danger', text: 'Không bật được chế độ quét: lệnh không hợp lệ',
      hint: { before: 'Cập nhật bridge trên MiniPC rồi bắt đầu lại.' },
    })
    expect(mappingEndReasonText('BAD_COMMAND')).toContain('Cập nhật bridge trên MiniPC rồi bắt đầu lại.')
  })

  it('says a package for a retired area was not saved, and to restore the area first', () => {
    expect(mappingEndReasonText('AREA_RETIRED')).toBe('Khu vực đã ngừng sử dụng nên gói bản đồ không được lưu. Khôi phục khu vực rồi quét lại.')
  })

  it('says it is saving while the stop runs or the session is saving', () => {
    expect(scanStatusLine(scanning({ stopCommand: command('PENDING') }), NOW)).toMatchObject({ kind: 'saving', text: 'Đang lưu và tải bản đồ lên' })
    expect(scanStatusLine(scanning({ state: 'SAVING' }), NOW)?.kind).toBe('saving')
    expect(scanStatusLine(scanning({ stopCommand: command('FAILED') }), NOW)?.kind).toBe('scanning')
  })

  it('says the MiniPC is lost, not saving, when the stop runs but the MiniPC stopped polling for more than 30 s', () => {
    const lost = ago(45_000)
    expect(scanStatusLine(scanning({ stopCommand: command('DELIVERED'), lastPollAt: lost }), NOW)).toMatchObject({ kind: 'lost', text: `Mất kết nối với MiniPC từ ${formatTime(lost)} (45 giây)` })
    expect(scanStatusLine(scanning({ state: 'SAVING', lastPollAt: lost }), NOW)?.kind).toBe('lost')
  })

  it('picks the first that holds: start failed > lost > saving > waiting > enabling > standing still > scanning', () => {
    const lostPoll = ago(40_000)
    expect(line({ startCommand: command('FAILED', 'x'), state: 'SAVING', lastPollAt: lostPoll })?.kind).toBe('start_failed')
    expect(scanStatusLine(scanning({ state: 'SAVING', lastPollAt: lostPoll }), NOW)?.kind).toBe('lost')
    expect(scanStatusLine(scanning({ state: 'SAVING', lastPollAt: ago(5_000) }), NOW)?.kind).toBe('saving')
    expect(line({ lastPollAt: lostPoll, startedAt: ago(90_000) })?.kind).toBe('lost')
    expect(line({ startedAt: ago(90_000), firstPreviewAt: ago(1_000) })?.kind).toBe('waiting_command')
    expect(line({ startCommand: command('ACCEPTED'), lastMapChangeAt: ago(60_000) })?.kind).toBe('enabling')
  })
})

describe('robot on the preview', () => {
  const image = { width: 50, height: 25, capturedAt: null, gridWidth: 100, gridHeight: 50, originX: -2, originY: -1, cellsPerPixel: 2 }
  const placed = { previewImage: image, resolution: 0.05 }
  it('turns the pose into percent of the picture (cellsPerPixel, y flipped), and the heading into a screen turn', () => {
    // x: (1 + 2) / 0.05 / 2 = 30 of 50 px; y: 25 − (0.5 + 1) / 0.05 / 2 = 10 of 25 px from the top.
    expect(poseOnPreview(session({ ...placed, robotPose: { x: 1, y: 0.5, yaw: Math.PI / 2 } }))).toEqual({ left: 60, top: 40, rotate: -90 })
  })
  it('draws nothing without a pose, without the grid placement (older robot), or off the picture', () => {
    expect(poseOnPreview(session({ ...placed, robotPose: null }))).toBeNull()
    expect(poseOnPreview(session({ robotPose: { x: 1, y: 1, yaw: 0 }, resolution: 0.05 }))).toBeNull()
    expect(poseOnPreview(session({ resolution: 0.05, robotPose: { x: 1, y: 1, yaw: 0 }, previewImage: { ...image, originX: null, originY: null, cellsPerPixel: null, gridWidth: null, gridHeight: null } }))).toBeNull()
    expect(poseOnPreview(session({ ...placed, robotPose: { x: 10, y: 0, yaw: 0 } }))).toBeNull()
  })
})
