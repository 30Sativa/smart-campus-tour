import { useState, type FormEvent } from 'react'
import { FileArchive, Upload } from 'lucide-react'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass, labelClass } from '../../components/ui/ui-classes'
import type { MapVersionItem } from './api/technical'
import { AreaFields } from './AreaFields'
import { mappingText, mapUploadFieldErrors } from './technical-format'
import { useUploadMap } from './technical-hooks'
import { useAreaChoice } from './use-area-choice'

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

export type AddMapPanelProps = {
  /** Active (non-retired) map versions, used to count existing versions per area in the selector. */
  activeVersions: MapVersionItem[]
  initialAreaKey?: string
  /** Closes the popup: Đóng, Escape, or a finished upload. */
  onClose: () => void
}

/** "Thêm bản đồ": upload a .zip as a new area or a new version of an existing one. Scanning has its own dialog. */
export function AddMapPanel({ activeVersions, initialAreaKey, onClose }: AddMapPanelProps) {
  const upload = useUploadMap()
  const [packageFile, setPackageFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const fieldChanged = () => {
    upload.reset()
    setRequestId(crypto.randomUUID())
  }
  const area = useAreaChoice(initialAreaKey, fieldChanged)
  const uploadErrors = upload.error ? mapUploadFieldErrors(upload.error) : {}

  const pickFile = (file: File | null | undefined) => {
    setPackageFile(file ?? null)
    fieldChanged()
  }

  const canSubmit = Boolean(packageFile) && area.ready && !upload.isPending
  const missing = !packageFile ? 'Chọn tệp bản đồ (.zip).' : area.missing

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit || !packageFile) return
    const { areaKey, displayName } = area.value()
    upload.mutate({ areaKey, areaName: displayName, requestId, package: packageFile }, { onSuccess: () => onClose() })
  }

  const dropTone = uploadErrors.package ? 'border-[#f5c8c2] bg-[#fff4f2]' : dragging ? 'border-[#2d719e] bg-[#e3f0fa]' : 'border-[#b9cde0] bg-[#f1f8fe] hover:border-[#9cc3de]'

  return (
    <Modal open size="lg" title={mappingText.addMapTitle} description={area.targetName ? `Phiên bản mới cho ${area.targetName}` : mappingText.addMapDescription} onClose={onClose}>
      <form id="add-map-form" className="grid gap-4 pt-1" onSubmit={submit}>
        <div>
          <span className={labelClass} id="map-package-label">Tệp bản đồ (.zip)</span>
          <label
            htmlFor="map-package"
            onDragOver={event => { event.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => { event.preventDefault(); setDragging(false); pickFile(event.dataTransfer.files?.[0]) }}
            className={`mt-1 grid cursor-pointer justify-items-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed px-4 py-[22px] text-center transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#5b9dc9] motion-reduce:transition-none ${dropTone}`}
          >
            <span className="grid size-10 place-items-center rounded-xl bg-white text-[#2d719e] ring-1 ring-[#d9e9f5]">
              {packageFile ? <FileArchive size={19} aria-hidden="true" /> : <Upload size={19} aria-hidden="true" />}
            </span>
            {packageFile
              ? <><span className="block max-w-full truncate text-[13.5px] font-semibold text-[#0f172a]">{packageFile.name}</span><span className="text-xs text-[#5b6b7f]">{formatSize(packageFile.size)} · bấm để chọn tệp khác</span></>
              : <><span className="text-[13.5px] font-semibold text-[#0f172a]">Kéo thả tệp .zip vào đây</span><span className="text-xs text-[#5b6b7f]">hoặc</span><span aria-hidden="true" className={buttonClass('secondary', 'sm')}>Chọn tệp bản đồ</span></>}
            <input id="map-package" aria-labelledby="map-package-label" aria-describedby="map-package-help" aria-invalid={Boolean(uploadErrors.package)} className="sr-only" required type="file" accept=".zip,application/zip" onChange={event => pickFile(event.target.files?.[0])} />
          </label>
          {uploadErrors.package && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{uploadErrors.package}</p>}
          <p id="map-package-help" className="mt-1 text-xs text-[#5b6b7f]">{mappingText.zipHint}</p>
        </div>

        <AreaFields area={area} activeVersions={activeVersions} serverErrors={uploadErrors} />

        {uploadErrors.form && (
          <p role="alert" className="rounded-lg bg-[#fff4f2] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{uploadErrors.form}</p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#f1f5f9] pt-3.5">
          {missing && <p className="mr-auto text-xs text-[#5b6b7f]">{missing}</p>}
          <button type="submit" className={buttonClass('primary')} disabled={!canSubmit}>
            {upload.isPending ? mappingText.uploadingAction : mappingText.uploadAction}
          </button>
        </div>
      </form>
    </Modal>
  )
}
