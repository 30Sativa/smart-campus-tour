import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/client'
import { credentialStatusLine, deploymentErrorText, fleetSyncUrl, mapUploadFieldErrors, miniPcText, poiVerifyErrors, routeTestErrors } from './technical-format'
import type { RobotCredentialView } from './api/technical'

describe('map upload errors', () => {
  it('shows a duplicate package beside the file with the area and version from the server', () => {
    const body = JSON.stringify({ message: 'Gói này đã được tải lên ở Thư viện · v2.', errors: { code: 'MAP_PACKAGE_DUPLICATE', fields: null } })

    expect(mapUploadFieldErrors(new ApiError(409, body))).toEqual({ package: 'Gói này đã được tải lên ở Thư viện · v2.' })
  })

  it('translates English map package, YAML and PGM validation errors to Vietnamese', () => {
    const zipError = JSON.stringify({
      errors: { package: ['A map package must contain one root-level ROS YAML file and its referenced PGM image only.'] },
    })
    expect(mapUploadFieldErrors(new ApiError(400, zipError))).toEqual({
      package: 'Gói bản đồ chỉ được chứa đúng 1 tệp .yaml và 1 tệp ảnh .pgm ở thư mục gốc của ZIP.',
    })

    const yamlFieldError = JSON.stringify({
      errors: { metadata: ["The ROS map YAML property 'resolution' is required."] },
    })
    expect(mapUploadFieldErrors(new ApiError(400, yamlFieldError))).toEqual({
      package: "Tệp .yaml thiếu thuộc tính bắt buộc 'resolution'.",
    })
  })
})

describe('robot readiness refusals', () => {
  const refusal = (code: string, message = '') => new ApiError(409, JSON.stringify({ message, errors: { code } }))

  it('shows the server sentence for a deployment check on a map the robot does not hold or does not report on', () => {
    expect(deploymentErrorText(refusal('ROBOT_NOT_REPORTING', 'Robot amr-01 chưa gửi dữ liệu theo bản đồ Betea · v1. Bật fleet_bridge với MapKey betea-v1, FrameId map rồi bấm Cập nhật trạng thái.')))
      .toBe('Robot amr-01 chưa gửi dữ liệu theo bản đồ Betea · v1. Bật fleet_bridge với MapKey betea-v1, FrameId map rồi bấm Cập nhật trạng thái.')
    expect(deploymentErrorText(refusal('ROBOT_MAP_NOT_ASSIGNED'))).toMatch(/^Robot không đang gán bản đồ này\./)
  })

  it('puts a POI or route readiness refusal beside the robot, in Vietnamese', () => {
    expect(poiVerifyErrors(refusal('MAP_NOT_DEPLOYED', 'Robot amr-01 đang gán Tầng 6 · tang-6 · phiên bản 1, không phải bản đồ này.')))
      .toEqual({ robotCode: 'Robot amr-01 đang gán Tầng 6 · tang-6 · phiên bản 1, không phải bản đồ này.' })
    expect(routeTestErrors(refusal('ROBOT_NOT_READY_FOR_ROUTE'))).toEqual({ robotCode: expect.stringMatching(/^Robot chưa sẵn sàng trên bản đồ của tuyến này/) })
  })

  it('puts a taken area name beside the name field', () => {
    expect(mapUploadFieldErrors(refusal('MAP_AREA_NAME_TAKEN', 'Đã có khu vực tên Tầng 6 (tang-6). Chọn Khu vực đã có hoặc đặt tên khác.')))
      .toEqual({ areaName: 'Đã có khu vực tên Tầng 6 (tang-6). Chọn Khu vực đã có hoặc đặt tên khác.' })
  })
})

// 05/12: a map change on a MiniPC that has its key edits the two lines robot/scripts/setup_fleet_sync.py wrote.
describe('the map change command for the MiniPC', () => {
  it('rewrites the MapKey and FrameId lines of the Fleet Sync file, with or without export', () => {
    expect(miniPcText.sedCommand('tang-6.v2', 'map_v2')).toBe(
      "sed -E -i -e 's/^(export )?FLEET_ROBOT_MAP_KEY=.*/\\1FLEET_ROBOT_MAP_KEY=tang-6.v2/' -e 's/^(export )?FLEET_ROBOT_FRAME_ID=.*/\\1FLEET_ROBOT_FRAME_ID=map_v2/' ~/.config/campustour/fleet-sync.env")
  })

  it('escapes what sed and the single-quoted shell word would read as syntax', () => {
    const command = miniPcText.sedCommand("a/b&c\\d", "it's")
    expect(command).toContain('FLEET_ROBOT_MAP_KEY=a\\/b\\&c\\\\d/')
    expect(command).toContain("FLEET_ROBOT_FRAME_ID=it'\\''s/")
  })
})

describe('the Fleet Sync URL for the install script', () => {
  it('joins the API base the page calls with the sync path', () => {
    expect(fleetSyncUrl('https://staging-api.example.test/')).toEqual({ url: 'https://staging-api.example.test/api/fleet/v1/sync', known: true, isDefault: false })
  })

  it('says when the URL is the script default', () => {
    expect(fleetSyncUrl('https://api.fptcampustour.cloud')).toEqual({ url: 'https://api.fptcampustour.cloud/api/fleet/v1/sync', known: true, isDefault: true })
  })

  it('falls back to the script default when the page calls the API on its own origin', () => {
    expect(fleetSyncUrl('')).toEqual({ url: 'https://api.fptcampustour.cloud/api/fleet/v1/sync', known: false, isDefault: true })
    expect(fleetSyncUrl('/backend')).toMatchObject({ known: false })
  })
})

describe('the key status line', () => {
  const credential = (overrides: Partial<RobotCredentialView>): RobotCredentialView => ({ robotCode: 'amr_01', status: 'ACTIVE', issuedAt: '2026-12-05T03:00:00Z', issuedByUserId: null,
    issuedByName: 'Kỹ thuật A', hint: 'bFwE', revokedAt: null, revokedByUserId: null, revokedByName: null, rowVersion: 'AAAA', history: [], ...overrides })

  it('names the end of the key, when and by whom it was issued', () => {
    expect(credentialStatusLine(credential({}))).toMatch(/^Khóa đang dùng \(kết thúc bằng …bFwE\), cấp .+ bởi Kỹ thuật A$/)
  })

  it('says a key issued without the web came from the server command', () => {
    expect(credentialStatusLine(credential({ issuedByName: null }))).toMatch(/bởi lệnh trên máy chủ$/)
  })
})
