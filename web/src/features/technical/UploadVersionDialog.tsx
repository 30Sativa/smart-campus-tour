import { useState, type FormEvent } from 'react'
import { FileArchive, Upload } from 'lucide-react'
import { Modal } from '../../components/ui/Drawer'
import { DropOutline } from '../../components/ui/DropOutline'
import { useFileDrop } from '../../components/ui/file-drop'
import { buttonClass, labelClass } from '../../components/ui/ui-classes'
import type { MapAreaOption } from './api/technical'
import { mappingText, mapUploadFieldErrors } from './technical-format'
import { useUploadMap } from './technical-hooks'

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

/**
 * "Tải phiên bản mới" on one area: only the .zip, saved as that area's next version. The area is the one pressed, so
 * nothing asks for it; a new area is made by scanning. The server still refuses a package another area already has
 * (same checksum), and its sentence shows under the file.
 */
export function UploadVersionDialog({ area, onClose }: { area: MapAreaOption; onClose: () => void }) {
  const upload = useUploadMap()
  const [packageFile, setPackageFile] = useState<File | null>(null)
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
  const { over, dropProps } = useFileDrop({ onFiles: files => pickFile(files[0]) })
  // The dashed outline is drawn by `DropOutline` so it can march while a file
  // is over the zone (Lucian #032); only the fill and the idle stroke carry the
  // refusal or the warning the server sent back.
  const dropFill = errors.package
    ? 'bg-[#fff4f2]'
    : errors.dimensionWarning
      ? 'bg-amber-50'
      : over
        ? 'bg-[#e3f0fa]'
        : 'bg-[#f1f8fe]'
  const dropStroke = errors.package
    ? 'stroke-[#f5c8c2]'
    : errors.dimensionWarning
      ? 'stroke-amber-300'
      : 'stroke-[#b9cde0] group-hover:stroke-[#9cc3de]'

  return (
    <Modal open size="md" title={mappingText.uploadVersionTitle} description={area.displayName} onClose={onClose}>
      <form id="upload-version-form" className="grid gap-4 pt-1" onSubmit={submit}>
        <p className="text-[13px] text-[#334155]">{mappingText.uploadVersionNote}</p>
        <div>
          <span className={labelClass} id="map-package-label">Tệp bản đồ (.zip)</span>
          <label
            htmlFor="map-package"
            {...dropProps}
            className={`group relative mt-1 grid cursor-pointer justify-items-center gap-1.5 rounded-[14px] px-4 py-[22px] text-center transition-[background-color,transform] duration-300 ease-[cubic-bezier(0.34,1.45,0.64,1)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#5b9dc9] motion-reduce:transition-none ${dropFill} ${over ? 'scale-[1.02]' : ''}`}
          >
            <DropOutline over={over} radius={14} idle={dropStroke} />
            <span className={`grid size-10 place-items-center rounded-xl bg-white text-[#2d719e] ring-1 ring-[#d9e9f5] transition-transform duration-300 ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none ${over ? '-translate-y-2 scale-110 -rotate-6' : 'group-hover:-translate-y-1'}`}>
              {packageFile ? <FileArchive size={19} aria-hidden="true" /> : <Upload size={19} aria-hidden="true" />}
            </span>
            {packageFile
              ? <><span className="block max-w-full truncate text-[13.5px] font-semibold text-[#0f172a]">{packageFile.name}</span><span className="text-xs text-[#5b6b7f]">{formatSize(packageFile.size)} · bấm để chọn tệp khác</span></>
              : <><span className="text-[13.5px] font-semibold text-[#0f172a]">Kéo thả tệp .zip vào đây</span><span className="text-xs text-[#5b6b7f]">hoặc</span><span aria-hidden="true" className={buttonClass('secondary', 'sm')}>Chọn tệp bản đồ</span></>}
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
          <button type="submit" className={buttonClass('primary')} disabled={!packageFile || upload.isPending || (Boolean(errors.dimensionWarning) && !confirmDimensionMismatch)}>
            {upload.isPending ? mappingText.uploadingAction : mappingText.uploadAction}
          </button>
        </div>
      </form>
    </Modal>
  )
}
