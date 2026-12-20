import { ApiError, apiErrorDetail, apiServerErrorText } from '../../api/client'
import { formatDateTime, formatDayMonth, formatTime } from '../../components/ui/date-time'
import type { StatusTone } from '../../components/ui/status-tone'
import type { BridgeVersionView, DeploymentCheck, MapVersion, MapVersionItem, PhysicalRobotConnectionStatus, PhysicalRobotOption, RobotCredentialView } from './api/technical'
import type { MappingSessionView } from './api/mapping-sessions'

export const connectionStatusLabel = (status: PhysicalRobotConnectionStatus) => ({
  UNCONFIRMED: 'Chưa xác nhận kết nối',
  CONNECTED: 'Trực tuyến',
  DISCONNECTED: 'Đã xác nhận · Mất kết nối',
  AWAITING_DATA: 'Đã xác nhận · Chưa nhận dữ liệu',
  WRONG_MAP: 'Sai bản đồ',
})[status]

/** A robot without a map that still polls: it sends no telemetry until it has one (ADR-0090 AWAITING_MAP). */
export const awaitingMapLabel = 'Đã xác nhận · Chờ gán bản đồ'

/** The MiniPC last seen on this robot is now reporting as another robot (and this robot is not currently connected). */
export const isHostMoved = (robot: Pick<PhysicalRobotOption, 'connectionStatus' | 'hostMovedToRobotId' | 'hostMovedAt'>) =>
  robot.connectionStatus !== 'CONNECTED' && Boolean(robot.hostMovedToRobotId && robot.hostMovedAt)

/** Shown in place of "Mất kết nối" when the MiniPC moved to another robot identity. */
export const hostMovedText = (
  robot: Pick<PhysicalRobotOption, 'lastHostname' | 'lastHostId' | 'hostMovedToRobotId' | 'hostMovedToRobotCode' | 'hostMovedAt'>,
  allRobots?: ReadonlyArray<Pick<PhysicalRobotOption, 'id' | 'robotCode'>>,
) => {
  const host = robot.lastHostname?.trim() || robot.lastHostId?.trim() || 'này'
  const target = robot.hostMovedToRobotCode?.trim()
    || allRobots?.find(other => other.id === robot.hostMovedToRobotId)?.robotCode
    || 'robot khác'
  return `MiniPC ${host} đã chuyển sang ${target} lúc ${formatTime(robot.hostMovedAt)}`
}

/** What an older server appended before ADR-0090: editing the map on the MiniPC by hand, which the robot now does itself. */
const manualMiniPcEdit = /\s*Đổi MapKey\/FrameId trên MiniPC\.?/
const selfLoadSentence = 'Robot tự tải và nạp bản đồ đang gán; nạp xong bấm Cập nhật trạng thái, nạp thất bại thì bấm Nạp lại.'

/**
 * WRONG_MAP: the robot is sending, but on another map than the one it holds. The server's own sentence is used (it
 * also covers a FrameId-only mismatch); this text is for a report that carries none. An older server's "edit it on the
 * MiniPC" ending is replaced by the self-load sentence (ADR-0090).
 */
export const wrongMapText = (report: { mapKey: string; message?: string | null }, assignedMapKey: string | null) => {
  const message = report.message?.trim()
  if (message && manualMiniPcEdit.test(message)) return `${message.replace(manualMiniPcEdit, '').trim()} ${selfLoadSentence}`
  return message || `Robot đang gửi dữ liệu theo ${report.mapKey}, bị từ chối vì đang gán ${assignedMapKey ?? 'bản đồ khác'}. ${selfLoadSentence}`
}

/**
 * "Bản đồ đang báo về" in the connection details: the map of the newest report the robot sent. A report refused for
 * the wrong map is never shown as the current map: the row then says there is no data on the assigned map and the
 * warning names what was refused. An older server without latestReportMapKey vouches only for the assigned map.
 */
export const reportedMapText = (robot: Pick<PhysicalRobotOption, 'connectionStatus' | 'lastRejectedReport' | 'latestReportMapKey' |
  'latestReportFrameId' | 'assignedMapKey' | 'assignedFrameId' | 'readiness'>): { value: string; known: boolean; warning: string | null } => {
  const none = robot.assignedMapKey ? 'Chưa có dữ liệu theo bản đồ đang gán' : 'Chưa có dữ liệu'
  if (robot.connectionStatus === 'WRONG_MAP' && robot.lastRejectedReport) {
    return { value: none, known: false, warning: wrongMapText(robot.lastRejectedReport, robot.assignedMapKey) }
  }
  const vouched = robot.latestReportMapKey === undefined && robot.readiness?.reportingOnAssignedMap
  const mapKey = vouched ? robot.assignedMapKey : robot.latestReportMapKey
  const frameId = vouched ? robot.assignedFrameId : robot.latestReportFrameId
  if (!mapKey) return { value: none, known: false, warning: null }
  const value = frameId ? `${mapKey} · ${frameId}` : mapKey
  const differs = Boolean(robot.assignedMapKey) &&
    (mapKey !== robot.assignedMapKey || Boolean(frameId && robot.assignedFrameId && frameId !== robot.assignedFrameId))
  return { value, known: true, warning: differs
    ? `Lệch bản đồ đang gán ${robot.assignedMapKey}${robot.assignedFrameId ? ` · ${robot.assignedFrameId}` : ''}. ${selfLoadSentence}`
    : null }
}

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
  assignOnRobotPage: 'Gán bản đồ trong trang Robot',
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

