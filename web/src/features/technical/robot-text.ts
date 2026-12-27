import { ApiError } from '../../api/client'
import { formatTime } from '../../components/ui/date-time'
import { errorText, apiErrorCode } from '../../api/error-text'
import type { BridgeVersionView, PhysicalRobotOption } from '../robots/api/robots'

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

/** "Điều phối Tour" in the setup dialog (1.6, ADR-0049 Decision 8). The server still refuses a robot that is not ready. */
export const dispatchText = {
  offHint: 'Bật để Tour trên web gửi được lệnh cho robot. Tắt khi robot cần sửa hoặc không dùng.',
  evidenceLabel: 'Bằng chứng chạy thử có giám sát',
  evidenceNote: 'GATE A',
  notReady: 'Robot chưa sẵn sàng trên bản đồ được gán. Làm xong các bước thiết lập trước.',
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
