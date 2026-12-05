import { ApiError, apiErrorDetail } from '../../api/client'
import { formatDateTime } from '../../components/ui/date-time'
import type { PhysicalRobotConnectionStatus, RobotCredentialView } from './api/technical'

export const connectionStatusLabel = (status: PhysicalRobotConnectionStatus) => ({
  UNCONFIRMED: 'Chưa xác nhận kết nối',
  CONNECTED: 'Trực tuyến',
  DISCONNECTED: 'Đã xác nhận · Mất kết nối',
  AWAITING_DATA: 'Đã xác nhận · Chưa nhận dữ liệu',
  WRONG_MAP: 'Sai bản đồ',
})[status]

/**
 * WRONG_MAP: the robot is sending, but on another map than the one it holds. The server's own sentence is used (it
 * also covers a FrameId-only mismatch); this text is for a report that carries none.
 */
export const wrongMapText = (report: { mapKey: string; message?: string | null }, assignedMapKey: string | null) =>
  report.message?.trim() || `Robot đang gửi dữ liệu theo ${report.mapKey}, bị từ chối vì đang gán ${assignedMapKey ?? 'bản đồ khác'}. Đổi MapKey/FrameId trên MiniPC.`

/** The robot line of the POI check and route test forms (round 3, W1). */
export const robotFieldText = {
  assignedLine: (robotCode: string, at: string) => `Gán bản đồ: ${robotCode} · gán lúc ${at}`,
  reportingLine: (mapKey: string) => `MiniPC báo về theo ${mapKey}`,
  reportingWrongMap: (sentMapKey: string) => `đang gửi ${sentMapKey}`,
  deploymentLine: 'Kiểm tra triển khai',
  nextStep: {
    ASSIGN_MAP: (robotCode: string) => `Gán bản đồ cho ${robotCode}`,
    CONFIRM_CONNECTION: (robotCode: string) => `Kết nối MiniPC cho ${robotCode}`,
    CONFIGURE_MINIPC: (robotCode: string) => `Cấu hình MiniPC cho ${robotCode}`,
    DEPLOYMENT_CHECK: (robotCode: string) => `Kiểm tra triển khai ${robotCode}`,
  },
  openSetup: (robotCode: string) => `Mở thiết lập ${robotCode}`,
  noRobot: 'Chưa có robot nào chạy bản đồ này.',
  otherMap: (robotCode: string, running: string, subject: string, own: string) => `${robotCode} đang chạy ${running}, khác bản đồ của ${subject} này (${own}).`,
  assignConsequence: 'Robot sẽ rời bản đồ đang chạy, Tour trên bản đồ đó không chạy được với robot này, điều phối tự tắt.',
  wrongMapPoi: 'Nếu POI đặt nhầm bản đồ, nhờ Staff xoá POI và tạo lại trên bản đồ robot đang chạy.',
  wrongMapRoute: 'Nếu tuyến đặt nhầm bản đồ, nhờ Staff tạo phiên bản tuyến mới trên bản đồ robot đang chạy.',
}

/** The strip on the robot page when it was opened from a POI check or a route test (round 3, W2). */
export const returnStripText = {
  preparing: (target: { kind: 'poi' | 'route'; name: string | null } | null) => !target?.name ? 'Đang chuẩn bị robot'
    : target.kind === 'poi' ? `Đang chuẩn bị robot để kiểm chứng POI ${target.name}` : `Đang chuẩn bị robot để chạy thử tuyến ${target.name}`,
  back: (target: { kind: 'poi' | 'route'; name: string | null } | null) => !target?.name ? 'Quay lại' : target.kind === 'poi' ? 'Quay lại POI' : 'Quay lại tuyến',
  ready: (target: { kind: 'poi' | 'route'; name: string | null } | null) => !target?.name ? 'Robot đã sẵn sàng · Quay lại'
    : target.kind === 'poi' ? `Robot đã sẵn sàng · Quay lại kiểm chứng POI ${target.name}` : `Robot đã sẵn sàng · Quay lại chạy thử tuyến ${target.name}`,
  /** Ready, but on another map than the POI's or route's (round 4, W1): the strip must not say "đã sẵn sàng". */
  otherMap: (target: { kind: 'poi' | 'route'; name: string }, robotCode: string, targetMap: string | null, readyMap: string) => {
    const where = targetMap ? ` (${targetMap})` : ''
    return target.kind === 'poi'
      ? `Đang chuẩn bị ${robotCode} để kiểm chứng POI ${target.name}${where}. ${robotCode} hiện sẵn sàng trên ${readyMap}, chưa phải bản đồ của POI này.`
      : `Đang chuẩn bị ${robotCode} để chạy thử tuyến ${target.name}${where}. ${robotCode} hiện sẵn sàng trên ${readyMap}, chưa phải bản đồ của tuyến này.`
  },
}

/**
 * Step 3 of the robot setup (round 5, W1). A check recorded before the current assignment no longer counts: the robot
 * moved away and back, so it is said as history to redo, never as done. `at` is null when the server no longer sends
 * that check's time (it then names both times in `readiness.detail`).
 */
