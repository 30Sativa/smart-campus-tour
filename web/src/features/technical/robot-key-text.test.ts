import { describe, expect, it } from 'vitest'
import type { RobotCredentialView } from '../robots/api/robots'
import { credentialStatusLine, miniPcText } from './robot-key-text'

// 05/12: the map half of the MiniPC setup is one "robot map use" line with the assigned map filled in.
describe('the robot map use line for the MiniPC', () => {
  const tang1 = { mapKey: 'tang-1-v1', frameId: 'map', packageFileName: 'tang-1-v1.zip', packageSha256: 'C0FFEE'.padEnd(64, '0') }

  it('fills in the ZIP in the maps folder, MapKey, FrameId and the lowercase SHA256', () => {
    expect(miniPcText.mapUseCommand(tang1)).toBe(
      `robot map use ~/.config/campustour/maps/tang-1-v1.zip --map-key tang-1-v1 --frame-id map --sha256 c0ffee${'0'.repeat(58)}`)
  })

  it('quotes a value with anything beyond safe characters and keeps ~ outside the quotes', () => {
    const command = miniPcText.mapUseCommand({ ...tang1, mapKey: "it's here", frameId: 'a&b', packageFileName: 'we ird$.zip' })
    expect(command).toContain("robot map use ~/.config/campustour/maps/'we ird$.zip' ")
    expect(command).toContain(`--map-key 'it'\\''s here' `)
    expect(command).toContain("--frame-id 'a&b' ")
  })
})

describe('the key status line', () => {
  const credential = (overrides: Partial<RobotCredentialView>): RobotCredentialView => ({ robotCode: 'amr_01', status: 'ACTIVE', issuedAt: '2026-12-05T03:00:00Z', issuedByUserId: null,
    issuedByName: 'Kỹ thuật A', hint: 'bFwE', revokedAt: null, revokedByUserId: null, revokedByName: null, configVersion: 1, history: [], ...overrides })

  it('names the end of the key, when and by whom it was issued', () => {
    expect(credentialStatusLine(credential({}))).toMatch(/^Khóa đang dùng \(kết thúc bằng …bFwE\), cấp .+ bởi Kỹ thuật A$/)
  })

  it('says a key issued without the web came from the server command', () => {
    expect(credentialStatusLine(credential({ issuedByName: null }))).toMatch(/bởi lệnh trên máy chủ$/)
  })
})
