// Lucian UX/UI Prompt #432 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#432
import { useState, type FormEvent } from 'react'
import { Upload } from 'lucide-react'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass, labelClass } from '../../components/ui/ui-classes'
import type { MapAreaOption } from './api/technical'
import { mappingText, mapUploadFieldErrors } from './technical-format'
import { useUploadMap } from './technical-hooks'
import './technical-dialogs.css'

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

/**
 * "Tải phiên bản mới" on one area: only the .zip, saved as that area's next version. The area is the one pressed, so
 * nothing asks for it; a new area is made by scanning. The server still refuses a package another area already has
 * (same checksum), and its sentence shows under the file. The drop zone ports Lucian #432: it swells while a file is
 * dragged over it, the chosen file drops in and its ring closes with a check; while uploading the ring stays open.
 */
export function UploadVersionDialog({ area, onClose }: { area: MapAreaOption; onClose: () => void }) {
  const upload = useUploadMap()
  const [packageFile, setPackageFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [confirmDimensionMismatch, setConfirmDimensionMismatch] = useState(false)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const errors = upload.error ? mapUploadFieldErrors(upload.error) : {}
  // A refusal about the area itself can only come from the server here; it reads as a refusal of this upload.
  const formError = errors.form ?? errors.areaKey ?? errors.areaName

  const pickFile = (file: File | null | undefined) => {
    setPackageFile(file ?? null)
    setConfirmDimensionMismatch(false)
    upload.reset()
    setRequestId(crypto.randomUUID())
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!packageFile || upload.isPending || (Boolean(errors.dimensionWarning) && !confirmDimensionMismatch)) return
    upload.mutate(
      { areaKey: area.areaKey, areaName: area.displayName, requestId, package: packageFile, confirmDimensionMismatch },
      { onSuccess: () => onClose() },
    )
  }
  const dropTone = errors.package
    ? 'border-[#f5c8c2] bg-[#fff4f2]'
    : errors.dimensionWarning
      ? 'border-amber-300 bg-amber-50'
      : dragging
        ? 'border-[#2d719e] bg-[#e3f0fa]'
        : 'border-[#b9cde0] bg-[#f1f8fe] hover:border-[#9cc3de]'
  const dropState = dragging ? 'is-drag border-solid' : upload.isPending ? 'is-busy' : packageFile ? 'is-file' : ''

  return (
    <Modal open size="md" title={mappingText.uploadVersionTitle} description={area.displayName} onClose={onClose}>
      <form id="upload-version-form" className="grid gap-4 pt-1" onSubmit={submit}>
        <div className="grid gap-1 text-[13px]">
          <p className="text-[#334155]">{mappingText.uploadVersionNote}</p>
          <p className="text-[#475569]">{mappingText.uploadVersionSubtitle}</p>
        </div>
        <div>
          <span className={labelClass} id="map-package-label">Tệp bản đồ (.zip)</span>
          <label
            htmlFor="map-package"
            onDragOver={event => { event.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => { event.preventDefault(); setDragging(false); pickFile(event.dataTransfer.files?.[0]) }}
            className={`tdlg-dz mt-1 grid min-h-[176px] cursor-pointer content-center justify-items-center gap-1.5 rounded-2xl border-[1.5px] border-dashed px-4 py-5 text-center has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#5b9dc9] ${dropTone} ${dropState}`}
          >
            {packageFile
              ? <>
                <span aria-hidden="true" className="relative mb-1 grid size-[76px] place-items-center">
                  <svg viewBox="0 0 100 100" className="absolute inset-0 size-full -rotate-90">
                    <circle cx="50" cy="50" r="46" fill="none" stroke="#e2e8f0" strokeWidth="4" />
                    <circle className="tdlg-dz-ring" cx="50" cy="50" r="46" fill="none" stroke="#2d719e" strokeWidth="4" strokeLinecap="round" />
                  </svg>
                  <svg key={`${packageFile.name}-${packageFile.size}`} viewBox="0 0 50 62" className="tdlg-dz-doc relative h-[38px] w-[31px]">
                    <path d="M4 2h30l12 12v44a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="#fff" stroke="#cbd5e1" strokeWidth="1.4" />
                    <rect x="8" y="40" width="26" height="12" rx="3" fill="#2d719e" />
                    <text x="21" y="49" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#fff" fontFamily="system-ui">ZIP</text>
                  </svg>
                  <span className="tdlg-dz-ok absolute -right-0.5 -bottom-0.5 grid size-6 place-items-center rounded-full bg-[#15803d] text-white ring-2 ring-white">
                    <svg viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]"><path d="M3.5 8.4l3 3 6-6.4" /></svg>
                  </span>
                </span>
                <span className="block max-w-full truncate text-[13.5px] font-semibold text-[#0f172a]">{packageFile.name}</span>
                <span className="text-xs text-[#5b6b7f]">{formatSize(packageFile.size)} · bấm để chọn tệp khác</span>
              </>
              : <>
                <span aria-hidden="true" className="tdlg-dz-arrow mb-1 grid size-[46px] place-items-center rounded-[14px] bg-white text-[#2d719e] shadow-[0_0_0_1px_#d9e9f5,0_10px_22px_-12px_rgba(15,23,42,0.3)]"><Upload size={20} /></span>
                <span className="text-[13.5px] font-semibold text-[#0f172a]">{dragging ? 'Thả tệp để chọn' : 'Kéo thả tệp .zip vào đây'}</span>
                <span className="text-xs text-[#5b6b7f]">hoặc bấm để chọn tệp</span>
              </>}
            <input id="map-package" aria-labelledby="map-package-label" aria-describedby="map-package-help" aria-invalid={Boolean(errors.package)} className="sr-only" required type="file" accept=".zip,application/zip" onChange={event => pickFile(event.target.files?.[0])} />
          </label>
          {errors.package && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{errors.package}</p>}
          {errors.dimensionWarning && (
            <div role="alert" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <p>{errors.dimensionWarning}</p>
              <label className="mt-2 flex cursor-pointer items-center gap-2 font-semibold text-amber-950">
                <input
                  type="checkbox"
                  checked={confirmDimensionMismatch}
                  onChange={event => setConfirmDimensionMismatch(event.target.checked)}
                  className="size-4 rounded border-amber-400 text-amber-700 focus:ring-amber-500"
                />
                <span>Đúng khu vực, vẫn tải lên</span>
              </label>
            </div>
          )}
          <p id="map-package-help" className="mt-1 text-xs text-[#5b6b7f]">{mappingText.zipHint}</p>
        </div>
        {formError && <p role="alert" className="rounded-lg bg-[#fff4f2] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{formError}</p>}
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#f1f5f9] pt-3.5">
          {!packageFile && <p className="mr-auto text-xs text-[#5b6b7f]">Chọn tệp bản đồ (.zip).</p>}
          <button type="button" className={buttonClass('secondary')} onClick={onClose}>Quay lại</button>
          <button type="submit" className={buttonClass('primary')} disabled={!packageFile || upload.isPending || (Boolean(errors.dimensionWarning) && !confirmDimensionMismatch)}>
            {upload.isPending ? mappingText.uploadingAction : mappingText.uploadAction}
          </button>
        </div>
      </form>
    </Modal>
  )
}