export const deploymentStepText = {
  previous: (passed: boolean, at: string | null) => `Lần trước: ${passed ? 'Đạt' : 'Không đạt'}${at ? ` ${at}` : ''}`,
  beforeAssignment: (at: string | null, assignedAt: string) => `Lần trước: Đạt${at ? ` ${at}` : ''}, trước lần gán ${assignedAt}. Cần kiểm lại.`,
  /** The monitoring page's "Kiểm tra triển khai" row for the same case (2.1). */
  monitoringBeforeAssignment: (assignedAt: string) => `Đạt, trước lần gán ${assignedAt}. Cần kiểm lại.`,
}

/** A robot running a Tour keeps its map, its activation and its key until the Tour ends (round 5, W2). */
export const runningTourText = {
  blocked: (tourName: string | null) => `Robot đang chạy Tour${tourName ? ` ${tourName}` : ''}. Kết thúc Tour rồi mới đổi.`,
  revokeWarning: (tourName: string | null) => `Robot đang chạy Tour${tourName ? ` ${tourName}` : ''}; thu hồi khóa làm robot mất kết nối giữa Tour.`,
}

/**
 * The robot setup in words a new Technical Staff member can follow (round 7). The main line names the step to do,
 * whichever it is (01/12: a robot waiting for its connection had no title while one without a key had); the server's
 * `readiness.reason` stays underneath as the detail. `deploy` names the map, as the readiness chip does.
 * 05/12: the key is issued inside the MiniPC step, right when it is typed in, so it never waits on a notepad or a
 * screenshot between two steps; the order is register, map, MiniPC (key included), deployment check.
 */
export const setupText = {
  steps: {
    register: 'Đăng ký robot',
    map: 'Gán bản đồ',
    minipc: 'Cài MiniPC và kết nối',
    deploy: 'Kiểm tra triển khai trên bản đồ được gán',
  },
  mainLine: {
    key: 'Cài MiniPC: cấp khóa và chạy lệnh cài',
    map: 'Gán bản đồ cho robot',
    connect: 'Cấu hình MiniPC và kết nối lần đầu',
    minipc: 'Nhập lại cấu hình MiniPC theo bản đồ mới',
    deploy: (mapText: string | null) => mapText ? `Kiểm tra triển khai trên ${mapText}` : 'Kiểm tra triển khai',
    release: 'Kiểm tra tại chỗ rồi trả robot',
  } as const,
  keyChecking: 'Đang kiểm tra khóa…',
  keyHint: 'Cấp khóa rồi chạy ngay lệnh cài trên MiniPC. Khóa chỉ hiện một lần, dán thẳng vào MiniPC, không cần lưu ở nơi khác.',
  issueKey: 'Cấp khóa và hiện lệnh cài',
  issuingKey: 'Đang cấp khóa…',
  /** The way to the key dialog, small, under the MiniPC step once a key is in use. */
  lostKey: 'Mất khóa hoặc thay MiniPC?',
  /** A key but no connection yet: the key may never have reached the MiniPC, and it is shown only once. */
  neverConnected: 'Robot chưa kết nối lần nào. Nếu MiniPC chưa được nhập khóa, hoặc bạn không còn giữ khóa, hãy cấp lại khóa để lấy lệnh cài.',
  rotateKey: 'Cấp lại khóa và hiện lệnh cài',
  keyUnknown: 'Không tải được trạng thái khóa.',
  mapHint: 'Chọn khu vực và phiên bản bản đồ robot sẽ dùng.',
  // The web cannot know whether the key reached the MiniPC, only that one was issued.
  connectHint: 'Robot đã được cấp khóa. Làm theo các bước Trên MiniPC bên dưới, bật fleet_bridge rồi bấm Cập nhật trạng thái.',
  /** CONFIGURE_MINIPC: the robot has connected before, but not on the map assigned since. */
  configureHint: 'Robot đã từng kết nối nhưng chưa báo về theo bản đồ này. Chạy lệnh đổi MapKey và FrameId bên dưới trên MiniPC rồi bấm Cập nhật trạng thái.',
  deployHint: 'Nạp đúng tệp bản đồ lên robot, kiểm tra định vị và hiển thị, rồi bấm Kiểm tra triển khai để ghi kết quả.',
  /** A held robot is not a setup step: its release is in the Vận hành group. */
  held: 'Robot đang chờ kiểm tra tại chỗ, xem mục Vận hành.',
  /** READY on the server, but the robot's own report says it cannot drive a Tour yet (2.7). Display only. */
  readyNotDriving: 'Đã thiết lập xong. Robot đang báo chưa định vị, chưa chạy Tour được.',
  deactivated: (at: string, reason?: string | null) => `Ngừng sử dụng từ ${at}. Lý do: ${reason}. Sau khi kích hoạt lại cần gán lại bản đồ rồi cấp khóa mới ở bước Cài MiniPC.`,
}

/** A value as the install writes it in fleet-sync.env, `'value'`, inside a double-quoted shell word. */
const envFileWord = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`.replace(/[\\"$`]/g, '\\$&')
const mapsDir = '~/.config/campustour/maps'
/** The four lines a map change rewrites, deleted with or without `export` before the new ones are appended. */
const mapLinesPattern = '^(export )?FLEET_(ROBOT_MAP_KEY|ROBOT_FRAME_ID|MAP_PACKAGE_PATH|MAP_PACKAGE_SHA256)='

