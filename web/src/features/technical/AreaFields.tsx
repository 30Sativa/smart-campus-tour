import { useMemo } from 'react'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import type { MapVersionItem } from './api/technical'
import { errorText, mappingText } from './technical-format'
import { NEW_AREA_VALUE, type AreaChoice } from './use-area-choice'

type AreaFieldsProps = {
  area: AreaChoice
  /** Active (non-retired) map versions, counting each area's versions when the area list leaves the count out. */
  activeVersions: MapVersionItem[]
  /** Field refusals from the server, shown under the field they belong to (upload only). */
  serverErrors?: { areaKey?: string; areaName?: string }
}

/** "Khu vực": one select starting with "+ Khu vực mới", then each area with its key and version count; a new area adds Tên and Mã. */
export function AreaFields({ area, activeVersions, serverErrors = {} }: AreaFieldsProps) {
  const versionCountByArea = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of activeVersions) counts.set(item.map.areaKey, (counts.get(item.map.areaKey) ?? 0) + 1)
    return counts
  }, [activeVersions])
  const { areas, isNew, takenNameArea, matchingKeyArea, invalidNewKey } = area

  return (
    <>
      <div>
        <label className={labelClass} htmlFor="add-map-area">Khu vực</label>
        <select
          title=""
          id="add-map-area"
          className={`${inputClass} mt-1`}
          value={area.choice}
          disabled={areas.isPending || areas.isError}
          onChange={event => area.choose(event.target.value)}
        >
          <option value={NEW_AREA_VALUE}>{mappingText.newAreaOption}</option>
          {(areas.data ?? []).map(item => {
            const count = item.activeVersionCount ?? versionCountByArea.get(item.areaKey) ?? 0
            return (
              <option key={item.areaKey} value={item.areaKey}>
                {item.displayName} · {item.areaKey} ({count} phiên bản)
              </option>
            )
          })}
        </select>
        <p className="mt-1 text-xs text-[#5b6b7f]">{mappingText.areaHint}</p>
        {areas.isPending && <p role="status" className="mt-1 text-[13px] text-[#5b6b7f]">Đang tải danh sách khu vực…</p>}
        {areas.isError && (
          <div role="alert" className="mt-1.5 space-y-2 text-[13px] text-[#b23e31]">
            <p>{errorText(areas.error)}</p>
            <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void areas.refetch()}>Tải lại danh sách khu vực</button>
          </div>
        )}
      </div>

      {isNew && (
        <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
          <div>
            <label className={labelClass} htmlFor="map-area-name">Tên khu vực</label>
            <input
              id="map-area-name"
              aria-invalid={Boolean(serverErrors.areaName) || Boolean(takenNameArea)}
              className={`${inputClass} mt-1`}
              required
              maxLength={150}
              value={area.newName}
              onChange={event => area.changeName(event.target.value)}
              placeholder="Thư viện tầng 1"
            />
            {takenNameArea ? (
              <p role="alert" className="mt-1 text-xs text-[#b23e31]">
                Đã có khu vực tên {takenNameArea.displayName} ({takenNameArea.areaKey}). Chọn khu vực đó trong danh sách hoặc đặt tên khác.
              </p>
            ) : serverErrors.areaName && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{serverErrors.areaName}</p>}
          </div>
          <div>
            <label className={labelClass} htmlFor="map-area-key">Mã khu vực</label>
            <input
              id="map-area-key"
              aria-describedby="map-area-key-help"
              aria-invalid={Boolean(serverErrors.areaKey) || Boolean(matchingKeyArea) || invalidNewKey}
              className={`${inputClass} mt-1 font-mono`}
              required
              maxLength={80}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              value={area.newKey}
              onChange={event => area.changeKey(event.target.value)}
              placeholder="thu-vien-tang-1"
            />
            <p id="map-area-key-help" className="mt-1 text-xs text-[#5b6b7f]">Tự sinh từ tên, có thể sửa.</p>
          </div>
          {serverErrors.areaKey && <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">{serverErrors.areaKey}</p>}
          {invalidNewKey && <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">Mã khu vực chỉ gồm chữ thường không dấu, số và dấu gạch nối.</p>}
          {matchingKeyArea && matchingKeyArea !== takenNameArea && (
            <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">
              Mã khu vực đã tồn tại ({matchingKeyArea.displayName} · {matchingKeyArea.areaKey}). Chọn khu vực đó trong danh sách hoặc sửa mã.
            </p>
          )}
        </div>
      )}
    </>
  )
}
