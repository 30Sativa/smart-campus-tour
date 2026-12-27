import { useState, type FormEvent } from 'react'
import { Upload } from 'lucide-react'
import { Modal } from '../../components/ui/Drawer'
import { DropOutline } from '../../components/ui/DropOutline'
import { useFileDrop } from '../../components/ui/file-drop'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { Notice } from '../../components/ui/Notice'
import { errorText } from '../../api/error-text'
import type { MapAreaOption } from '../maps/api/maps'
import { useMapAreas } from '../maps/hooks'
import { areaHoldingName, freeAreaKeyFrom } from './map-area-names'
import { useUploadMap } from './map-hooks'
import { mapUploadFieldErrors } from './map-text'
import { mappingText } from './mapping-text'

export function ImportNewMapDialog({ area, initialAreaName, onClose }: { area?: MapAreaOption; initialAreaName?: string; onClose: () => void }) {
  const upload = useUploadMap()
  const areas = useMapAreas()
  const [name, setName] = useState(initialAreaName ?? area?.displayName ?? '')
  const [packageFile, setPackageFile] = useState<File | null>(null)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const areaKey = area?.areaKey ?? freeAreaKeyFrom(name.trim(), areas.data ?? [])
  const duplicateName = !area ? areaHoldingName(areas.data ?? [], name) : undefined
  const duplicateKey = !area && !duplicateName ? (areas.data ?? []).find(existing => existing.areaKey === areaKey) : undefined
  const errors = upload.error ? mapUploadFieldErrors(upload.error) : {}
  const canSubmit = Boolean(name.trim() && areaKey && packageFile) && !duplicateName && !duplicateKey && !areas.isError && !upload.isPending
  const chooseFile = (file?: File) => {
    setPackageFile(file ?? null)
    upload.reset()
    setRequestId(crypto.randomUUID())
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit || !packageFile) return
    upload.mutate({ areaKey, areaName: name.trim(), requestId, package: packageFile, createFirstVersion: true }, { onSuccess: onClose })
  }
  const { over, dropProps } = useFileDrop({ onFiles: files => chooseFile(files[0]) })
  const formError = errors.form

  return <Modal open size="md" title={mappingText.importNewMapTitle} description={area ? `${area.displayName} · chưa có bản đồ` : 'Tạo khu vực mới và lưu gói thành phiên bản 1 chưa kiểm triển khai.'} onClose={onClose}>
    <form id="import-new-map-form" className="grid gap-4 pt-1" onSubmit={submit}>
      <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
        <div>
          <label className={labelClass} htmlFor="new-map-area-name">Tên khu vực</label>
          <input id="new-map-area-name" className={`${inputClass} mt-1`} maxLength={150} required readOnly={Boolean(area || initialAreaName)} value={name}
            placeholder="Ví dụ: Phòng thực hành A" onChange={event => { setName(event.target.value); upload.reset(); setRequestId(crypto.randomUUID()) }} />
          {duplicateName && <p role="alert" className="mt-1 text-xs text-[#b23e31]">Đã có khu vực tên {duplicateName.displayName} ({duplicateName.areaKey}). Đặt tên khác.</p>}
          {errors.areaName && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{errors.areaName}</p>}
        </div>
        <div>
          <label className={labelClass} htmlFor="new-map-area-key">Mã khu vực</label>
          <input id="new-map-area-key" readOnly value={areaKey} placeholder="tự sinh từ tên"
            className={`${inputClass} mt-1 cursor-default bg-[#f1f5f9] font-mono text-[#64748b]`} />
          {duplicateKey && <p role="alert" className="mt-1 text-xs text-[#b23e31]">Mã {duplicateKey.areaKey} đã thuộc khu vực {duplicateKey.displayName}. Đặt tên khác.</p>}
          {errors.areaKey && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{errors.areaKey}</p>}
        </div>
      </div>

      <div>
        <span className={labelClass} id="new-map-package-label">Gói bản đồ ROS (.zip)</span>
        <label htmlFor="new-map-package" {...dropProps}
          className={`tdlg-dz group relative mt-1 grid min-h-[150px] cursor-pointer content-center justify-items-center gap-1.5 rounded-2xl px-4 py-5 text-center has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#5b9dc9] ${over ? 'scale-[1.02] bg-[#e3f0fa]' : 'bg-[#f1f8fe]'} ${upload.isPending ? 'is-busy' : packageFile ? 'is-file' : ''}`}>
          <DropOutline over={over} radius={16} idle="stroke-[#b9cde0] group-hover:stroke-[#9cc3de]" />
          <span aria-hidden="true" className="relative grid size-11 place-items-center rounded-[14px] bg-white text-[#2d719e] shadow-[0_0_0_1px_#d9e9f5,0_10px_22px_-12px_rgba(15,23,42,0.3)]"><Upload size={20} /></span>
          <span className="text-[13.5px] font-semibold text-[#0f172a]">{packageFile ? packageFile.name : over ? 'Thả tệp để chọn' : 'Kéo thả tệp .zip vào đây'}</span>
          <span className="text-xs text-[#5b6b7f]">{packageFile ? 'Bấm để chọn tệp khác' : 'hoặc bấm để chọn tệp'}</span>
          <input id="new-map-package" aria-labelledby="new-map-package-label" className="sr-only" type="file" accept=".zip,application/zip"
            onChange={event => chooseFile(event.target.files?.[0])} />
        </label>
        <p className="mt-1 text-xs text-[#5b6b7f]">{mappingText.zipHint}. Có thể dùng gói ROS hợp lệ được tạo ngoài CampusTour.</p>
        {errors.package && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{errors.package}</p>}
      </div>

      {areas.isError && <div role="alert" className="space-y-2 text-[13px] text-[#b23e31]"><p>{errorText(areas.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void areas.refetch()}>Tải lại danh sách khu vực</button></div>}
      {formError && <Notice tone="danger">{formError}</Notice>}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#f1f5f9] pt-3.5">
        {!packageFile && <p className="mr-auto text-xs text-[#5b6b7f]">Chọn gói bản đồ ROS (.zip).</p>}
        <button type="button" className={buttonClass('secondary')} onClick={onClose}>Quay lại</button>
        <button type="submit" className={buttonClass('primary')} disabled={!canSubmit}>{upload.isPending ? 'Đang nhập…' : mappingText.importExistingMap}</button>
      </div>
    </form>
  </Modal>
}
