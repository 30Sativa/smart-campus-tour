import { ApiError } from '../../../api/client'
import { CloudinaryUploadError, megabytes, uploadToCloudinary } from '../../../api/cloudinary-upload'
import { technicalApi, type MapModelLandmark } from '../api/technical'
import { errorText } from '../technical-format'

/**
 * ADR-0100: a 3D model is one self-contained binary glTF (.glb) in metres. The page checks the file before asking the
 * backend to sign it, hashes it (the server keeps the SHA-256 the browser computed) and sends it straight to Cloudinary.
 */
export const MAP_MODEL_MAX_BYTES = 10 * 1024 * 1024
export const MAP_MODEL_BUDGET_BYTES = 4 * 1024 * 1024
export const MAP_MODEL_ACCEPT = '.glb,model/gltf-binary'

const GLB_MAGIC = 0x46546c67 // "glTF", little-endian
const JSON_CHUNK = 0x4e4f534a // "JSON"

export class MapModelFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MapModelFileError'
  }
}

/** Why `bytes` (the file `name`) is not a model the twin can draw, or null when it is. */
export function glbProblem(name: string, bytes: ArrayBuffer): string | null {
  if (bytes.byteLength > MAP_MODEL_MAX_BYTES) return `${name}: file nặng ${megabytes(bytes.byteLength)} MB, vượt giới hạn 10 MB.`
  if (bytes.byteLength < 20) return `${name}: không phải file .glb (glTF nhị phân).`
  const view = new DataView(bytes)
  if (view.getUint32(0, true) !== GLB_MAGIC) return `${name}: không phải file .glb (glTF nhị phân).`
  if (view.getUint32(4, true) !== 2) return `${name}: chỉ nhận glTF phiên bản 2.`
  if (view.getUint32(8, true) !== bytes.byteLength) return `${name}: file bị cắt ngắn hoặc hỏng (độ dài trong phần đầu không khớp).`
  const jsonLength = view.getUint32(12, true)
  if (view.getUint32(16, true) !== JSON_CHUNK || 20 + jsonLength > bytes.byteLength) return `${name}: thiếu phần mô tả JSON của glTF.`
  let json: { buffers?: { uri?: unknown }[]; images?: { uri?: unknown }[] }
  try {
    json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)))
  } catch {
    return `${name}: phần mô tả JSON của glTF bị hỏng.`
  }
  // A .glb that names other files (textures, .bin) loads nothing from Cloudinary but itself.
  const external = [...(json.buffers ?? []), ...(json.images ?? [])].some(part => typeof part.uri === 'string' && !part.uri.startsWith('data:'))
  if (external) return `${name}: mô hình tham chiếu file ngoài (texture hoặc .bin). Xuất lại thành một file .glb tự chứa.`
  return null
}

/** Lowercase hex SHA-256 of `bytes`. */
export async function sha256Hex(bytes: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, value => value.toString(16).padStart(2, '0')).join('')
}

export type UploadedMapModel = { url: string; sha256: string; sizeBytes: number; overBudget: boolean }

/** Checks, hashes, signs and uploads `file` for `mapVersionId`; returns what the save sends. */
export async function uploadMapModel(mapVersionId: string, file: File, onProgress: (percent: number) => void, signal?: AbortSignal): Promise<UploadedMapModel> {
  const bytes = await file.arrayBuffer()
  const problem = glbProblem(file.name, bytes)
  if (problem) throw new MapModelFileError(problem)
  const sha256 = await sha256Hex(bytes)
  const ticket = await technicalApi.getMapModelUpload(mapVersionId, signal)
  if (!ticket) throw new MapModelFileError('Máy chủ không trả về thông tin tải mô hình lên.')
  if (file.size > ticket.maxBytes) throw new MapModelFileError(`${file.name}: file vượt giới hạn dung lượng của máy chủ.`)
  await uploadToCloudinary(ticket.uploadUrl, ticket.fields, file, 'mô hình 3D', onProgress, signal)
  return { url: ticket.storedUrl, sha256, sizeBytes: file.size, overBudget: file.size > ticket.budgetBytes }
}

/** What to tell Technical when the model did not upload or save. */
export function mapModelErrorText(error: unknown) {
  if (error instanceof MapModelFileError || error instanceof CloudinaryUploadError) return error.message
  if (error instanceof ApiError && error.status === 503) return 'Máy chủ chưa cấu hình Cloudinary nên chưa tải được mô hình 3D.'
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return 'Phiên đăng nhập không còn quyền này. Đăng nhập lại rồi thử lại.'
  if (error instanceof ApiError) return errorText(error)
  return error instanceof Error && error.message ? error.message : 'Không lưu được mô hình 3D. Vui lòng thử lại.'
}

