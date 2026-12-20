import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Box, Download, Move, RotateCcw, RotateCw, Upload, WandSparkles } from 'lucide-react'
import { Modal } from '../../../components/ui/Drawer'
import { buttonClass, inputClass } from '../../../components/ui/ui-classes'
import { formatDateTime } from '../../../components/ui/date-time'
import { useMapRaster } from '../../administration/pois/map/use-map-raster'
import type { MapVersionItem, MapVersionModel } from '../api/technical'
import { useRemoveMapVersionModel, useSaveMapVersionModel } from '../technical-hooks'
import { Note } from '../TechnicalUi'
import {
  IDENTITY_FIT, MANUAL_SCALE_MAX, MANUAL_SCALE_MIN, MANUAL_Z_MAX, MAP_MODEL_ACCEPT, MAP_MODEL_BUDGET_BYTES, glbProblem, isManualLandmarks,
  manualLandmarks, mapModelErrorText, sameFit, turnFitAbout, uploadMapModel, type MapModelFit, type UploadedMapModel,
} from './map-model-file'
import type { PreviewSource } from './MapModelPreview'
import type { ScanModelStats } from './scan-model'
import { Notice } from '../../../components/ui/Notice'

const MapModelPreview = lazy(() => import('./MapModelPreview'))

/** Where the model to save comes from: this version's own, another version's, or a file just picked. */
type Source =
  | { kind: 'model'; model: MapVersionModel; versionNumber: number | null }
  | { kind: 'file'; file: File; bytes: ArrayBuffer; problem: string | null; generated?: ScanModelStats }