/**
 * "Trên MiniPC" in the setup dialog (1.3), from robot/docs/fleet-bridge.md and fleet-service.md, once the MiniPC has
 * its key. It never carries the key itself: the key is shown once, in the install box, and lives in its own file.
 * 05/12 (amr_05): fleet-sync.env also names the map ZIP and its SHA256; without them the robot reports
 * MAP_EVIDENCE_MISSING, and a ZIP left from the previous map passes every other check.
 */
export const miniPcText = {
  title: 'Trên MiniPC',
  envFile: '~/.config/campustour/fleet-sync.env',
  /** Where robot/scripts/setup_fleet_sync.py writes the key. */
  credentialFile: (robotCode: string) => `~/.config/campustour/${robotCode}.credential`,
  /** The folder the map ZIP is copied into on the MiniPC; the install script offers the only ZIP in it. */
  mapsDir,
  packagePath: (packageFileName: string | null) => `${mapsDir}/${packageFileName ?? '<tệp bản đồ>.zip'}`,
  envLines: (robotCode: string, setup: { mapKey: string; frameId: string; packageFileName: string | null; packageSha256: string | null }) => [
    `FLEET_ROBOT_CODE=${robotCode}`,
    `FLEET_ROBOT_MAP_KEY=${setup.mapKey}`,
    `FLEET_ROBOT_FRAME_ID=${setup.frameId}`,
    `FLEET_ROBOT_CREDENTIAL_FILE=~/.config/campustour/${robotCode}.credential`,
    `FLEET_MAP_PACKAGE_PATH=${mapsDir}/${setup.packageFileName ?? '<tệp bản đồ>.zip'}`,
    `FLEET_MAP_PACKAGE_SHA256=${setup.packageSha256 ?? '<SHA256 của bản đồ>'}`,
  ].join('\n'),
  envStep: 'Các dòng này nằm trong ~/.config/campustour/fleet-sync.env do lệnh cài ghi ra, giữ nguyên FLEET_SYNC_URL đã có. Thiếu hai dòng FLEET_MAP_PACKAGE thì robot không bao giờ báo sẵn sàng di chuyển.',
  /** The map download beside the step that names the file (same button as the map detail). */
  downloadMap: (packageFileName: string) => `Tải ${packageFileName}`,
  /** Before the install script or a map change: the ZIP must be on the MiniPC for the script to hash it. */
  copyPackageStep: (packageFileName: string | null) => `Tải ${packageFileName ?? 'tệp bản đồ (.zip)'} rồi chép vào ${mapsDir}/ trên MiniPC.`,
  newPackageStep: (packageFileName: string | null) => `Tải gói bản đồ mới ${packageFileName ?? '(.zip)'} vào ${mapsDir}/ trước khi chạy lệnh.`,
  mapStep: (packageFileName: string | null) => `Giải nén ${packageFileName ?? 'tệp bản đồ (.zip)'} vào robot_maps, rồi trong ~/.config/sct-robot/runtime.env đặt MAP= là tệp .yaml của bản đồ này.`,
  /** The sct-fleet service reloads a changed fleet-sync.env or key file itself; ROS navigation does not. */
  scriptReloads: 'Script tự nạp cấu hình và báo kết quả. Thấy ✓ thì bấm Cập nhật trạng thái.',
  fileReloads: 'Sửa file xong, dịch vụ tự nạp lại trong vài giây. Rồi bấm Cập nhật trạng thái.',
  navStep: 'Chạy lại robot nav để điều hướng dùng bản đồ mới. Fleet Sync tự nạp, còn robot nav thì không.',
  copy: 'Sao chép cấu hình MiniPC',
  /**
   * CONFIGURE_MINIPC: a new map on a MiniPC that already has its key. Running the install again would ask for the key,
   * which is shown only once, so only the four map lines change. One fixed `sed` deletes them, with or without
   * `export` and whether or not they are there; `printf` appends the new ones as the install writes them. No value
   * goes through sed, so `/`, `&` and `\` in a path need no sed escaping; each value is quoted for the shell, and the
   * ZIP path is written under `$HOME`, absolute as the install writes it.
   */
  mapChangeCommand: (setup: { mapKey: string; frameId: string; packageFileName: string; packageSha256: string }) => [
    'f=~/.config/campustour/fleet-sync.env',
    `sed -i -E '/${mapLinesPattern}/d' "$f"`,
    `printf '%s\\n' "export FLEET_ROBOT_MAP_KEY=${envFileWord(setup.mapKey)}" "export FLEET_ROBOT_FRAME_ID=${envFileWord(setup.frameId)}" "export FLEET_MAP_PACKAGE_PATH='$HOME/.config/campustour/maps/${envFileWord(setup.packageFileName).slice(1, -1)}'" "export FLEET_MAP_PACKAGE_SHA256=${envFileWord(setup.packageSha256.toLowerCase())}" >> "$f"`,
  ].join(' && '),
  mapChangeLead: 'Khóa trên MiniPC giữ nguyên, không chạy lại lệnh cài. Chạy lệnh này để đổi MapKey, FrameId và gói bản đồ:',
  copyMapChange: 'Sao chép lệnh đổi bản đồ',
  /** The check Technical Staff run themselves: the ZIP on the MiniPC is the one the web assigned. */
  checksumCommand: (packageFileName: string | null) => `sha256sum ${mapsDir}/${packageFileName ?? '<tệp bản đồ>.zip'}`,
  checksumNote: 'Kết quả phải trùng với SHA256 ở trên.',
  copyChecksum: 'Sao chép lệnh kiểm tra SHA256',
}