export const MIN_LANDMARKS = 3
export const MAX_LANDMARKS = 12
const MIN_SPREAD = 0.1
const MIN_SCALE = 0.5
const MAX_SCALE = 2

export type MapModelFit = { theta: number; scale: number; x0: number; y0: number; medianResidualMeters: number | null; maxResidualMeters: number | null }

export const IDENTITY_FIT: MapModelFit = { theta: 0, scale: 1, x0: 0, y0: 0, medianResidualMeters: null, maxResidualMeters: null }

/**
 * The same least-squares similarity the server computes (`MapModelFit.Solve`), so the page can show the fit and its
 * residuals before saving: `plan = s·R(θ)·(mapX, mapY) + (x0, y0)`, where the model point (x, z) is plan (x, −z).
 */
export function solveMapModelFit(landmarks: MapModelLandmark[]): { fit: MapModelFit } | { problem: string } {
  if (landmarks.length < MIN_LANDMARKS || landmarks.length > MAX_LANDMARKS) return { problem: `Cần từ ${MIN_LANDMARKS} đến ${MAX_LANDMARKS} cặp điểm mốc.` }
  if (landmarks.some(l => ![l.mapX, l.mapY, l.modelX, l.modelZ].every(v => Number.isFinite(v) && Math.abs(v) <= 10_000)))
    return { problem: 'Tọa độ điểm mốc phải là số trong khoảng ±10000 m.' }
  const p = landmarks.map(l => [l.mapX, l.mapY] as const)
  const q = landmarks.map(l => [l.modelX, -l.modelZ] as const)
  if (spread(p) < MIN_SPREAD || spread(q) < MIN_SPREAD) return { problem: 'Các điểm mốc gần như thẳng hàng. Chọn ít nhất ba điểm không cùng một đường, cách xa nhau.' }
  const mean = (points: (readonly [number, number])[]) => [points.reduce((sum, v) => sum + v[0], 0) / points.length, points.reduce((sum, v) => sum + v[1], 0) / points.length] as const
  const [pxm, pym] = mean(p)
  const [qxm, qym] = mean(q)
  let a = 0, b = 0, norm = 0
  p.forEach(([x, y], i) => {
    const [px, py, qx, qy] = [x - pxm, y - pym, q[i][0] - qxm, q[i][1] - qym]
    a += px * qx + py * qy
    b += px * qy - py * qx
    norm += px * px + py * py
  })
  const theta = Math.atan2(b, a)
  const scale = Math.hypot(a, b) / norm
  if (!(scale >= MIN_SCALE && scale <= MAX_SCALE))
    return { problem: `Tỉ lệ khớp ${scale.toFixed(3)} không nằm trong khoảng ${MIN_SCALE} đến ${MAX_SCALE}. Kiểm tra lại các cặp điểm, mô hình phải dùng đơn vị mét.` }
  const [c, s] = [scale * Math.cos(theta), scale * Math.sin(theta)]
  const x0 = qxm - (c * pxm - s * pym)
  const y0 = qym - (s * pxm + c * pym)
  const residuals = p.map(([x, y], i) => Math.hypot(c * x - s * y + x0 - q[i][0], s * x + c * y + y0 - q[i][1])).sort((l, r) => l - r)
  const middle = residuals.length >> 1
  const median = residuals.length % 2 ? residuals[middle] : (residuals[middle - 1] + residuals[middle]) / 2
  return { fit: { theta, scale, x0, y0, medianResidualMeters: median, maxResidualMeters: residuals[residuals.length - 1] } }
}

function spread(points: (readonly [number, number])[]) {
  const n = points.length
  const mx = points.reduce((sum, v) => sum + v[0], 0) / n
  const my = points.reduce((sum, v) => sum + v[1], 0) / n
  let sxx = 0, syy = 0, sxy = 0
  for (const [x, y] of points) {
    sxx += (x - mx) ** 2
    syy += (y - my) ** 2
    sxy += (x - mx) * (y - my)
  }
  ;[sxx, syy, sxy] = [sxx / n, syy / n, sxy / n]
  const min = (sxx + syy) / 2 - Math.sqrt(((sxx - syy) / 2) ** 2 + sxy ** 2)
  return Math.sqrt(Math.max(0, min))
}
