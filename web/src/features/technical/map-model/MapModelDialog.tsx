import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Box, Download, Plus, Trash2, Upload, WandSparkles } from 'lucide-react'
import { Modal } from '../../../components/ui/Drawer'
import { buttonClass, inputClass, labelClass } from '../../../components/ui/ui-classes'
import { formatDateTime } from '../../../components/ui/date-time'
import { useMapRaster } from '../../administration/pois/map/use-map-raster'
import type { MapModelFitMethod, MapModelLandmark, MapVersionItem, MapVersionModel } from '../api/technical'
import { useRemoveMapVersionModel, useSaveMapVersionModel } from '../technical-hooks'
import { Note } from '../TechnicalUi'
import {
  IDENTITY_FIT, MAP_MODEL_ACCEPT, MAP_MODEL_BUDGET_BYTES, MAX_LANDMARKS, MIN_LANDMARKS, glbProblem, mapModelErrorText, solveMapModelFit,
  uploadMapModel, type MapModelFit, type UploadedMapModel,
} from './map-model-file'
import type { PreviewSource } from './MapModelPreview'
import type { ScanModelStats } from './scan-model'

const MapModelPreview = lazy(() => import('./MapModelPreview'))

/** Where the model to save comes from: this version's own, another version's, or a file just picked. */
type Source =
  | { kind: 'model'; model: MapVersionModel; versionNumber: number | null }
  | { kind: 'file'; file: File; bytes: ArrayBuffer; problem: string | null; generated?: ScanModelStats }

type LandmarkRow = { id: number; mapX: string; mapY: string; modelX: string; modelZ: string }
const LANDMARK_FIELDS = [
  { key: 'mapX', label: 'Bản đồ x' },
  { key: 'mapY', label: 'Bản đồ y' },
  { key: 'modelX', label: 'Mô hình x' },
  { key: 'modelZ', label: 'Mô hình z' },
] as const

let nextRowId = 1
const emptyRow = (): LandmarkRow => ({ id: nextRowId++, mapX: '', mapY: '', modelX: '', modelZ: '' })
const rowsOf = (landmarks: MapModelLandmark[] | null | undefined) => landmarks?.length
  ? landmarks.map(l => ({ id: nextRowId++, mapX: String(l.mapX), mapY: String(l.mapY), modelX: String(l.modelX), modelZ: String(l.modelZ) }))
  : Array.from({ length: MIN_LANDMARKS }, emptyRow)