/** The script's own default (robot/scripts/setup_fleet_sync.py DEFAULT_URL). */
const scriptDefaultUrl = 'https://api.fptcampustour.cloud/api/fleet/v1/sync'

/**
 * The Fleet Sync URL for the environment this page talks to: the API base it calls plus the sync path. A same-origin
 * page (empty or relative base) cannot know the API's absolute address, so it shows the script's default instead.
 */
export function fleetSyncUrl(apiBase: string): { url: string; known: boolean; isDefault: boolean } {
  if (!/^https?:\/\//i.test(apiBase)) return { url: scriptDefaultUrl, known: false, isDefault: true }
  const url = `${apiBase.replace(/\/+$/, '')}/api/fleet/v1/sync`
  return { url, known: true, isDefault: url === scriptDefaultUrl }
}

/**
 * The install box (05/12): robot/scripts/setup_fleet_sync.py writes the env file and the key file (0600) itself, so
 * the page gives the command and the seven answers in the order the script asks, labelled as the script prints them.
 */
export const scriptText = {
  title: 'Cài trên MiniPC',
  /** Where the robot README checks the repo out on the MiniPC. */
  command: 'python3 ~/smart-campus-tour/robot/scripts/setup_fleet_sync.py',
  copyCommand: 'Sao chép lệnh cài',
  lead: 'Script sẽ hỏi lần lượt 7 giá trị. Dán đúng thứ tự dưới đây:',
  labels: { url: 'Fleet Sync URL', robotCode: 'RobotCode', mapKey: 'Configured MapKey', frameId: 'Configured FrameId',
    packagePath: 'Map package path (.zip)', packageSha256: 'Map package SHA256 (from the web)', credential: 'Robot credential' },
  keepDefault: '(hoặc bấm Enter để giữ mặc định)',
  /** The script offers the only ZIP in the maps folder. */
  packageDefault: '(hoặc bấm Enter nếu script gợi ý đúng tệp này)',
  packageSha256Note: 'Script tự tính SHA của tệp và so với giá trị này. Khác nhau nghĩa là tải nhầm tệp.',
  unknownUrl: 'Mặc định của script. Trang này gọi API cùng địa chỉ nên không biết URL tuyệt đối của API; nếu dùng máy chủ khác, nhập URL Fleet Sync của máy chủ đó.',
  oneTime: 'Chỉ hiện một lần',
  hiddenInput: 'Ô nhập khóa trên MiniPC bị ẩn, dán xong bấm Enter.',
  overwrite: 'Nếu script hỏi Type OVERWRITE, gõ OVERWRITE để thay cấu hình cũ.',
  /** The probe needs fleet_bridge stopped; this install does not need it. */
  probe: 'Khi script hỏi chạy probe, chọn N.',
  then: 'Sau đó:',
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
  /** No map, no MapKey for the install box: the key is issued in the setup's MiniPC step instead. */
  needsMap: 'Gán bản đồ trước, khóa được cấp ở bước Cài MiniPC.',
  leaveTitle: 'Đóng khi chưa nhập khóa?',
  leaveDescription: (robotCode: string) => `Khóa của ${robotCode} chỉ hiển thị một lần. Sau khi đóng sẽ không xem lại được; nếu chưa nhập vào MiniPC, bạn phải cấp lại khóa và MiniPC mất kết nối cho tới khi nhập khóa mới.`,
  leaveConfirm: 'Đóng, không xem lại',
}

/** "Khóa đang dùng (kết thúc bằng …ab12), cấp … bởi …", or that there is none. */
export const credentialStatusLine = (credential: RobotCredentialView) => credential.status === 'ACTIVE'
  ? credentialText.activeLine(credential.hint, credential.issuedAt ? formatDateTime(credential.issuedAt) : null, credential.issuedByName)
  : credential.status === 'REVOKED' ? credentialText.revoked : credentialText.notIssued

/** "Điều phối Tour" in the setup dialog (1.6, ADR-0049 Decision 8). The server still refuses a robot that is not ready. */
export const dispatchText = {
  offHint: 'Bật để Tour trên web gửi được lệnh cho robot. Tắt khi robot cần sửa hoặc không dùng.',
  evidenceLabel: 'Bằng chứng chạy thử có giám sát',
  evidenceNote: 'GATE A',
  notReady: 'Robot chưa sẵn sàng trên bản đồ được gán. Làm xong các bước thiết lập trước.',
}

/** Map management (1.7, 2.8). */
export const mapText = {
  assignToRobot: 'Gán cho robot…',
  pickerTitle: (label: string) => `Gán ${label} cho robot`,
  pickerDescription: 'Chọn robot sẽ dùng bản đồ này. Tiếp tục để xác nhận gán trong hộp Bản đồ của robot.',
  download: 'Tải tệp bản đồ (.zip)',
  downloading: 'Đang tải…',
  checksumHint: 'So với sha256sum của tệp ZIP này trên MiniPC.',
  noRobotYet: (count: number) => `${count} bản đồ chưa có robot`,
}

/** The Staff overview's Robot card (2.3): the server's readiness, said for someone who asks Technical to fix it. */
export const staffReadinessText = {
  ready: (mapLabel: string | null) => mapLabel ? `Sẵn sàng · ${mapLabel}` : 'Sẵn sàng',
  notReady: 'Chưa sẵn sàng · báo Kỹ thuật',
}

/** Under "Tên robot" when registering (1.8). ADR-0085: the name can be changed later, the code cannot. */
export const robotNameHint = 'Đặt theo đặc điểm dễ nhận ra của robot, không theo tầng hay bản đồ, vì robot có thể đổi bản đồ. Tên sửa được sau khi đăng ký.'

/**
 * ADR-0085: the server allocates the code, so the form never shows one in advance (it can change if someone else
 * registers at the same time); the result screen shows the code that was saved.
 */
export const robotRegistrationText = {
  codeNote: 'Mã robot (dạng amr_05) do hệ thống cấp sau khi đăng ký. Mã dùng để cài MiniPC và không đổi được.',
  doneTitle: 'Đã đăng ký robot',
  doneNext: 'Dán nhãn mã này lên robot. Bước tiếp theo: gán bản đồ trong Thiết lập.',
}

/** A refused rename: a stale row version is said plainly, since reloading and saving again is the fix. */
export function robotRenameErrorText(error: unknown): string {
  return apiErrorCode(error) === 'ROBOT_CONCURRENCY_CONFLICT' ? 'Robot vừa được người khác cập nhật. Tải lại rồi thử lại.' : errorText(error)
}

export function errorText(error: unknown) {
  const detail = apiErrorDetail(error)
  if (detail) return detail
  if (error instanceof ApiError && error.body) {
    try {
      const payload = JSON.parse(error.body) as { message?: unknown }
      if (typeof payload.message === 'string' && payload.message.trim()) return payload.message
    } catch { /* Non-JSON responses use the transport error below. */ }
  }
  return error instanceof Error ? error.message : 'Không lưu được. Thử lại.'
}

/** The `errors.code` of a refused request, when the backend sent one. */
export function apiErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.body) return null
  try {
    const code = (JSON.parse(error.body) as { errors?: { code?: unknown } }).errors?.code
    return typeof code === 'string' ? code : null
  } catch { return null }
}

