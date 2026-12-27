import { formatDateTime } from '../../components/ui/date-time'
import type { RobotCredentialView } from '../robots/api/robots'

const mapsDir = '~/.config/campustour/maps'
/** A shell word: plain when it is only safe characters, otherwise single-quoted. */
const shellWord = (value: string) => /^[A-Za-z0-9_.,:@%+=/-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`

/**
 * The MiniPC step (05/12): ① the robot's identity, set up once per MiniPC by robot fleet setup, and ② the map, at
 * first install and at every map change, by one "robot map use" line. Each command updates only its own half of
 * fleet-sync.env and says what the other half still needs. The key is never here: it is shown once, in the install box.
 */
export const miniPcText = {
  identityTitle: 'Danh tính MiniPC (làm một lần)',
  identityDone: 'Đã xong, không cần làm lại',
  mapTitle: 'Bản đồ trên MiniPC (lần đầu và mỗi khi đổi bản đồ)',
  envFile: '~/.config/campustour/fleet-sync.env',
  mapsDir,
  envLines: (robotCode: string, setup: { mapKey: string; frameId: string; packageFileName: string | null; packageSha256: string | null }) => [
    `FLEET_ROBOT_CODE=${robotCode}`,
    `FLEET_ROBOT_MAP_KEY=${setup.mapKey}`,
    `FLEET_ROBOT_FRAME_ID=${setup.frameId}`,
    `FLEET_ROBOT_CREDENTIAL_FILE=~/.config/campustour/${robotCode}.credential`,
    `FLEET_MAP_PACKAGE_PATH=${mapsDir}/${setup.packageFileName ?? '<tệp bản đồ>.zip'}`,
    `FLEET_MAP_PACKAGE_SHA256=${setup.packageSha256 ?? '<SHA256 của bản đồ>'}`,
  ].join('\n'),
  /** The full file, folded away: for debugging only, both commands write it. */
  fullConfig: 'Xem cấu hình đầy đủ',
  copy: 'Sao chép cấu hình MiniPC',
  /** The map download beside the step that names the file (same button as the map detail). */
  downloadMap: (packageFileName: string) => `Tải ${packageFileName}`,
  copyPackageStep: `Chép vào ${mapsDir}/ trên MiniPC.`,
  mapUseLead: 'Chạy lệnh này trên MiniPC. Lệnh tự so SHA256, giải nén, đặt MAP= và báo kết quả kết nối. Thấy ✓ thì bấm Cập nhật trạng thái.',
  /**
   * "robot map use" (robot/scripts/robot) with the assigned map filled in. The path keeps `~` outside any quotes so the
   * shell expands it; values with anything beyond safe characters are single-quoted.
   */
  mapUseCommand: (setup: { mapKey: string; frameId: string; packageFileName: string; packageSha256: string }) =>
    `robot map use ${mapsDir}/${shellWord(setup.packageFileName)} --map-key ${shellWord(setup.mapKey)} --frame-id ${shellWord(setup.frameId)} --sha256 ${setup.packageSha256.toLowerCase()}`,
  copyMapUse: 'Sao chép lệnh robot map use',
  navStep: 'Nếu robot nav đang chạy, dừng và chạy lại để Nav2 dùng bản đồ mới.',
  mapLoading: 'Đang tải bản đồ…',
}

/**
 * The install box (08/12): "robot fleet setup" runs robot/scripts/setup_fleet_sync.py of the installed launcher release,
 * which asks only RobotCode and the key (the Fleet Sync URL is its default, --url changes it; no probe), writes the key
 * file (0600) and the identity lines of fleet-sync.env, so the page gives the command and the two answers in the order
 * the script asks, labelled as the script prints them.
 */
export const scriptText = {
  title: 'Cài trên MiniPC',
  /**
   * The launcher (09/12): the checkout's copy at ~/smart-campus-tour may be older than the installed release (it once
   * still asked for the Fleet Sync URL), so never point at the checkout.
   */
  command: 'robot fleet setup',
  copyCommand: 'Sao chép lệnh cài',
  labels: { robotCode: 'RobotCode', credential: 'Robot credential' },
  oneTime: 'Chỉ hiện một lần',
  hiddenInput: 'Ô nhập khóa trên MiniPC bị ẩn, dán xong bấm Enter.',
  closing: 'Nhập xong là xong. Dịch vụ Fleet tự kết nối ở bước 3 và tự nạp bản đồ đã gán.',
  done: 'Đã nhập khóa vào MiniPC',
}

/** The MiniPC key dialog (1.4): for a lost key, a new MiniPC or a key that may have leaked. */
export const credentialText = {
  title: (robotCode: string) => `Khóa kết nối MiniPC · ${robotCode}`,
  description: 'Dùng khi mất khóa, thay MiniPC hoặc nghi khóa bị lộ. Khóa mới chỉ hiện một lần.',
  /** A key issued by the server-side command has no web user behind it. */
  activeLine: (hint: string | null, issuedAt: string | null, issuedByName: string | null) =>
    `Khóa đang dùng (kết thúc bằng …${hint ?? '????'})${issuedAt ? `, cấp ${issuedAt} bởi ${issuedByName ?? 'lệnh trên máy chủ'}` : ''}`,
  revoked: 'Đã thu hồi',
  notIssued: 'Chưa cấp',
  issue: 'Cấp khóa',
  rotate: 'Cấp lại khóa',
  revoke: 'Thu hồi',
  rotateWarning: 'MiniPC đang dùng khóa cũ sẽ mất kết nối cho tới khi nhập khóa mới.',
  revokeWarning: 'MiniPC sẽ mất kết nối cho tới khi được cấu hình khóa mới.',
  changeWarning: 'Cấp lại hoặc thu hồi sẽ ngắt MiniPC cho tới khi nhập khóa mới.',
  leaveTitle: 'Đóng khi chưa nhập khóa?',
  leaveDescription: (robotCode: string) => `Khóa của ${robotCode} chỉ hiển thị một lần. Sau khi đóng sẽ không xem lại được; nếu chưa nhập vào MiniPC, bạn phải cấp lại khóa và MiniPC mất kết nối cho tới khi nhập khóa mới.`,
  leaveConfirm: 'Đóng, không xem lại',
}

/** "Khóa đang dùng (kết thúc bằng …ab12), cấp … bởi …", or that there is none. */
export const credentialStatusLine = (credential: RobotCredentialView) => credential.status === 'ACTIVE'
  ? credentialText.activeLine(credential.hint, credential.issuedAt ? formatDateTime(credential.issuedAt) : null, credential.issuedByName)
  : credential.status === 'REVOKED' ? credentialText.revoked : credentialText.notIssued