/** Step 4 in the words of the 08/12 brief: one on-site tick, PASS as the main button, FAIL as the secondary one. */
export const deploymentFormText = {
  subtitle: 'Ghi PASS ở đây là duyệt bản đồ: phiên bản này thành Đã kiểm và dùng được cho POI, Tour.',
  guide: 'Đứng cạnh robot, so vị trí thật với chấm robot trên bản đồ. Khớp thì tick và ghi PASS; lệch thì ghi FAIL kèm mô tả.',
  tick: 'Bản đồ sạch, đúng khu vực, và robot đứng đúng vị trí trên bản đồ (đã đối chiếu tại chỗ)',
  note: 'Ghi chú',
  failReason: 'Lý do FAIL',
  pass: 'Ghi PASS',
  fail: 'Ghi FAIL',
  /** The server needs a note; a PASS without one records what the tick confirmed. */
  passNote: 'Đã đối chiếu tại chỗ: bản đồ sạch, đúng khu vực, và robot đứng đúng vị trí trên bản đồ.',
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
 * 09/12 (ADR-0092): the setup is three steps (1 Register, 2 MiniPC identity, 3 Connection); the server confirms the
 * connection on the robot's first poll with its current key, map or not. The map and the deployment check are a
 * separate section, "Bản đồ của robot", since a robot may scan a map before it holds one.
 */
export const setupText = {
  steps: {
    register: 'Đăng ký robot',
    identity: 'Danh tính MiniPC',
    connect: 'Kết nối',
    map: 'Bản đồ',
    deploy: 'Kiểm tra triển khai',
  },
  mainLine: {
    key: 'Danh tính MiniPC: cấp khóa và chạy lệnh cài',
    map: 'Gán bản đồ cho robot',
    connect: 'Chờ MiniPC kết nối bằng khóa hiện tại',
    minipc: 'Chờ robot tự nạp bản đồ mới',
    deploy: (mapText: string | null) => mapText ? `Kiểm tra triển khai trên ${mapText}` : 'Kiểm tra triển khai',
    release: 'Kiểm tra tại chỗ rồi trả robot',
    scanning: 'Robot đang quét bản đồ',
  } as const,
  /** The two boxes of the setup dialog. */
  setupTitle: 'Thiết lập robot',
  /** Step 3 while it is the step to do: what makes it done. */
  connectHintWaiting: 'Sau khi chạy robot fleet setup, dịch vụ Fleet trên MiniPC tự kết nối bằng khóa vừa cấp. Kết nối xong thì bước này tự đánh dấu.',
  /** Step 3 before a key exists. */
  connectNeedsKey: 'Cấp khóa ở bước 2 trước, rồi chạy robot fleet setup trên MiniPC.',
  /** Step 2 once a key exists: the install is done on the MiniPC, the connection is step 3. */
  identityIssued: 'Đã cấp khóa. MiniPC dùng khóa này để kết nối ở bước 3.',
  keyChecking: 'Đang kiểm tra khóa…',
  keyHint: 'Cấp khóa rồi chạy ngay lệnh cài trên MiniPC. Khóa chỉ hiện một lần, dán thẳng vào MiniPC, không cần lưu ở nơi khác.',
  issueKey: 'Cấp khóa và hiện lệnh cài',
  issuingKey: 'Đang cấp khóa…',
  /** The way to the key dialog, small, under the MiniPC identity step once the MiniPC has connected. */
  lostKey: 'Mất khóa hoặc thay MiniPC?',
  /** A key but no connection yet: the key may never have reached the MiniPC, and it is shown only once. */
  neverConnected: 'Robot chưa kết nối lần nào. Nếu MiniPC chưa được nhập khóa, hoặc bạn không còn giữ khóa, hãy cấp lại khóa để lấy lệnh cài.',
  /** Step 2 before the first connection: the only button there; it confirms, rotates, then shows the install command. */
  rotateKey: 'Cấp lại khóa',
  keyUnknown: 'Không tải được trạng thái khóa.',
  /** Step 2 (08/12): done only once the MiniPC connected with the CURRENT key (BR-23c); a new key starts it over. */
  identityNoKey: 'Chưa cấp khóa. Bấm Cấp khóa, rồi chạy robot fleet setup trên MiniPC.',
  identityWaiting: (hint: string | null, issuedAt: string | null, issuedByName: string | null) =>
    `Khóa …${hint ?? '????'}${issuedAt ? ` đã cấp lúc ${issuedAt} bởi ${issuedByName ?? 'lệnh trên máy chủ'}` : ' đã cấp'}. Đang chờ MiniPC kết nối bằng khóa này.`,
  identityConnected: (hint: string | null, connectedAt: string) => `Khóa …${hint ?? '????'} · MiniPC đã kết nối bằng khóa này lúc ${connectedAt}.`,
  identityRunningOnHost: (hint: string | null, hostname: string) => `Khóa …${hint ?? '????'} · đang chạy trên ${hostname}`,
  /** The map step while step 3 is not done: the LoadMap waits (it does not expire) until the robot polls with the current key. */
  mapWaitsForKey: (mapText: string) => `Đã gán ${mapText}. Lệnh nạp sẽ được giao khi MiniPC kết nối bằng khóa hiện tại.`,
  /** Step 3 done, when no map is assigned yet. */
  identityDoneNoMap: 'Đã kết nối. Tiếp theo: gán bản đồ ở mục Bản đồ của robot, hoặc quét bản đồ bằng robot ở trang Bản đồ.',
  noMapsAvailable: 'Chưa có bản đồ. Tải bản đồ lên ở trang Bản đồ, rồi quay lại đây để gán.',
  openMapsPage: 'Mở trang Bản đồ',
  mapHint: 'Chọn khu vực và phiên bản bản đồ; robot sẽ tự tải gói, kiểm checksum và nạp lại.',
  // The web cannot know whether the key reached the MiniPC, only that one was issued.
  // ADR-0090: nothing is typed on the MiniPC for a map; the robot downloads, checks and loads it by itself.
  connectHint: 'Robot tự tải và nạp bản đồ đã gán khi dịch vụ Fleet chạy, không cần sửa gì trên MiniPC. Robot nạp xong thì bấm Cập nhật trạng thái; nạp thất bại thì bấm Nạp lại.',
  /** CONFIGURE_MINIPC: the robot has connected before, but not on the map assigned since. */
  configureHint: 'Robot đang tự tải và nạp bản đồ mới, không cần sửa gì trên MiniPC. Robot nạp xong thì bấm Cập nhật trạng thái; nạp thất bại thì bấm Nạp lại.',
  deployHint: 'Khi mọi mục máy đạt, kiểm tra vị trí robot trên bản đồ rồi bấm Kiểm tra triển khai để ghi kết quả.',
  /** A held robot is not a setup step: its release is in the Vận hành group. */
  held: 'Robot đang chờ kiểm tra tại chỗ, xem mục Vận hành.',
  /** READY on the server, but the robot's own report says it cannot drive a Tour yet (2.7). Display only. */
  readyNotDriving: 'Đã thiết lập xong. Robot đang báo chưa định vị, chưa chạy Tour được.',
  deactivated: (at: string, reason?: string | null) => `Ngừng sử dụng từ ${at}. Lý do: ${reason}. Sau khi kích hoạt lại cần cấp khóa mới (bước 2) và gán lại bản đồ (mục Bản đồ của robot).`,
}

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

/** "Điều phối Tour" in the setup dialog (1.6, ADR-0049 Decision 8). The server still refuses a robot that is not ready. */
export const dispatchText = {
  offHint: 'Bật để Tour trên web gửi được lệnh cho robot. Tắt khi robot cần sửa hoặc không dùng.',
  evidenceLabel: 'Bằng chứng chạy thử có giám sát',
  evidenceNote: 'GATE A',
  notReady: 'Robot chưa sẵn sàng trên bản đồ được gán. Làm xong các bước thiết lập trước.',
}

/** Map management (1.7, 2.8, one-way assignment 05/12). */
export const mapText = {
  usedByRobot: (name: string | null, code: string) => name ? `Robot đang dùng: ${name} (${code})` : `Robot đang dùng: ${code}`,
  /** Area title badge when no robot is assigned to any of its versions. */
  noRobotForArea: 'Chưa có robot',
  /** An area's header once a robot holds one of its versions. */
  areaAssigned: (robotCode: string, checked: boolean) => `Đã gán · ${robotCode} · ${checked ? 'đã kiểm' : 'chưa kiểm'}`,
  noRobotUsingMap: 'Chưa robot nào dùng phiên bản này.',
  uncheckedDetail: 'Chưa qua kiểm tra triển khai nên chưa dùng được cho POI và Tour. Hình sạch → Gán robot để kiểm. Bẩn → Tải .zip về sửa rồi Tải lên phiên bản đã sửa.',
  downloadToEdit: 'Tải .zip về sửa',
  assignToCheck: 'Gán robot để kiểm',
  uploadEditedZip: 'Tải lên phiên bản đã sửa (.zip)',
  downloadedToast: (fileName: string) => `Đã tải ${fileName}. Sửa xong, nén lại và bấm Tải lên phiên bản đã sửa.`,
  areaHeldByRobot: (robot: string) => `${robot} đang giữ bản đồ của khu vực này. Gỡ gán trước khi ngừng sử dụng hoặc xóa khu vực.`,
  openRobotsPage: 'Mở trang Robot',
  openRobotSetup: 'Mở thiết lập robot',
  download: 'Tải tệp bản đồ (.zip)',
  downloading: 'Đang tải…',
  checksumHint: 'So với sha256sum của tệp ZIP này trên MiniPC.',
  noRobotYet: (count: number) => `${count} bản đồ chưa có robot`,
}

/**
 * Where a map version came from (ADR-0092), for the "Nguồn" column: "Tải lên", "Robot quét · amr_05 · 09/12" or
 * "Chỉnh từ v1". A version from an older server has no source and was uploaded.
 */
export function mapSourceLabel(map: Pick<MapVersion, 'source' | 'scannedByRobotCode' | 'scanEndedAt' | 'uploadedAt' | 'sourceVersionNumber'>): string {
  if (map.source === 'ROBOT_SCAN') return ['Robot quét', map.scannedByRobotCode, formatDayMonth(map.scanEndedAt ?? map.uploadedAt)].filter(Boolean).join(' · ')
  if (map.source === 'EDITED') return mapSourceKind(map)
  return 'Tải lên'
}

/**
 * The source alone, as the version list shows it: "Robot quét" or "Tải lên". An edited package came in as an upload,
 * so it reads "Tải lên · chỉnh từ vN" when the version it was edited from is known. No source (older server): an upload.
 */
export function mapSourceKind(map: Pick<MapVersion, 'source' | 'sourceVersionNumber'>): string {
  if (map.source === 'ROBOT_SCAN') return 'Robot quét'
  if (map.source === 'EDITED' && map.sourceVersionNumber) return `Tải lên · chỉnh từ v${map.sourceVersionNumber}`
  return 'Tải lên'
}

/** "Tải bản chỉnh" exists only on a version a robot scanned or one already edited from it; an uploaded one is edited off the web. */
export const canUploadEdited = (map: Pick<MapVersion, 'source'>) => map.source === 'ROBOT_SCAN' || map.source === 'EDITED'

/** Where a version came from with its date, in one phrase: "Tải lên …", "Robot quét · amr_01 · 05/12", "Tải lên · chỉnh từ v2 · …". */
export function versionOrigin(map: Pick<MapVersion, 'source' | 'scannedByRobotCode' | 'scanEndedAt' | 'uploadedAt' | 'sourceVersionNumber'>): string {
  if (map.source === 'ROBOT_SCAN') return mapSourceLabel(map)
  if (map.source === 'EDITED') return `${mapSourceLabel(map)} · ${formatDateTime(map.uploadedAt)}`
  return `Tải lên ${formatDateTime(map.uploadedAt)}`
}

export type MapCheckStatus = {
  /** True when at least one PASS deployment check exists on this version. */
  checked: boolean
  /** Robot code of the latest PASS check, when known. */
  robotCode: string | null
  /** Table and detail badge: "Đã kiểm · <robot>" or "Chưa kiểm triển khai" (or "Tệp không hợp lệ" when invalid). */
  label: string
  /** Version picker suffix: "(đã kiểm · <robot>)" or "(chưa kiểm triển khai)". */
  suffix: string
  tone: StatusTone
}

function latestPassedCheck(item: Pick<MapVersionItem, 'technicalCheckStatus' | 'preparationEvidence' | 'latestDeployment'>): DeploymentCheck | null {
  const candidates: DeploymentCheck[] = []
  if (item.latestDeployment?.passed) candidates.push(item.latestDeployment)
  if (item.preparationEvidence && (item.preparationEvidence.passed === true || (item.technicalCheckStatus === 'PASSED' && item.preparationEvidence.passed !== false))) {
    candidates.push(item.preparationEvidence)
  }
  if (!candidates.length) return null
  return candidates.sort((a, b) => Date.parse(b.checkedAt || '') - Date.parse(a.checkedAt || ''))[0]
}

/**
 * Map version check status for the Maps table, detail dialog and robot assignment picker:
 * "Chưa kiểm" when no PASS deployment check exists on this version, or "Đã kiểm · <robot>" for the latest PASS.
 * Uses `latestPassedDeployment` directly when supplied by the API; falls back to legacy fields only for fixtures that omit it.
 */
export function mapCheckStatus(
  item: Pick<MapVersionItem, 'map' | 'technicalCheckStatus' | 'preparationEvidence' | 'latestDeployment' | 'latestPassedDeployment' | 'runningRobot' | 'currentlyDeployedOn'>,
): MapCheckStatus {
  if (item.map.validationStatus !== 'VALID') {
    return { checked: false, robotCode: null, label: 'Tệp không hợp lệ', suffix: '(tệp không hợp lệ)', tone: 'danger' }
  }
  if (item.latestPassedDeployment !== undefined) {
    if (!item.latestPassedDeployment) {
      return { checked: false, robotCode: null, label: 'Chưa kiểm triển khai', suffix: '(chưa kiểm triển khai)', tone: 'muted' }
    }
    const robotCode = item.latestPassedDeployment.robotCode || null
    return {
      checked: true,
      robotCode,
      label: robotCode ? `Đã kiểm · ${robotCode}` : 'Đã kiểm',
      suffix: robotCode ? `(đã kiểm · ${robotCode})` : '(đã kiểm)',
      tone: 'ok',
    }
  }
  const pass = latestPassedCheck(item)
  if (pass) {
    const robotCode = pass.robotCode || null
    return {
      checked: true,
      robotCode,
      label: robotCode ? `Đã kiểm · ${robotCode}` : 'Đã kiểm',
      suffix: robotCode ? `(đã kiểm · ${robotCode})` : '(đã kiểm)',
      tone: 'ok',
    }
  }
  if (item.technicalCheckStatus === 'PASSED') {
    const fallbackRobot = (item.runningRobot?.readiness.state === 'READY' ? item.runningRobot.robotCode : null)
      ?? item.currentlyDeployedOn?.[0]?.robotCode
      ?? null
    return {
      checked: true,
      robotCode: fallbackRobot,
      label: fallbackRobot ? `Đã kiểm · ${fallbackRobot}` : 'Đã kiểm',
      suffix: fallbackRobot ? `(đã kiểm · ${fallbackRobot})` : '(đã kiểm)',
      tone: 'ok',
    }
  }
  return { checked: false, robotCode: null, label: 'Chưa kiểm triển khai', suffix: '(chưa kiểm triển khai)', tone: 'muted' }
}

/**
 * Adding a map (upload or robot scan) and scanning with a robot (ADR-0092), in plain words:
 * "quét", "bản đồ đang dựng", "chưa kiểm", "đã kiểm" — never ROS names or approval/draft jargon.
 * Error codes are printed with their reason so a report to the robot team can quote them.
 */
/** Cancelling a POI check run or a route test run: one sentence for both, only the name differs. */
export const cancelRunText = {
  title: (name: string) => `Hủy lần chạy thử ${name}?`,
  description: (robotCode: string) => `Lệnh di chuyển trên ${robotCode} sẽ bị hủy. Bạn có thể chạy lại sau khi hủy.`,
  confirm: 'Hủy lần chạy',
  busy: 'Đang hủy…',
} as const

export const mappingText = {
  importExistingMap: 'Nhập bản đồ có sẵn',
  importNewMapTitle: 'Nhập bản đồ có sẵn',
  /** "Quét bằng robot" at the top of Bản đồ: creates a new area by scanning with a robot. */
  scanWithRobot: 'Quét bằng robot',
  scanTitle: 'Quét bằng robot',
  scanDescription: 'Robot dựng bản đồ cho khu vực mới khi được lái quanh khu vực.',
  rescanTitle: 'Quét lại',
  rescanNote: 'Robot dựng lại bản đồ; xong sẽ thành phiên bản mới của khu vực này.',
  rescanBlockedByRobot: (robotCode: string) => `Bỏ gán ${robotCode} trước khi quét lại`,
  scanGuide: 'Sau khi bắt đầu, lái robot bằng teleop trên MiniPC; trang sẽ hiện bản đồ đang dựng.',
  /** "Tải phiên bản mới" on an area: only the .zip, the area is the one pressed. */
  uploadVersionTitle: 'Tải phiên bản mới',
  uploadVersionNote: 'Bản đã chỉnh sửa từ phiên bản trước; thành phiên bản mới của khu vực này',
  uploadVersionSubtitle: 'Phiên bản mới chưa robot nào dùng cho tới khi gán trong trang Robot.',
  zipHint: 'Gồm 1 tệp .yaml và 1 tệp .pgm ở gốc ZIP',
  uploadAction: 'Tải lên',
  uploadingAction: 'Đang tải…',
  /** On every version in the list: the stored package, as the server saved it. */
  downloadZip: 'Tải xuống .zip',
  start: 'Bắt đầu',
  starting: 'Đang bắt đầu…',
  noEligibleRobot: 'Chưa có robot nào quét được. Robot cần đã kết nối bằng khóa hiện tại, chưa gán bản đồ, không trong Tour và không đang quét.',
  unassign: 'Bỏ gán',
  unassigning: 'Đang bỏ gán…',
  unassignTitle: (mapLabel: string, robotCode: string) => `Bỏ gán ${mapLabel} khỏi ${robotCode}?`,
  unassignDescription: 'Robot sẽ không nhận Tour cho tới khi gán và kiểm lại.',
  /** Under a robot just unassigned in the scan popup that is still offline: the clear waits for it. */
  unassignPending: 'Robot sẽ nhận lệnh bỏ gán khi kết nối lại',
  /** Beside a greyed robot's name in the scan picker; the other refusals use the server's sentence (MAPPING_START_BLOCK). */
  scanReason: {
    scanning: 'đang quét',
    in_tour: 'đang trong Tour',
    no_key: 'chưa cấp khóa',
    assigned: (mapLabel: string) => `đang gán bản đồ ${mapLabel}`,
    offline: (since: string | null) => since ? `mất kết nối từ ${since}` : 'chưa kết nối lần nào',
  },
  /** Beside a robot that can scan, from its last poll. The owner asked for "online" here. */
  online: (ago: string) => `online ${ago}`,
  robotHint: 'Chọn robot đã xác nhận khóa, online trong 30 giây qua và chưa gán bản đồ.',
  guide: 'Lái robot bằng teleop trên MiniPC. Bấm Kết thúc khi đã đi hết khu vực.',
  /** The picture area before the robot's first frame: a short note, never a large empty box. */
  waitingFirstImage: 'Đang chờ robot gửi ảnh đầu tiên',
  waitingFirstImageDetail: 'Bản đồ đang dựng hiện ở đây khi robot bắt đầu quét. Thời gian quét tính từ ảnh đầu tiên.',
  lastPreview: (time: string) => `Ảnh mới nhất lúc ${time}`,
  noPreview: 'Chưa có ảnh bản đồ đang dựng.',
  waitingForRobot: 'Đang chờ robot',
  scanTime: 'Thời gian đã quét',
  /** Shown under "Đang chờ robot" once a minute passed with no picture; the command is printed as code. */
  noPreviewAfterMinute: { before: 'Chưa nhận ảnh từ robot sau 1 phút. Kiểm', command: 'robot fleet status', after: 'trên MiniPC hoặc Hủy phiên.' },
  previewAlt: (areaName: string) => `Bản đồ đang dựng của ${areaName}`,
  finish: 'Kết thúc',
  finishing: 'Đang gửi…',
  cancel: 'Hủy phiên quét',
  cancelTitle: (areaName: string) => `Hủy phiên quét ${areaName}?`,
  cancelDescription: 'Robot dừng quét và không lưu gì. Không tạo phiên bản bản đồ; robot trở về trạng thái đã kết nối, chưa gán bản đồ.',
  cancelReasonLabel: 'Lý do hủy',
  finishNeedsStart: 'Kết thúc được khi robot đã bắt đầu quét.',
  saving: 'Đang lưu và tải lên',
  savingDetail: 'Robot đang lưu bản đồ đang dựng thành gói và tải lên máy chủ.',
  done: (areaName: string, versionNumber: number | null) => `Đã tạo phiên bản ${versionNumber ? `v${versionNumber}` : 'mới'} cho ${areaName}`,
  doneNext: 'Phiên bản mới chưa kiểm. Bước tiếp theo: gán cho robot để kiểm.',
  assignToCheck: 'Gán cho robot để kiểm',
  openVersion: (versionNumber: number | null) => versionNumber ? `Xem phiên bản v${versionNumber}` : 'Xem phiên bản',
  cancelledReason: (note: string) => `Lý do: “${note}”.`,
  /** Under a finished session: the server keeps frames in memory only while the scan runs (ADR-0092). */
  noImageAfterEnd: 'Ảnh bản đồ đang dựng chỉ có trong lúc quét, máy chủ không lưu lại sau khi phiên kết thúc.',
  versionFact: 'Phiên bản bản đồ',
  versionUnchecked: (versionNumber: number | null) => `${versionNumber ? `v${versionNumber}` : 'Mới'} · chưa kiểm`,
  versionNone: 'Không tạo',
  cancelled: 'Đã hủy phiên quét',
  failed: 'Phiên quét bị lỗi',
  noVersion: 'Không tạo phiên bản bản đồ. Robot trở về trạng thái đã kết nối, chưa gán bản đồ.',
  retry: 'Thử lại',
  /** On a cancelled or failed session: opens a new scan with the same robot and area. */
  rescanArea: (areaName: string) => `Quét lại khu vực ${areaName}`,
  backToMaps: 'Về Bản đồ',
  retryStop: 'Robot vẫn đang quét: Thử lại gửi lệnh kết thúc lần nữa.',
  stillRunning: 'Robot báo chương trình quét vẫn chạy. Nếu không bắt đầu lại được, kiểm tra trên MiniPC.',
  codeLabel: 'Mã lỗi',
  /** The Robot page's map section while the robot scans. */
  robotScanning: (areaName: string, since: string) => `Đang quét khu vực ${areaName} từ ${since}`,
  openSession: 'Mở phiên quét',
  assignLocked: 'Robot đang quét bản đồ. Kết thúc hoặc hủy phiên quét rồi mới gán.',
  activeSessions: 'Phiên quét đang chạy',
  /** The dashboard's work list. */
  actionRunning: (areaName: string) => `Đang quét bản đồ ${areaName}`,
  actionSaving: (areaName: string) => `Đang lưu bản đồ quét ${areaName}`,
  actionFailed: (areaName: string) => `Quét bản đồ ${areaName} bị lỗi`,
  actionRobot: (robotCode: string, since: string) => `Robot ${robotCode}, bắt đầu lúc ${since}`,
  stateLabel: { RUNNING: 'Đang quét', SAVING: 'Đang lưu và tải lên', COMPLETED: 'Xong', CANCELLED: 'Đã hủy', FAILED: 'Lỗi' } as Record<MappingSessionView['state'], string>,
  edited: {
    upload: 'Tải bản chỉnh',
    uploading: 'Đang tải…',
    download: 'Tải về',
    hint: (areaName: string) => `Bản chỉnh sẽ thành phiên bản kế tiếp của ${areaName}.`,
  },
}

/** Why a session ended, by its code; an unknown code still prints with a generic reason. */
/**
 * Why a scan cannot start, by the server's code: the robot codes come in `mappingStart.reasonCode` (and as a 409 on
 * start when the list was stale); AREA_MAPPING depends on the area, so it only comes as a 409.
 */
const MAPPING_START_BLOCK: Record<string, string> = {
  ROBOT_DEACTIVATED: 'Robot đã ngừng dùng.',
  ROBOT_CREDENTIAL_NOT_CONFIRMED: 'MiniPC chưa kết nối bằng khóa hiện tại. Chạy robot fleet setup trên MiniPC.',
  ROBOT_MAP_ASSIGNED: 'Bỏ gán bản đồ cho robot trước khi quét.',
  ROBOT_MAPPING: 'Robot đang quét khu vực khác.',
  ROBOT_IN_TOUR: 'Robot đang hoặc sắp chạy Tour.',
  ROBOT_RESERVED: 'Robot đang hoặc sắp chạy Tour.',
  ROBOT_COMMAND_OPEN: 'Robot đang làm lệnh khác. Đợi lệnh đó xong rồi thử lại.',
  AREA_MAPPING: 'Khu vực này đang có phiên quét khác. Chọn khu vực khác hoặc đợi phiên đó xong.',
}

/** 409 codes on start whose reason is shown beside "Bắt đầu quét" (ROBOT_OFFLINE has its own sentence). */
export const MAPPING_START_GATE_CODES = ['ROBOT_OFFLINE', ...Object.keys(MAPPING_START_BLOCK)]

/** Of those, the ones about the robot: the robot list is read again so its rows and gate catch up. */
export const isRobotStartGateCode = (code: string) => code !== 'AREA_MAPPING' && MAPPING_START_GATE_CODES.includes(code)

/** One sentence for the reason beside "Bắt đầu quét"; `lastPollAgo` fills the offline one, an unknown code is quoted. */
export function mappingStartBlockText(code: string, lastPollAgo: string | null): string {
  if (code === 'ROBOT_OFFLINE') {
    return lastPollAgo
      ? `Robot mất kết nối (lần cuối ${lastPollAgo}). Kiểm robot fleet status trên MiniPC.`
      : 'Robot chưa kết nối lần nào. Kiểm robot fleet status trên MiniPC.'
  }
  return MAPPING_START_BLOCK[code] ?? `Chưa bắt đầu quét được với robot này.${code === 'UNKNOWN' ? '' : ` Mã lỗi: ${code}.`}`
}

const MAPPING_END_REASON: Record<string, string> = {
  SAVE_FAILED: 'Robot không lưu được bản đồ đang dựng.',
  PACKAGE_INVALID: 'Gói bản đồ robot tạo ra không hợp lệ.',
  UPLOAD_FAILED: 'Robot không tải được gói bản đồ lên máy chủ.',
  MAP_TOPIC_SILENT: 'Robot không còn nhận được bản đồ đang dựng nên không lưu được.',
  LAUNCH_FAILED: 'Robot không khởi động được chế độ quét bản đồ.',
  NAV_STOP_FAILED: 'Robot không tắt được điều hướng để bắt đầu quét.',
  BAD_COMMAND: 'Lệnh không hợp lệ: bridge trên MiniPC không đọc được lệnh quét (thường do bridge cũ hơn máy chủ). Cập nhật bridge trên MiniPC rồi bắt đầu lại.',
  STREAM_CHANGED: 'Kết nối của robot khởi động lại trước khi bắt đầu quét. Quét lại.',
  START_TIMEOUT: 'Robot không báo đã bắt đầu quét trong thời gian chờ.',
  STOP_TIMEOUT: 'Robot không báo đã lưu xong trong thời gian chờ.',
  ROBOT_LOST: 'Mất liên lạc với robot trong lúc quét.',
  CANCELLED_BY_STAFF: 'Technical Staff đã hủy phiên quét.',
  MAP_PACKAGE_DUPLICATE: 'Gói bản đồ trùng với một phiên bản đã có của khu vực này.',
  AREA_RETIRED: 'Khu vực đã ngừng sử dụng nên gói bản đồ không được lưu. Khôi phục khu vực rồi quét lại.',
}
export const mappingEndReasonText = (code: string | null | undefined) =>
  (code && MAPPING_END_REASON[code]) || 'Phiên quét dừng vì một lỗi chưa rõ.'
/** Why the robot refused a scan command (its ReasonCode), for the status line: the sentence when known, else the code. */
export const mappingCommandFailureText = (code: string) => MAPPING_END_REASON[code] ?? `Lỗi chưa rõ (mã ${code}).`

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
  doneNext: 'Dán nhãn mã này lên robot. Bước tiếp theo: cài Danh tính MiniPC trong Thiết lập.',
}

