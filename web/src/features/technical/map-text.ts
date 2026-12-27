import { ApiError } from '../../api/client'
import { formatDateTime, formatDayMonth } from '../../components/ui/date-time'
import type { StatusTone } from '../../components/ui/status-tone'
import { errorText } from '../../api/error-text'
import type { DeploymentCheck, MapVersion, MapVersionItem } from '../maps/api/maps'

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