/** The refusal's own `message`, which the server writes in Vietnamese for the readiness codes. */
function serverMessage(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.body) return null
  try {
    const message = (JSON.parse(error.body) as { message?: unknown }).message
    return typeof message === 'string' && message.trim() ? message : null
  } catch { return null }
}

/**
 * Refusals that mean "this robot is not ready on this map". The server's sentence names the robot, the map and the
 * missing condition, so it is shown as is; the fixed text is only for an older server that sent none.
 */
const readinessRefusals: Record<string, string> = {
  ROBOT_MAP_NOT_ASSIGNED: 'Robot không đang gán bản đồ này. Đổi bản đồ cho robot ở trang Robot trước khi ghi kiểm tra triển khai.',
  ROBOT_NOT_REPORTING: 'Robot chưa gửi dữ liệu theo bản đồ đang gán. Bật fleet_bridge với MapKey và FrameId của bản đồ này rồi bấm Cập nhật trạng thái.',
  MAP_NOT_DEPLOYED: 'Robot chưa sẵn sàng trên bản đồ của POI này. Mở thiết lập robot để xem lý do.',
  ROBOT_NOT_READY_FOR_ROUTE: 'Robot chưa sẵn sàng trên bản đồ của tuyến này. Mở thiết lập robot để xem lý do.',
  ROBOT_CONNECTION_UNCONFIRMED: 'Robot này chưa xác nhận kết nối. Chạy bridge Fleet Sync bằng khóa hiện tại, bấm Cập nhật trạng thái rồi thử lại.',
  MAP_NOT_CURRENTLY_DEPLOYED: 'Robot chưa sẵn sàng trên bản đồ và checksum của phiên bản tuyến này. Mở thiết lập robot để xem lý do.',
  ROBOT_DEPLOYMENT_CHECK_REQUIRED: 'Robot chưa có kiểm tra triển khai đạt trên bản đồ đang gán.',
  ROBOT_DEACTIVATED: 'Robot đã ngừng sử dụng.',
}

/** Vietnamese text for a readiness refusal, or null when the error is something else. */
export function readinessRefusalText(error: unknown): string | null {
  const code = apiErrorCode(error)
  if (!code || !readinessRefusals[code]) return null
  return serverMessage(error) ?? readinessRefusals[code]
}

/** A refused deployment check: the robot must hold this map, and a pass needs live data on it. */
export const deploymentErrorText = (error: unknown) => readinessRefusalText(error) ?? errorText(error)