/** A refused rename: a stale row version is said plainly, since reloading and saving again is the fix. */
export function robotRenameErrorText(error: unknown): string {
  return apiErrorCode(error) === 'ROBOT_CONCURRENCY_CONFLICT' ? 'Robot vừa được người khác cập nhật. Tải lại rồi thử lại.' : errorText(error)
}

export function errorText(error: unknown) {
  const server = apiServerErrorText(error)
  if (server) return server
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

/** A robot map assignment refused because the robot row changed since the dialog loaded it. */
export const isStaleRobotMapAssignment = (error: unknown) =>
  ['ROBOT_MAP_ASSIGNMENT_STALE', 'STALE_VERSION'].includes(apiErrorCode(error) ?? '')

/** Changing a robot to another version of the same area: the POIs and routes prepared on the old one stay there. */
export const robotMapReviewText = (oldVersionNumber: number) => `POI và tuyến trên v${oldVersionNumber} sẽ cần xem lại.`

export const robotMapReloadedText = {
  reloaded: 'Dữ liệu robot vừa thay đổi, đã tải lại. Bấm Lưu lần nữa.',
  deactivated: 'Dữ liệu robot vừa thay đổi, đã tải lại: robot đã ngừng sử dụng nên không gán bản đồ được.',
  versionGone: 'Dữ liệu robot vừa thay đổi, đã tải lại: phiên bản đã chọn không còn dùng được (có thể đã ngừng sử dụng). Chọn phiên bản khác rồi bấm Lưu.',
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
  ROBOT_NOT_REPORTING: 'Robot chưa gửi dữ liệu theo bản đồ đang gán sau lúc nạp. Chờ MiniPC gửi telemetry rồi bấm Cập nhật trạng thái.',
  MAP_NOT_LOADED: 'Robot chưa nạp bản đồ này sau lần gán gần nhất. Chờ robot tự nạp hoặc bấm Nạp lại.',
  MAP_LOAD_PENDING: 'Robot đang nạp bản đồ. Chờ robot nạp xong rồi ghi kiểm tra triển khai.',
  MAP_LOAD_FAILED: 'Robot nạp bản đồ thất bại. Bấm Nạp lại ở mục Bản đồ rồi thử lại.',
  MAP_NOT_DEPLOYED: 'Robot chưa sẵn sàng trên bản đồ của POI này. Mở thiết lập robot để xem lý do.',
  ROBOT_NOT_READY_FOR_ROUTE: 'Robot chưa sẵn sàng trên bản đồ của tuyến này. Mở thiết lập robot để xem lý do.',
  ROBOT_CONNECTION_UNCONFIRMED: 'Robot này chưa xác nhận kết nối. Chạy dịch vụ Fleet Sync bằng khóa hiện tại, bấm Cập nhật trạng thái rồi thử lại.',
  MAP_NOT_CURRENTLY_DEPLOYED: 'Robot chưa sẵn sàng trên bản đồ và checksum của phiên bản tuyến này. Mở thiết lập robot để xem lý do.',
  ROBOT_DEPLOYMENT_CHECK_REQUIRED: 'Robot chưa có kiểm tra triển khai đạt trên bản đồ đang gán.',
  ROBOT_DEACTIVATED: 'Robot đã ngừng sử dụng.',
}

const mapLoadErrorLabels: Record<string, string> = {
  DOWNLOAD_FAILED: 'Không tải được gói bản đồ',
  CHECKSUM_MISMATCH: 'Checksum gói bản đồ không khớp',
  NAV_START_FAILED: 'Không khởi động lại được Nav2',
  CONFIG_WRITE_FAILED: 'Không ghi được cấu hình trên MiniPC',
  LOAD_TIMEOUT: 'Quá thời gian chờ robot nạp bản đồ',
}

export function mapLoadErrorLabel(code: string | null | undefined): string {
  if (!code) return 'Lỗi không xác định'
  return mapLoadErrorLabels[code] ?? code
}

/**
 * ADR-0090: human-readable map self-load status line for the Robot setup box:
 * "Chưa gán bản đồ" -> "Đang nạp bản đồ vN" -> "Đã nạp vN lúc HH:mm" or "Nạp thất bại: <lý do>".
 */
/** How long a delivered LoadMap may take before step 3 says it is too slow and offers Nạp lại (the robot's 10 minutes). */
export const MAP_LOAD_SLOW_MS = 10 * 60 * 1000

/** A delivered LoadMap still open past MAP_LOAD_SLOW_MS. */
export const mapLoadTooSlow = (robot: Pick<PhysicalRobotOption, 'mapLoad'>, now: number) => {
  const load = robot.mapLoad
  return load?.state === 'LOADING' && Boolean(load.openCommandDeliveredAt) && now - Date.parse(load.openCommandDeliveredAt!) > MAP_LOAD_SLOW_MS
}

export function mapLoadStatusText(robot: Pick<PhysicalRobotOption, 'assignedMapVersionId' | 'assignedVersionNumber' | 'mapLoad'>, formatTime: (iso: string) => string,
  now: number = Date.now()): string {
  if (!robot.assignedMapVersionId) return 'Chưa gán bản đồ'
  const version = robot.assignedVersionNumber != null ? `v${robot.assignedVersionNumber}` : 'bản đồ'
  const load = robot.mapLoad
  if (!load) return `Chưa nạp bản đồ ${version}`
  if (load.state === 'LOADING') {
    const delivered = load.openCommandDeliveredAt
    if (!delivered) return `Đang nạp bản đồ ${version}`
    return mapLoadTooSlow(robot, now)
      ? `Nạp quá lâu: bản đồ ${version} giao lúc ${formatTime(delivered)}. Bấm Nạp lại.`
      : `Đang nạp bản đồ ${version} (giao lúc ${formatTime(delivered)})`
  }
  if (load.state === 'LOADED') {
    return load.mapLoadedAt ? `Đã nạp ${version} lúc ${formatTime(load.mapLoadedAt)}` : `Đã nạp ${version}`
  }
  if (load.state === 'FAILED') return `Nạp thất bại: ${mapLoadErrorLabel(load.lastErrorCode)}`
  return `Chưa nạp bản đồ ${version}`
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

export function mapUploadFieldErrors(error: unknown): { areaKey?: string; areaName?: string; package?: string; dimensionWarning?: string; form?: string } {
  if (!(error instanceof ApiError) || !error.body) return { form: errorText(error) }
  try {
    const payload = JSON.parse(error.body) as { errors?: Record<string, unknown>; message?: unknown }
    const errors = payload.errors
    const serverMsg = typeof payload.message === 'string' && payload.message.trim() ? payload.message : ''
    if (typeof errors === 'object' && errors !== null && 'code' in errors && errors.code === 'MAP_AREA_NAME_CONFLICT')
      return { areaKey: 'Mã khu vực này đã tồn tại. Hãy chuyển sang “Khu vực đã có” để giữ nguyên tên đã lưu.' }
    if (typeof errors === 'object' && errors !== null && 'code' in errors && errors.code === 'MAP_AREA_NAME_TAKEN')
      return { areaName: serverMsg || 'Đã có khu vực trùng tên. Chọn Khu vực đã có hoặc đặt tên khác.' }
    if (typeof errors === 'object' && errors !== null && 'code' in errors && errors.code === 'MAP_AREA_ALREADY_HAS_VERSIONS')
      return { form: serverMsg || 'Khu vực đã có phiên bản bản đồ. Dùng Quét lại hoặc Tải phiên bản mới.' }
    if (typeof errors === 'object' && errors !== null && 'code' in errors && errors.code === 'MAP_PACKAGE_DUPLICATE')
      return { package: typeof payload.message === 'string' ? payload.message : 'Gói này đã được tải lên ở khu vực này.' }
    if (typeof errors === 'object' && errors !== null && 'code' in errors && errors.code === 'PACKAGE_FROM_OTHER_AREA')
      return { package: serverMsg || 'Gói này tải xuống từ khu vực khác, không tải lên khu vực này được.' }
    if (typeof errors === 'object' && errors !== null && 'code' in errors && errors.code === 'PACKAGE_NOT_FROM_SYSTEM')
      return { package: serverMsg || 'Gói không tải xuống từ hệ thống. Khu vực mới thì quét bằng robot.' }
    if (typeof errors === 'object' && errors !== null && 'code' in errors && errors.code === 'PACKAGE_DIMENSION_MISMATCH')
      return { dimensionWarning: serverMsg || 'Khác kích thước phiên bản trước. Đúng khu vực?' }
    if (!errors || typeof errors !== 'object') return { form: typeof payload.message === 'string' ? payload.message : 'Không tải lên được gói bản đồ.' }
    const mapped: { areaKey?: string; areaName?: string; package?: string; dimensionWarning?: string; form?: string } = {}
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

/**
 * ADR-0096: "Bridge <commit>" on the robot page, and a warning when the MiniPC runs a bridge older than this server needs.
 * A robot that never reported a version is only flagged when the server has a minimum: then it is a bridge from before
 * the version was reported (or one run from source), so nobody can tell whether it is new enough.
 */
export function bridgeVersionLine(bridge: BridgeVersionView | null | undefined): { text: string; warning: string | null; note: string | null } | null {
  if (!bridge) return null
  const needed = bridge.requiredCommit ? ` (cần ${bridge.requiredCommit} trở lên)` : ''
  if (!bridge.commit) {
    return {
      text: 'Bridge chưa báo phiên bản',
      warning: bridge.requiredCommit ? `Không biết MiniPC chạy bridge bản nào${needed}: bản cũ chưa báo phiên bản.` : null,
      note: null,
    }
  }
  const text = `Bridge ${bridge.commit}`
  if (bridge.status === 'OUTDATED') return { text, warning: `MiniPC chạy bridge cũ hơn bản server cần${needed}.`, note: null }
  if (bridge.status === 'UNVERIFIABLE') return { text, warning: null, note: 'Không so được với bản server cần.' }
  return { text, warning: null, note: null }
}

/** ADR-0097: one kind of row that keeps an area, as a person reads it. */
const areaBlockerText = ({ code, count }: { code: string; count: number }) => {
  switch (code) {
    case 'MAP_ASSIGNMENT': return `${count} lần gán robot`
    case 'DEPLOYMENT_CHECK': return `${count} lần kiểm tra triển khai`
    case 'POI': return `${count} POI`
    case 'ROUTE': return `${count} tuyến`
    case 'TOUR': return `${count} Tour`
    case 'MAPPING_SESSION': return `${count} phiên quét đang chạy`
    case 'OTHER_AREA': return `${count} phiên bản ở khu khác dựa trên khu này`
    default: return `${count} dữ liệu khác`
  }
}

/** Why an area cannot be deleted, naming exactly what the server counted; the old sentence when an older server sends none. */
export const areaDeleteBlockedText = (blockers?: { code: string; count: number }[] | null) =>
  blockers?.length ? `Đã có ${blockers.map(areaBlockerText).join(', ')}, chỉ ngừng sử dụng được.` : 'Khu vực đã có dữ liệu, chỉ ngừng sử dụng được'