const countText = (value: number) => value.toLocaleString('vi-VN')
const sizeText = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`
const metres = (value: number | null) => value === null ? 'không có' : `${value.toFixed(2)} m`
const degrees = (radians: number) => `${(radians * 180 / Math.PI).toFixed(1)}°`

/** The fit the page would save: none while a landmark row is incomplete, or the reason it cannot be solved. */
function landmarkFit(method: MapModelFitMethod, rows: LandmarkRow[]): { landmarks: MapModelLandmark[]; fit: MapModelFit } | { problem: string } {
  if (method === 'IDENTITY') return { landmarks: [], fit: IDENTITY_FIT }
  const parsed = rows.map(row => LANDMARK_FIELDS.map(({ key }) => row[key].trim() === '' ? Number.NaN : Number(row[key].replace(',', '.'))))
  if (parsed.some(values => values.some(value => !Number.isFinite(value)))) return { problem: 'Điền đủ bốn tọa độ (mét) cho mỗi cặp điểm mốc.' }
  const landmarks = parsed.map(([mapX, mapY, modelX, modelZ]) => ({ mapX, mapY, modelX, modelZ }))
  const solved = solveMapModelFit(landmarks)
  return 'problem' in solved ? solved : { landmarks, fit: solved.fit }
}

/**
 * ADR-0100: "Mô hình 3D" of one map version. Technical picks a .glb (checked here before anything is sent), or reuses
 * the model of another version of the same area, says how the scan sits on it (built 1:1 on the scan, or three to
 * twelve landmark pairs), checks it in the preview with the scan on and off, then saves. The file goes straight to
 * Cloudinary; only its address, checksum and fit reach the server, which solves the fit again and keeps its own.
 */
export function MapModelDialog({ item, versions, onClose }: { item: MapVersionItem; versions: MapVersionItem[]; onClose: () => void }) {
  const { map, model: current } = item
  const save = useSaveMapVersionModel()
  const remove = useRemoveMapVersionModel()
  // Another version of the area with a model: the newest one, offered after a rescan or an edited package.
  const reusable = versions
    .filter(version => version.map.id !== map.id && version.model && version.model.url !== current?.url)
    .sort((a, b) => b.map.versionNumber - a.map.versionNumber)[0]
  const [source, setSource] = useState<Source | null>(current ? { kind: 'model', model: current, versionNumber: null } : null)
  const [method, setMethod] = useState<MapModelFitMethod>(current?.fitMethod ?? 'IDENTITY')
  const [rows, setRows] = useState<LandmarkRow[]>(() => rowsOf(current?.landmarks))
  const [preview, setPreview] = useState(false)
  const [showScan, setShowScan] = useState(true)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  // ADR-0103: "Tạo từ bản quét" waits for this version's scan, then builds the model from it.
  const [generating, setGenerating] = useState(false)
  // The file is uploaded once; a save refused after it does not upload it again.
  const uploaded = useRef<{ file: File; result: UploadedMapModel } | null>(null)
  const requestIds = useRef(new Map<string, string>())
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const scan = useMapRaster(preview || generating ? map.id : null)
  const scanMap = scan.map
  const scanError = scan.error
  // A scan that did not load ends the build; its message shows until the next try.
  const scanFailed = generating && !!scanError
  const building = generating && !scanFailed

  useEffect(() => {
    if (!generating || scanError) return
    const pixels = scanMap?.pixels
    if (!scanMap || !pixels) return
    let live = true
    import('./scan-model').then(async ({ DEFAULT_SCAN_MODEL_OPTIONS, buildScanModel, exportScanModelGlb }) => {
      const { scene, stats } = buildScanModel({ ...scanMap, pixels }, DEFAULT_SCAN_MODEL_OPTIONS)
      const bytes = await exportScanModelGlb(scene)
      if (!live) return
      const file = new File([bytes], `${map.mapKey}-tu-ban-quet.glb`, { type: 'model/gltf-binary' })
      setSource({ kind: 'file', file, bytes, problem: glbProblem(file.name, bytes), generated: stats })
      // Built on the scan's own frame: IDENTITY, no landmarks (ADR-0100 decision 4).
      setMethod('IDENTITY')
      setPreview(true)
    }).catch(cause => { if (live) setError(cause instanceof Error && cause.message ? cause.message : 'Không dựng được mô hình 3D từ bản quét.') })
      .finally(() => { if (live) setGenerating(false) })
    return () => { live = false }
  }, [generating, scanMap, scanError, map.mapKey])

  const result = landmarkFit(method, rows)
  const fit = 'fit' in result ? result.fit : null
  const busy = progress !== null || save.isPending || building
  const fileProblem = source?.kind === 'file' ? source.problem : null
  const shownError = error ?? (scanFailed ? scanError : null)
  const previewSource = useMemo<PreviewSource | null>(() => !source ? null
    : source.kind === 'file' ? (source.problem ? null : { bytes: source.bytes })
      : { url: source.model.url }, [source])

  const pickFile = async (file: File | null | undefined) => {
    if (!file) return
    setError(null)
    setGenerating(false)
    save.reset()
    const bytes = await file.arrayBuffer()
    setSource({ kind: 'file', file, bytes, problem: glbProblem(file.name, bytes) })
  }
  const generate = () => {
    setError(null)
    save.reset()
    if (scanError) scan.retry()
    setGenerating(true)
  }
  const download = (file: File) => {
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
  const reuse = (version: MapVersionItem) => {
    const model = version.model!
    setError(null)
    setGenerating(false)
    save.reset()
    setSource({ kind: 'model', model, versionNumber: version.map.versionNumber })
    setMethod(model.fitMethod)
    setRows(rowsOf(model.landmarks))
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!source || !('fit' in result) || fileProblem || busy) return
    setError(null)
    try {
      let stored: Pick<UploadedMapModel, 'url' | 'sha256' | 'sizeBytes'>
      if (source.kind === 'file') {
        if (uploaded.current?.file !== source.file) {
          abort.current = new AbortController()
          setProgress(0)
          uploaded.current = { file: source.file, result: await uploadMapModel(map.id, source.file, setProgress, abort.current.signal) }
        }
        stored = uploaded.current.result
      } else stored = source.model
      setProgress(null)
      const payload = { modelUrl: stored.url, sha256: stored.sha256, sizeBytes: stored.sizeBytes, fitMethod: method, landmarks: method === 'LANDMARKS' ? result.landmarks : null }
      const key = JSON.stringify(payload)
      const requestId = requestIds.current.get(key) ?? crypto.randomUUID()
      requestIds.current.set(key, requestId)
      await save.mutateAsync({ mapVersionId: map.id, requestId, ...payload })
      onClose()
    } catch (cause) {
      setProgress(null)
      if (!abort.current?.signal.aborted) setError(mapModelErrorText(cause))
    }
  }
  const removeModel = () => remove.mutate(map.id, { onSuccess: () => onClose(), onError: cause => setError(mapModelErrorText(cause)) })

  const setRow = (id: number, key: (typeof LANDMARK_FIELDS)[number]['key'], value: string) =>
    setRows(all => all.map(row => row.id === id ? { ...row, [key]: value } : row))

  return (
    <Modal open size="lg" title="Mô hình 3D" description={`${map.areaName} · phiên bản ${map.versionNumber}`} onClose={onClose}>
      <form className="grid gap-4 pt-1" onSubmit={submit}>
        <p className="text-[13px] text-[#475569]">
          Tạo mô hình từ bản quét của phiên bản này, hoặc chọn một tệp .glb (glTF 2.0), đơn vị mét, trục Y hướng lên, sàn ở điểm thấp nhất, không trỏ ra tệp ngoài. Tối đa 10 MB; trên 4 MB bản đồ 3D sẽ chậm trên điện thoại.
        </p>

        <section aria-label="Tệp mô hình" className="grid gap-2">
          {source?.kind === 'model' && <div className="rounded-xl border border-[#e2e8f0] px-3.5 py-2.5 text-[13px]">
            <p className="font-semibold text-[#0f172a]">{source.versionNumber === null ? 'Mô hình đang dùng' : `Mô hình của phiên bản ${source.versionNumber}`}</p>
            <p className="text-xs text-[#5b6b7f]">{sizeText(source.model.sizeBytes)} · tải lên {formatDateTime(source.model.uploadedAt)}</p>
          </div>}
          {source?.kind === 'file' && <div className="rounded-xl border border-[#e2e8f0] px-3.5 py-2.5 text-[13px]">
            <p className="break-all font-semibold text-[#0f172a]">{source.generated ? 'Mô hình tạo từ bản quét' : source.file.name}</p>
            <p className="text-xs text-[#5b6b7f]">
              {sizeText(source.file.size)}
              {source.generated && ` · tường cao 1,2 m · ${countText(source.generated.straightWalls)} đoạn tường thẳng · ${countText(source.generated.boxes)} khối tường · bỏ ${countText(source.generated.droppedCells)} ô nhiễu`}
            </p>
            {source.generated && <p className="mt-1 text-xs text-[#5b6b7f]">Chỉ có tường và sàn theo bản quét, không có cửa kính hay đồ đạc. Tải về để dựng tiếp trong công cụ 3D nếu cần.</p>}
            {source.problem && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{source.problem}</p>}
            {!source.problem && source.file.size > MAP_MODEL_BUDGET_BYTES && <p className="mt-1 text-xs text-amber-800">Tệp lớn hơn 4 MB: vẫn lưu được nhưng bản đồ 3D sẽ tải chậm trên điện thoại.</p>}
          </div>}
          <div className="flex flex-wrap gap-2">
            <label className={`${buttonClass('secondary', 'sm')} cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#5b9dc9]`}>
              <Upload size={14} aria-hidden="true" />{source ? 'Chọn tệp .glb khác' : 'Chọn tệp .glb'}
              <input type="file" className="sr-only" accept={MAP_MODEL_ACCEPT} disabled={busy} aria-label="Tệp mô hình .glb"
                onChange={event => { void pickFile(event.target.files?.[0]); event.target.value = '' }} />
            </label>
            <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={generate}>
              <WandSparkles size={14} aria-hidden="true" />{building ? 'Đang tạo từ bản quét…' : 'Tạo từ bản quét'}
            </button>
            {source?.kind === 'file' && source.generated && <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => download(source.file)}>
              <Download size={14} aria-hidden="true" />Tải về .glb
            </button>}
            {reusable && <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={() => reuse(reusable)}>
              Dùng lại mô hình của phiên bản {reusable.map.versionNumber}
            </button>}
          </div>
          {source?.kind === 'model' && source.versionNumber !== null && <Note tone="warn">Phiên bản mới có thể đã quét lại với gốc tọa độ khác. Mở xem trước và kiểm lại bản quét trên mô hình trước khi lưu.</Note>}
        </section>

        <fieldset className="grid gap-2">
          <legend className={labelClass}>Cách đặt bản quét lên mô hình</legend>
          <label className="flex items-start gap-2 text-[13px] text-[#334155]">
            <input type="radio" name="fit-method" className="mt-0.5" checked={method === 'IDENTITY'} onChange={() => setMethod('IDENTITY')} />
            <span>Mô hình dựng trùng bản quét (cùng gốc tọa độ, cùng hướng, đúng mét)</span>
          </label>
          <label className="flex items-start gap-2 text-[13px] text-[#334155]">
            <input type="radio" name="fit-method" className="mt-0.5" checked={method === 'LANDMARKS'} onChange={() => setMethod('LANDMARKS')} />
            <span>Khớp bằng điểm mốc: cùng một điểm đo trên bản đồ (RViz, Publish Point) và trong công cụ 3D</span>
          </label>
          {method === 'LANDMARKS' && <div className="grid gap-2">
            <table className="w-full text-[13px]">
              <thead><tr>
                <th scope="col" className="w-8 text-left text-xs font-medium text-[#5b6b7f]">#</th>
                {LANDMARK_FIELDS.map(field => <th key={field.key} scope="col" className="px-1 text-left text-xs font-medium text-[#5b6b7f]">{field.label} (m)</th>)}
                <th scope="col"><span className="sr-only">Xóa</span></th>
              </tr></thead>
              <tbody>
                {rows.map((row, index) => <tr key={row.id}>
                  <td className="text-[#5b6b7f]">{index + 1}</td>
                  {LANDMARK_FIELDS.map(field => <td key={field.key} className="px-1 py-0.5">
                    <input className={`${inputClass} min-h-8 px-2 py-1 tabular-nums`} inputMode="decimal" value={row[field.key]}
                      aria-label={`${field.label} của điểm mốc ${index + 1}`} onChange={event => setRow(row.id, field.key, event.target.value)} />
                  </td>)}
                  <td><button type="button" className="grid size-8 place-items-center rounded-lg text-[#64748b] hover:bg-[#f1f5f9] disabled:opacity-40"
                    aria-label={`Xóa điểm mốc ${index + 1}`} disabled={rows.length <= MIN_LANDMARKS}
                    onClick={() => setRows(all => all.filter(other => other.id !== row.id))}><Trash2 size={14} aria-hidden="true" /></button></td>
                </tr>)}
              </tbody>
            </table>
            <button type="button" className={`${buttonClass('secondary', 'sm')} justify-self-start`} disabled={rows.length >= MAX_LANDMARKS}
              onClick={() => setRows(all => [...all, emptyRow()])}><Plus size={14} aria-hidden="true" />Thêm điểm mốc</button>
          </div>}
          {'problem' in result
            ? <p className="text-xs text-[#b23e31]" role="status">{result.problem}</p>
            : method === 'LANDMARKS' && <p className="text-xs text-[#334155]" role="status">
              Góc xoay {degrees(result.fit.theta)} · tỉ lệ {result.fit.scale.toFixed(3)} · dời ({result.fit.x0.toFixed(2)}; {result.fit.y0.toFixed(2)}) m ·
              sai lệch trung vị {metres(result.fit.medianResidualMeters)}, lớn nhất {metres(result.fit.maxResidualMeters)}
            </p>}
        </fieldset>

        <section aria-label="Xem trước" className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={buttonClass('secondary', 'sm')} aria-pressed={preview} disabled={!previewSource || !fit}
              onClick={() => setPreview(value => !value)}><Box size={14} aria-hidden="true" />{preview ? 'Ẩn xem trước' : 'Xem trước trên bản quét'}</button>
            {preview && <label className="flex items-center gap-2 text-[13px] text-[#334155]">
              <input type="checkbox" checked={showScan} onChange={event => setShowScan(event.target.checked)} />Hiện bản quét 2D
            </label>}
            {preview && scan.error && <span className="text-xs text-[#b23e31]">{scan.error}</span>}
          </div>
          {preview && previewSource && fit && <div className="h-[340px] overflow-hidden rounded-xl border border-[#e2e8f0] bg-[#f8fafc]">
            <Suspense fallback={<p role="status" className="grid h-full place-items-center text-[13px] text-[#5b6b7f]">Đang mở xem trước…</p>}>
              <MapModelPreview source={previewSource} fit={fit} scan={scan.map} showScan={showScan} />
            </Suspense>
          </div>}
        </section>

        {progress !== null && <p role="status" className="text-[13px] text-[#334155]">Đang tải mô hình lên: {progress}%</p>}
        {shownError && <p role="alert" className="rounded-lg bg-[#fff4f2] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{shownError}</p>}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#f1f5f9] pt-3.5">
          {current && !confirmRemove && <button type="button" className={`${buttonClass('danger')} sm:mr-auto`} disabled={busy || remove.isPending}
            onClick={() => setConfirmRemove(true)}>Gỡ mô hình 3D</button>}
          {current && confirmRemove && <span className="flex flex-wrap items-center gap-2 sm:mr-auto" role="group" aria-label="Xác nhận gỡ mô hình">
            <span className="text-[13px] text-[#334155]">Gỡ mô hình khỏi phiên bản này?</span>
            <button type="button" className={buttonClass('danger', 'sm')} disabled={remove.isPending} onClick={removeModel}>{remove.isPending ? 'Đang gỡ…' : 'Gỡ'}</button>
            <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setConfirmRemove(false)}>Không</button>
          </span>}
          <button type="button" className={buttonClass('secondary')} onClick={onClose}>Đóng</button>
          <button type="submit" className={buttonClass('primary')} disabled={!source || !fit || Boolean(fileProblem) || busy}>
            {progress !== null ? 'Đang tải lên…' : save.isPending ? 'Đang lưu…' : 'Lưu mô hình 3D'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
