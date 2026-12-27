import { useState } from 'react'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { areaHoldingName, freeAreaKeyFrom } from './poi-labels'
import { useMapAreas } from './technical-hooks'
import { errorText } from '../../api/error-text'

export function CreateMapAreaDialog({ onImport, onScan, onClose }: {
  onImport: (name: string) => void
  onScan: (name: string) => void
  onClose: () => void
}) {
  const areas = useMapAreas()
  const [name, setName] = useState('')
  const trimmedName = name.trim()
  const areaKey = freeAreaKeyFrom(trimmedName, areas.data ?? [])
  const duplicateName = areaHoldingName(areas.data ?? [], trimmedName)
  const duplicateKey = !duplicateName ? (areas.data ?? []).find(area => area.areaKey === areaKey) : undefined
  const canContinue = Boolean(trimmedName && areaKey) && !duplicateName && !duplicateKey && !areas.isPending && !areas.isError

  return <Modal open size="md" title="Tạo khu vực mới" description="Nhập tên khu vực, rồi chọn cách tạo bản đồ v1." onClose={onClose}>
    <div className="grid gap-4 pt-1">
      <div>
        <label className={labelClass} htmlFor="new-area-name">Tên khu vực</label>
        <input id="new-area-name" className={`${inputClass} mt-1`} maxLength={150} required value={name}
          placeholder="Ví dụ: Phòng thực hành A" onChange={event => setName(event.target.value)} />
        {duplicateName && <p role="alert" className="mt-1 text-xs text-[#b23e31]">Đã có khu vực tên {duplicateName.displayName} ({duplicateName.areaKey}). Chọn khu vực chưa có bản đồ ở danh sách bên dưới hoặc dùng tên khác.</p>}
        {duplicateKey && <p role="alert" className="mt-1 text-xs text-[#b23e31]">Mã {duplicateKey.areaKey} đã thuộc khu vực {duplicateKey.displayName}. Dùng tên khác.</p>}
        {areas.isPending && <p role="status" className="mt-1 text-xs text-[#5b6b7f]">Đang tải danh sách khu vực…</p>}
        {areas.isError && <div role="alert" className="mt-1 space-y-1 text-xs text-[#b23e31]"><p>{errorText(areas.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void areas.refetch()}>Tải lại danh sách khu vực</button></div>}
      </div>
      <div>
        <label className={labelClass} htmlFor="new-area-key">Mã khu vực</label>
        <input id="new-area-key" readOnly value={areaKey} placeholder="tự sinh từ tên" className={`${inputClass} mt-1 cursor-default bg-[#f1f5f9] font-mono text-[#64748b]`} />
      </div>
      <div className="grid gap-2 border-t border-[#f1f5f9] pt-3 sm:grid-cols-2">
        <button type="button" className={buttonClass('secondary')} disabled={!canContinue} onClick={() => onImport(trimmedName)}>Nhập bản đồ có sẵn (.zip)</button>
        <button type="button" className={buttonClass('primary')} disabled={!canContinue} onClick={() => onScan(trimmedName)}>Quét bằng robot</button>
      </div>
      <div className="flex justify-end"><button type="button" className={buttonClass('secondary')} onClick={onClose}>Quay lại</button></div>
    </div>
  </Modal>
}
