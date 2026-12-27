import { ApiError } from '../../../api/client'
import { CloudinaryUploadError, megabytes, uploadToCloudinary } from '../../../api/cloudinary-upload'
import { technicalApi } from '../api/technical'
import { errorText } from '../../../api/error-text'
import type { MapModelLandmark } from '../../maps/api/maps'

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

export type MapModelFit = { theta: number; scale: number; x0: number; y0: number; z0: number; medianResidualMeters: number | null; maxResidualMeters: number | null }

export const IDENTITY_FIT: MapModelFit = { theta: 0, scale: 1, x0: 0, y0: 0, z0: 0, medianResidualMeters: null, maxResidualMeters: null }

/** How far the scan may be lifted or lowered on the model, metres (the server's `MaxZ0Meters`). */
export const MANUAL_Z_MAX = 50

/**
 * A hand alignment is saved as `LANDMARKS` (ADR-0100, update 18/12/2026): four corners of a 10 m square of the ROS map
 * frame and where the adjusted fit puts them on the model. The server solves the same fit back from them, so no new fit
 * method or schema is needed, and these exact map points mark the record as aligned by hand.
 */
export const MANUAL_REFERENCE_POINTS: ReadonlyArray<readonly [number, number]> = [[0, 0], [10, 0], [10, 10], [0, 10]]

/** Where a map point (metres) lands on the model plan: `plan = s·R(θ)·(x, y) + (x0, y0)`. */
export function planPoint(fit: Pick<MapModelFit, 'theta' | 'scale' | 'x0' | 'y0'>, x: number, y: number) {
  const cos = Math.cos(fit.theta), sin = Math.sin(fit.theta)
  return { x: fit.scale * (cos * x - sin * y) + fit.x0, y: fit.scale * (sin * x + cos * y) + fit.y0 }
}

const round4 = (value: number) => Math.round(value * 10000) / 10000

/** The landmark pairs that record a hand alignment; a model point (x, z) is plan (x, −y). */
export function manualLandmarks(fit: MapModelFit): MapModelLandmark[] {
  return MANUAL_REFERENCE_POINTS.map(([mapX, mapY]) => {
    const plan = planPoint(fit, mapX, mapY)
    return { mapX, mapY, modelX: round4(plan.x), modelZ: round4(-plan.y) || 0 }
  })
}

/** Whether saved landmarks are the reference square of a hand alignment rather than points picked on both sides. */
export function isManualLandmarks(landmarks: MapModelLandmark[] | null | undefined) {
  return !!landmarks && landmarks.length === MANUAL_REFERENCE_POINTS.length
    && landmarks.every((pair, index) => pair.mapX === MANUAL_REFERENCE_POINTS[index][0] && pair.mapY === MANUAL_REFERENCE_POINTS[index][1])
}

/** The server accepts a solved scale from 0.5 to 2; the hand controls stay inside it. */
export const MANUAL_SCALE_MIN = 0.5
export const MANUAL_SCALE_MAX = 2

/** Angle in radians folded into (−π, π]. */
export function foldAngle(theta: number) {
  const folded = theta - 2 * Math.PI * Math.floor((theta + Math.PI) / (2 * Math.PI))
  return folded === -Math.PI ? Math.PI : folded
}

/**
 * The fit turned to `theta` and scaled to `scale` about `pivot` (a map point, the scan centre): the pivot stays where it
 * was on the model, so turning does not swing the scan away around a far map origin.
 */
export function turnFitAbout(fit: MapModelFit, pivot: { x: number; y: number }, theta: number, scale: number): MapModelFit {
  const anchor = planPoint(fit, pivot.x, pivot.y)
  const next = { theta: foldAngle(theta), scale: Math.min(MANUAL_SCALE_MAX, Math.max(MANUAL_SCALE_MIN, scale)), x0: 0, y0: 0 }
  const moved = planPoint(next, pivot.x, pivot.y)
  return { ...next, x0: anchor.x - moved.x, y0: anchor.y - moved.y, z0: fit.z0, medianResidualMeters: null, maxResidualMeters: null }
}

/** Whether two fits place the scan the same on the model floor (to 0.1 mm and 0.0001 rad); the height `z0` is not compared. */
export function sameFit(a: MapModelFit, b: MapModelFit) {
  return Math.abs(foldAngle(a.theta - b.theta)) < 1e-4 && Math.abs(a.scale - b.scale) < 1e-4
    && Math.abs(a.x0 - b.x0) < 1e-4 && Math.abs(a.y0 - b.y0) < 1e-4
}