const narrationConflicts: Record<string, string> = {
  NARRATION_SELF_APPROVAL_FORBIDDEN: 'Bạn là người sửa bản này lần cuối nên không duyệt được. Cần một Staff khác duyệt. Dữ liệu mới nhất đã được tải lại.',
  STALE_VERSION: 'Thuyết minh vừa được người khác thay đổi. Dữ liệu mới nhất đã được tải lại, hãy kiểm tra rồi thử lại.',
  NARRATION_NOT_DRAFT: 'Bản này không còn là bản đang soạn, có thể đã được duyệt hoặc bỏ. Dữ liệu mới nhất đã được tải lại.',
  POI_PROPOSAL_DISCARDED: 'POI này đã bị xoá khỏi danh sách nên không sửa được thuyết minh.',
  POI_RETIRED: 'POI này đã ngưng dùng nên không sửa được thuyết minh. Dùng lại POI trước.',
  IDEMPOTENCY_CONFLICT: 'Yêu cầu này đã được gửi với nội dung khác. Tải lại trang rồi thử lại.',
  // ADR-0079: the only narration of a POI with none approved.
  NARRATION_LAST_VERSION: 'POI cần có thuyết minh. Sửa bản nháp này thay vì bỏ.',
}

/** Vietnamese text for a refused narration write, and whether the page should reload its data. */
export function narrationErrorText(error: unknown): { text: string; reload: boolean } {
  const code = apiErrorCode(error)
  if (code && narrationConflicts[code]) return { text: narrationConflicts[code], reload: code !== 'IDEMPOTENCY_CONFLICT' }
  if (error instanceof ApiError && error.status === 400) return { text: 'Thuyết minh cần 1 đến 4000 ký tự.', reload: false }
  return { text: errorText(error), reload: false }
}