const countText = (value: number) => value.toLocaleString('vi-VN')
const DEGREE = Math.PI / 180
const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits
const sizeText = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`
/**
 * ADR-0100: "Mô hình 3D" of one map version. Technical picks a .glb (checked here before anything is sent), or reuses
 * the model of another version of the same area, checks it in the preview with the scan on and off, then saves. A new
 * model starts 1:1 on the scan (IDENTITY); if it sits off, "Căn chỉnh" turns, moves and scales the scan on it by hand and
 * the result is saved as four generated landmark pairs (ADR-0100, update 18/12/2026). A model saved with landmarks keeps
 * its fit. The file goes straight to Cloudinary; only its address, checksum and fit reach the server.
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
  const [preview, setPreview] = useState(false)
  const [showScan, setShowScan] = useState(true)
  // "Kéo bản quét": the left button drags the scan on the preview instead of turning the view.
  const [dragScan, setDragScan] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  // A hand alignment belongs to the model it was made on; picking another model drops it.
  const [manual, setManual] = useState<{ source: Source; fit: MapModelFit } | null>(null)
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
      setPreview(true)
    }).catch(cause => { if (live) setError(cause instanceof Error && cause.message ? cause.message : 'Không dựng được mô hình 3D từ bản quét.') })
      .finally(() => { if (live) setGenerating(false) })
    return () => { live = false }
  }, [generating, scanMap, scanError, map.mapKey])

  // A model saved earlier with landmark pairs keeps its own fit, so reopening or reusing it does not move it.
  const kept = source?.kind === 'model' && source.model.fitMethod === 'LANDMARKS' ? source.model : null
  // The saved height of the scan on the model is kept with either fit.
  const keptZ = source?.kind === 'model' ? source.model.z0 ?? 0 : 0
  const baseFit: MapModelFit = kept
    ? { theta: kept.theta, scale: kept.scale, x0: kept.x0, y0: kept.y0, z0: keptZ, medianResidualMeters: kept.medianResidualMeters, maxResidualMeters: kept.maxResidualMeters }
    : { ...IDENTITY_FIT, z0: keptZ }
  const adjusted = manual && manual.source === source ? manual.fit : null
  const fit = adjusted ?? baseFit
  // Turning and scaling keep the middle of the scan where it is on the model; without the scan, the map origin.
  const pivot = scanMap
    ? { x: scanMap.origin[0] + scanMap.width * scanMap.resolution / 2, y: scanMap.origin[1] + scanMap.height * scanMap.resolution / 2 }
    : { x: 0, y: 0 }
  const adjust = (next: MapModelFit) => { if (source) setManual({ source, fit: next }) }
  const turnTo = (degrees: number) => adjust(turnFitAbout(fit, pivot, degrees * DEGREE, fit.scale))
  const scaleTo = (scale: number) => adjust(turnFitAbout(fit, pivot, fit.theta, scale))
  const moveTo = (x0: number, y0: number) => adjust({ ...fit, x0, y0, medianResidualMeters: null, maxResidualMeters: null })
  // Lifting the scan does not move it on the floor, so the fit and its residuals stay as they are.
  const liftTo = (z0: number) => adjust({ ...fit, z0: Math.min(MANUAL_Z_MAX, Math.max(-MANUAL_Z_MAX, z0)) })
  const degrees = round(fit.theta / DEGREE, 2)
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
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!source || fileProblem || busy) return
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
      // A hand alignment back on the scan 1:1 is IDENTITY; any other is saved as its generated landmark pairs. Only the
      // height changed keeps the placement it had, so measured landmark pairs are not replaced by generated ones.
      const placement = adjusted && !sameFit(adjusted, baseFit)
        ? sameFit(adjusted, IDENTITY_FIT) ? { fitMethod: 'IDENTITY' as const, landmarks: null } : { fitMethod: 'LANDMARKS' as const, landmarks: manualLandmarks(adjusted) }
        : { fitMethod: kept ? kept.fitMethod : 'IDENTITY' as const, landmarks: kept ? kept.landmarks : null }
      const payload = { modelUrl: stored.url, sha256: stored.sha256, sizeBytes: stored.sizeBytes, ...placement, z0: round(fit.z0, 4) }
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

  return (
    <Modal open size="lg" title="Mô hình 3D" description={`${map.areaName} · phiên bản ${map.versionNumber}`} onClose={onClose}>
      <form className="grid gap-4 pt-1" onSubmit={submit}>
        <p className="text-[13px] text-[#475569]">
          Tạo mô hình từ bản quét của phiên bản này, hoặc chọn một tệp .glb (glTF 2.0) dựng trùng bản quét (cùng gốc tọa độ, cùng hướng), đơn vị mét, trục Y hướng lên, sàn ở điểm thấp nhất, không trỏ ra tệp ngoài. Tối đa 10 MB; trên 4 MB bản đồ 3D sẽ chậm trên điện thoại.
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
              {source.generated && ` · tường cao 1,2 m · ${countText(source.generated.straightWalls)} đoạn tường thẳng · ${countText(source.generated.boxes)} khối tường · ${countText(source.generated.furniture)} khối bàn ghế · bỏ ${countText(source.generated.droppedCells)} ô nhiễu`}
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
          {kept && <Note tone="info">{isManualLandmarks(kept.landmarks)
            ? 'Mô hình này được căn chỉnh tay trên bản quét khi lưu trước đây và giữ nguyên cách đặt đó.'
            : 'Mô hình này được đặt lên bản quét bằng điểm mốc khi lưu trước đây và giữ nguyên cách đặt đó.'}</Note>}
          {source?.kind === 'model' && source.versionNumber !== null && <Note tone="warn">Phiên bản mới có thể đã quét lại với gốc tọa độ khác. Mở xem trước và kiểm lại bản quét trên mô hình trước khi lưu.</Note>}
        </section>


        <section aria-label="Xem trước" className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={buttonClass('secondary', 'sm')} aria-pressed={preview} disabled={!previewSource}
              onClick={() => setPreview(value => !value)}><Box size={14} aria-hidden="true" />{preview ? 'Ẩn xem trước' : 'Xem trước trên bản quét'}</button>
            {preview && <label className="flex items-center gap-2 text-[13px] text-[#334155]">
              <input type="checkbox" checked={showScan} onChange={event => setShowScan(event.target.checked)} />Hiện bản quét 2D
            </label>}
            {preview && showScan && <button type="button" className={buttonClass('secondary', 'sm')} aria-pressed={dragScan} disabled={busy || !scanMap}
              onClick={() => setDragScan(value => !value)}><Move size={14} aria-hidden="true" />{dragScan ? 'Xong kéo bản quét' : 'Kéo bản quét'}</button>}
            {preview && scan.error && <span className="text-xs text-[#b23e31]">{scan.error}</span>}
          </div>
          {preview && showScan && dragScan && <p className="text-xs text-[#5b6b7f]">Kéo trên khung xem trước để dời bản quét, giữ Shift khi kéo để xoay quanh tâm bản quét. Cuộn chuột vẫn phóng to, thu nhỏ góc nhìn.</p>}
          {preview && previewSource && <div className="h-[340px] overflow-hidden rounded-xl border border-[#e2e8f0] bg-[#f8fafc]">
            <Suspense fallback={<p role="status" className="grid h-full place-items-center text-[13px] text-[#5b6b7f]">Đang mở xem trước…</p>}>
              <MapModelPreview source={previewSource} fit={fit} scan={scan.map} showScan={showScan}
                drag={dragScan && !busy ? { pivot, onChange: adjust } : null} />
            </Suspense>
          </div>}
          {preview && previewSource && <fieldset className="grid gap-2.5 rounded-xl border border-[#e2e8f0] px-3.5 py-3" disabled={busy}>
            <legend className="px-1 text-[13px] font-semibold text-[#0f172a]">Căn chỉnh bản quét trên mô hình</legend>
            <p className="text-xs text-[#5b6b7f]">Nếu bản quét lệch khỏi mô hình, xoay, dời hoặc đổi tỉ lệ cho tới khi tường trùng nhau. Xoay và đổi tỉ lệ giữ nguyên tâm bản quét. Dời Z nâng (+) hoặc hạ (−) bản quét so với điểm thấp nhất của mô hình, ví dụ để đặt lên sàn của một tầng.</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid w-24 gap-1 text-xs font-medium text-[#334155]">Xoay (độ)
                <input type="number" step={0.1} className={inputClass} value={degrees}
                  onChange={event => { const value = event.target.valueAsNumber; if (Number.isFinite(value)) turnTo(value) }} />
              </label>
              <button type="button" className={buttonClass('secondary', 'sm')} aria-label="Xoay trái 90 độ" onClick={() => turnTo(degrees + 90)}><RotateCcw size={14} aria-hidden="true" />90°</button>
              <button type="button" className={buttonClass('secondary', 'sm')} aria-label="Xoay trái 1 độ" onClick={() => turnTo(degrees + 1)}><RotateCcw size={14} aria-hidden="true" />1°</button>
              <button type="button" className={buttonClass('secondary', 'sm')} aria-label="Xoay phải 1 độ" onClick={() => turnTo(degrees - 1)}><RotateCw size={14} aria-hidden="true" />1°</button>
              <button type="button" className={buttonClass('secondary', 'sm')} aria-label="Xoay phải 90 độ" onClick={() => turnTo(degrees - 90)}><RotateCw size={14} aria-hidden="true" />90°</button>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid w-24 gap-1 text-xs font-medium text-[#334155]">Dời X (m)
                <input type="number" step={0.1} className={inputClass} value={round(fit.x0, 3)}
                  onChange={event => { const value = event.target.valueAsNumber; if (Number.isFinite(value)) moveTo(value, fit.y0) }} />
              </label>
              <label className="grid w-24 gap-1 text-xs font-medium text-[#334155]">Dời Y (m)
                <input type="number" step={0.1} className={inputClass} value={round(fit.y0, 3)}
                  onChange={event => { const value = event.target.valueAsNumber; if (Number.isFinite(value)) moveTo(fit.x0, value) }} />
              </label>
              <label className="grid w-24 gap-1 text-xs font-medium text-[#334155]">Tỉ lệ
                <input type="number" step={0.01} min={MANUAL_SCALE_MIN} max={MANUAL_SCALE_MAX} className={inputClass} value={round(fit.scale, 4)}
                  onChange={event => { const value = event.target.valueAsNumber; if (Number.isFinite(value) && value > 0) scaleTo(value) }} />
              </label>
              <label className="grid w-24 gap-1 text-xs font-medium text-[#334155]">Dời Z (m)
                <input type="number" step={0.1} className={inputClass} value={round(fit.z0, 3)}
                  onChange={event => { const value = event.target.valueAsNumber; if (Number.isFinite(value)) liftTo(value) }} />
              </label>
              {adjusted && <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setManual(null)}>Đặt lại</button>}
            </div>
            {adjusted && <p className="text-xs text-[#5b6b7f]">Đã chỉnh tay, chưa lưu. Bấm “Lưu mô hình 3D” để giữ cách đặt này.</p>}
          </fieldset>}
        </section>

        {progress !== null && <p role="status" className="text-[13px] text-[#334155]">Đang tải mô hình lên: {progress}%</p>}
        {shownError && <Notice tone="danger">{shownError}</Notice>}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#f1f5f9] pt-3.5">
          {current && !confirmRemove && <button type="button" className={`${buttonClass('danger')} sm:mr-auto`} disabled={busy || remove.isPending}
            onClick={() => setConfirmRemove(true)}>Gỡ mô hình 3D</button>}
          {current && confirmRemove && <span className="flex flex-wrap items-center gap-2 sm:mr-auto" role="group" aria-label="Xác nhận gỡ mô hình">
            <span className="text-[13px] text-[#334155]">Gỡ mô hình khỏi phiên bản này?</span>
            <button type="button" className={buttonClass('danger', 'sm')} disabled={remove.isPending} onClick={removeModel}>{remove.isPending ? 'Đang gỡ…' : 'Gỡ'}</button>
            <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setConfirmRemove(false)}>Không</button>
          </span>}
          <button type="button" className={buttonClass('secondary')} onClick={onClose}>Đóng</button>
          <button type="submit" className={buttonClass('primary')} disabled={!source || Boolean(fileProblem) || busy}>
            {progress !== null ? 'Đang tải lên…' : save.isPending ? 'Đang lưu…' : 'Lưu mô hình 3D'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
