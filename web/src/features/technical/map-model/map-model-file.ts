import { ApiError } from '../../../api/client'
import { CloudinaryUploadError, megabytes, uploadToCloudinary } from '../../../api/cloudinary-upload'
import { technicalApi } from '../api/technical'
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

export type MapModelFit = { theta: number; scale: number; x0: number; y0: number; medianResidualMeters: number | null; maxResidualMeters: number | null }

export const IDENTITY_FIT: MapModelFit = { theta: 0, scale: 1, x0: 0, y0: 0, medianResidualMeters: null, maxResidualMeters: null }