const mapPackageMessages: Array<[RegExp, string | ((match: RegExpMatchArray) => string)]> = [
  [/^Map package must not exceed \d+ bytes\.$/, 'Gói bản đồ không được vượt quá 32 MB.'],
  [/^Map package must be between 1 byte and \d+ bytes\.$/, 'Gói bản đồ phải có kích thước từ 1 byte đến 32 MB.'],
  [/^A map package must contain one root-level ROS YAML file and its referenced PGM image only\.$/, 'Gói bản đồ chỉ được chứa đúng 1 tệp .yaml và 1 tệp ảnh .pgm ở thư mục gốc của ZIP.'],
  [/^Map package paths must be unique root-level filenames without directories\.$/, 'Các tệp trong ZIP phải nằm ở thư mục gốc, không được đặt trong thư mục con hoặc trùng tên.'],
  [/^A map package entry exceeds the supported size limit\.$/, 'Có tệp trong gói bản đồ vượt quá giới hạn dung lượng cho phép (32 MB).'],
  [/^A map package must contain exactly one ROS map YAML file\.$/, 'Gói bản đồ phải chứa đúng 1 tệp cấu hình ROS (.yaml hoặc .yml).'],
  [/^Map package is not a valid ZIP\/PGM package:/, 'Gói bản đồ không phải tệp ZIP/PGM hợp lệ.'],
  [/^Map package could not be read:/, 'Không đọc được gói bản đồ. Kiểm tra lại tệp ZIP.'],
  [/^The YAML image must name the root-level PGM file in this package\.$/, 'Trường image trong tệp .yaml phải khớp với tên tệp .pgm ở thư mục gốc của gói.'],
  [/^The raster dimensions exceed the supported maximum of 8192 per side and 32 million pixels\.$/, 'Kích thước ảnh bản đồ vượt quá giới hạn tối đa (8192 mỗi cạnh và 32 triệu pixel).'],
  [/^The YAML image must be a safe root-level PGM filename\.$/, 'Trường image trong tệp .yaml phải là tên tệp .pgm hợp lệ ở thư mục gốc.'],
  [/^Only ASCII P2 and binary P5 PGM rasters are supported\.$/, 'Chỉ hỗ trợ ảnh PGM định dạng ASCII P2 hoặc nhị phân P5.'],
  [/^PGM width, height and 8-bit maximum value are invalid\.$/, 'Chiều rộng, chiều cao hoặc giá trị mức xám tối đa (8-bit) của tệp PGM không hợp lệ.'],
  [/^The PGM raster exceeds 32 million pixels\.$/, 'Ảnh PGM vượt quá giới hạn 32 triệu pixel.'],
  [/^The binary PGM byte count does not match its declared dimensions\.$/, 'Số byte dữ liệu của ảnh PGM nhị phân không khớp với kích thước đã khai báo.'],
  [/^ASCII PGM samples must fit the declared maximum value\.$/, 'Giá trị pixel trong ảnh PGM ASCII vượt quá mức tối đa đã khai báo.'],
  [/^ASCII PGM contains more pixels than its declared dimensions\.$/, 'Ảnh PGM ASCII chứa nhiều pixel hơn kích thước đã khai báo.'],
  [/^The PGM header or raster ended unexpectedly\.$/, 'Tệp ảnh PGM bị cắt ngắn hoặc thiếu dữ liệu ở phần đầu hoặc nội dung.'],
  [/^Each ROS map YAML property must use key: value syntax\.$/, 'Mỗi dòng cấu hình trong tệp .yaml phải theo cú pháp key: value.'],
  [/^The ROS map YAML property '(.+)' is duplicated\.$/, match => `Thuộc tính '${match[1]}' bị lặp lại trong tệp .yaml.`],
  [/^The ROS map YAML property '(.+)' is required\.$/, match => `Tệp .yaml thiếu thuộc tính bắt buộc '${match[1]}'.`],
  [/^The ROS map YAML property '(.+)' must be numeric\.$/, match => `Thuộc tính '${match[1]}' trong tệp .yaml phải là số.`],
  [/^Resolution and occupancy thresholds are outside the supported ranges\.$/, 'Giá trị resolution hoặc ngưỡng occupied_thresh/free_thresh nằm ngoài phạm vi hỗ trợ.'],
  [/^The map package contains unsupported ROS map metadata fields\.$/, 'Tệp .yaml chứa trường thông tin không được hỗ trợ.'],
  [/^Only the repository's ROS map-server trinary mode is supported\.$/, 'Chỉ hỗ trợ chế độ bản đồ trinary trong tệp .yaml.'],
  [/^Origin must be a three-number \[x, y, yaw\] array\.$/, 'Thuộc tính origin trong tệp .yaml phải là mảng 3 số [x, y, yaw].'],
  [/^Non-zero map origin yaw is not supported by the current Nav2 configuration\.$/, 'Hiện chưa hỗ trợ góc yaw khác 0 trong origin của tệp .yaml.'],
  [/^Negate must be 0 or 1\.$/, 'Thuộc tính negate trong tệp .yaml phải là 0 hoặc 1.'],
]

function translateMapPackageMessage(message: string): string {
  for (const [pattern, replacement] of mapPackageMessages) {
    const match = message.match(pattern)
    if (match) return typeof replacement === 'function' ? replacement(match) : replacement
  }
  return 'Gói bản đồ (.zip) chưa đúng định dạng ROS (.yaml và .pgm ở thư mục gốc). Kiểm tra lại tệp rồi thử lại.'
}

export function mapUploadFieldErrors(error: unknown): { areaKey?: string; areaName?: string; package?: string; form?: string } {
  if (!(error instanceof ApiError) || !error.body) return { form: errorText(error) }
  try {
    const payload = JSON.parse(error.body) as { errors?: Record<string, unknown>; message?: unknown }
    const errors = payload.errors
    if (typeof errors === 'object' && errors !== null && 'code' in errors && errors.code === 'MAP_AREA_NAME_CONFLICT')
      return { areaKey: 'Mã khu vực này đã tồn tại. Hãy chuyển sang “Khu vực đã có” để giữ nguyên tên đã lưu.' }
    if (typeof errors === 'object' && errors !== null && 'code' in errors && errors.code === 'MAP_AREA_NAME_TAKEN')
      return { areaName: typeof payload.message === 'string' && payload.message.trim() ? payload.message : 'Đã có khu vực trùng tên. Chọn Khu vực đã có hoặc đặt tên khác.' }
    if (typeof errors === 'object' && errors !== null && 'code' in errors && errors.code === 'MAP_PACKAGE_DUPLICATE')
      return { package: typeof payload.message === 'string' ? payload.message : 'Gói này đã được tải lên ở khu vực này.' }
    if (!errors || typeof errors !== 'object') return { form: typeof payload.message === 'string' ? payload.message : 'Không tải lên được gói bản đồ.' }
    const mapped: { areaKey?: string; areaName?: string; package?: string; form?: string } = {}
    for (const [field, raw] of Object.entries(errors)) {
      const messages = Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : typeof raw === 'string' ? [raw] : []
      const message = messages[0]
      if (!message) continue
      const normalized = field.toLowerCase()
      if (normalized.includes('areakey')) mapped.areaKey = 'Mã khu vực chỉ gồm chữ thường không dấu, số và dấu gạch nối; ký tự đầu/cuối phải là chữ hoặc số.'
      else if (normalized.includes('areaname')) mapped.areaName = 'Tên khu vực không được để trống và tối đa 150 ký tự.'
      else if (
        normalized.includes('package') || normalized.includes('image') || normalized.includes('yaml') ||
        normalized.includes('metadata') || normalized.includes('mode') || normalized.includes('origin') ||
        normalized.includes('negate')
      ) mapped.package = translateMapPackageMessage(message)
      else mapped.form = message
    }
    return Object.keys(mapped).length ? mapped : { form: typeof payload.message === 'string' ? payload.message : 'Dữ liệu tải lên chưa hợp lệ.' }
  } catch {
    return { form: 'Không tải lên được gói bản đồ. Kiểm tra tệp ZIP và thử lại.' }
  }
}

export type PoiVerifyErrors = { robotCode?: string; reason?: string; evidenceNote?: string; form?: string }

const poiVerifyConflicts: Record<string, PoiVerifyErrors> = {
  STALE_VERSION: { form: 'POI vừa được Staff thay đổi. Đóng cửa sổ này và mở lại để kiểm tra phiên bản mới nhất.' },
  IDEMPOTENCY_CONFLICT: { form: 'Yêu cầu này đã được gửi với nội dung khác. Đóng cửa sổ này và mở lại.' },
}

/**
 * Vietnamese, field-level text for a refused POI result. The handler's own
 * PASS/FAIL rule refusals reach the wire as the generic 400 with an empty
 * `errors` map, so that case can only be explained by restating the rule.
 */
export function poiVerifyErrors(error: unknown): PoiVerifyErrors {
  if (!(error instanceof ApiError)) return { form: errorText(error) }
  let payload: { message?: unknown; errors?: unknown } = {}
  try { payload = JSON.parse(error.body) as typeof payload } catch { /* Non-JSON responses use the status below. */ }
  const message = typeof payload.message === 'string' ? payload.message : ''
  const errors = typeof payload.errors === 'object' && payload.errors !== null ? payload.errors as Record<string, unknown> : {}
  if (error.status === 409) {
    const notReady = readinessRefusalText(error)
    if (notReady) return { robotCode: notReady }
    if (typeof errors.code === 'string' && poiVerifyConflicts[errors.code]) return poiVerifyConflicts[errors.code]
    if (message.includes('already exists')) return { form: 'Phiên bản POI này đã có kết quả kiểm chứng. Đóng cửa sổ này để tải lại danh sách.' }
  }
  if (error.status === 404 && message.toLowerCase().includes('robot')) return { robotCode: 'Robot này không còn trong danh sách đã đăng ký. Chọn robot khác.' }
  if (error.status !== 400) return { form: errorText(error) }
  const detail = apiErrorDetail(error)
  if (detail) return { form: detail }
  const mapped: PoiVerifyErrors = {}
  for (const field of Object.keys(errors).map(name => name.toLowerCase())) {
    if (field.includes('robotcode')) mapped.robotCode = 'Chọn robot vật lý đã kiểm tra.'
    else if (field.includes('evidencenote')) mapped.evidenceNote = 'Nhập ghi chú bằng chứng, tối đa 2000 ký tự.'
    else if (field.includes('reason')) mapped.reason = 'Lý do không đạt tối đa 1000 ký tự.'
  }
  return Object.keys(mapped).length ? mapped : { form: 'Máy chủ từ chối kết quả này. Đạt cần đủ cả bốn mục; Không đạt cần lý do và ít nhất một mục chưa đạt.' }
}

export type RouteTestErrors = { robotCode?: string; staff?: string; form?: string }

const routeTestConflicts: Record<string, RouteTestErrors> = {
  STAFF_PARTICIPANT_REQUIRED: { staff: 'Người đi cùng phải là tài khoản Staff đang hoạt động. Chọn lại Staff.' },
  SEPARATE_TEST_ROLES_REQUIRED: { staff: 'Người kiểm tra và Staff đi cùng phải là hai tài khoản khác nhau.' },
  ROUTE_NOT_SUBMITTED: { form: 'Phiên bản tuyến này chưa được gửi kiểm chứng.' },
  POI_VERIFICATION_STALE: { form: 'Có POI trong tuyến không còn kết quả đạt. Staff cần tạo phiên bản tuyến mới.' },
  IDEMPOTENCY_CONFLICT: { form: 'Yêu cầu này đã được gửi với nội dung khác. Đóng cửa sổ này và mở lại.' },
}

export function routeTestErrors(error: unknown): RouteTestErrors {
  if (!(error instanceof ApiError)) return { form: errorText(error) }
  let payload: { errors?: unknown; message?: unknown } = {}
  try { payload = JSON.parse(error.body) as typeof payload } catch { /* Non-JSON responses use the text below. */ }
  const errors = typeof payload.errors === 'object' && payload.errors !== null ? payload.errors as { code?: unknown } : {}
  const notReady = readinessRefusalText(error)
  if (notReady) return { robotCode: notReady }
  if (typeof errors.code === 'string' && routeTestConflicts[errors.code]) return routeTestConflicts[errors.code]
  if (error.status === 404 && typeof payload.message === 'string' && payload.message.toLowerCase().includes('robot')) return { robotCode: 'Robot này không còn trong danh sách đã đăng ký. Chọn robot khác.' }
  if (error.status === 400) return { form: apiErrorDetail(error) ?? 'Máy chủ từ chối kết quả này. Đạt cần đủ cả ba mục; Không đạt cần lý do và ít nhất một mục chưa đạt.' }
  return { form: errorText(error) }
}

const releaseInspectionRefusals: Record<string, string> = {
  ROBOT_TOUR_ACTIVE: 'Tour đang giữ robot này chưa kết thúc. Người vận hành cần kết thúc Tour trước khi trả robot.',
  ROBOT_COMMAND_OPEN: 'Robot còn lệnh đang mở hoặc lệnh chưa đối soát. Người vận hành cần đối soát lệnh đó trước.',
  ROBOT_NOT_HELD: 'Robot không còn bị giữ và không chờ kiểm tra. Đóng cửa sổ này để tải lại.',
  STALE_VERSION: 'Robot vừa thay đổi. Đóng cửa sổ này, bấm Cập nhật trạng thái rồi thử lại.',
  IDEMPOTENCY_CONFLICT: 'Yêu cầu này đã được gửi với nội dung khác. Đóng cửa sổ này và mở lại.',
}

/** Vietnamese text for a refused release-inspection (ADR-0043 D13); unknown refusals fall back to the server message. */
export function releaseInspectionError(error: unknown) {
  if (!(error instanceof ApiError)) return errorText(error)
  if (error.status === 403) return 'Chỉ Technical Staff được trả robot sau kiểm tra tại chỗ.'
  let payload: { errors?: unknown } = {}
  try { payload = JSON.parse(error.body) as typeof payload } catch { /* Non-JSON responses use the text below. */ }
  const errors = typeof payload.errors === 'object' && payload.errors !== null ? payload.errors as { code?: unknown } : {}
  if (typeof errors.code === 'string' && releaseInspectionRefusals[errors.code]) return releaseInspectionRefusals[errors.code]
  return errorText(error)
}

export const stamp =(iso: string | null) => iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '-'
