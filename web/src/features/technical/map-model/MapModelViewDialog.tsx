import { lazy, Suspense, useMemo, useState } from 'react'
import { Box } from 'lucide-react'
import { Drawer } from '../../../components/ui/Drawer'
import { buttonClass } from '../../../components/ui/ui-classes'
import { formatDateTime } from '../../../components/ui/date-time'
import { useMapRaster } from '../../administration/pois/map/use-map-raster'
import type { MapVersionItem, MapVersionModel } from '../api/technical'
import { isManualLandmarks, type MapModelFit } from './map-model-file'
import type { PreviewSource } from './MapModelPreview'

const MapModelPreview = lazy(() => import('./MapModelPreview'))

const sizeText = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

/**
 * ADR-0100: the saved 3D model of one map version, only to look at. Technical turns it, zooms in and, when asked,
 * lays the version's scan on it with the saved fit, without opening the upload/fit form. The model shows alone at
 * first (owner request 16/12/2026); the fit form keeps the scan on, since that is where alignment is judged. The
 * canvas is unmounted on close, so its WebGL context is released each time.
 */
export function MapModelViewDialog({ item, onEdit, onClose }: { item: MapVersionItem & { model: MapVersionModel }; onEdit?: () => void; onClose: () => void }) {
  const { map, model } = item
  const [showScan, setShowScan] = useState(false)
  const scan = useMapRaster(map.id)
  const source = useMemo<PreviewSource>(() => ({ url: model.url }), [model.url])
  const fit = useMemo<MapModelFit>(() => ({
    theta: model.theta, scale: model.scale, x0: model.x0, y0: model.y0, z0: model.z0 ?? 0,
    medianResidualMeters: model.medianResidualMeters, maxResidualMeters: model.maxResidualMeters,
  }), [model])
  // A hand alignment is stored as generated landmark pairs; their residual is only rounding, so it is not printed.
  const manual = model.fitMethod === 'LANDMARKS' && isManualLandmarks(model.landmarks)
  const fitText = manual ? 'căn chỉnh tay' : model.fitMethod === 'LANDMARKS' ? 'khớp bằng điểm mốc' : 'dựng trùng bản quét'

  return (
    <Drawer open wide="xl" title="Xem mô hình 3D" description={`${map.areaName} · phiên bản ${map.versionNumber}`} onClose={onClose}
      footer={<div className="flex flex-wrap items-center justify-end gap-2">
        {onEdit && <button type="button" className={`${buttonClass('secondary')} sm:mr-auto`} onClick={onEdit}>
          <Box size={14} aria-hidden="true" />Sửa mô hình 3D
        </button>}
        <button type="button" className={buttonClass('primary')} onClick={onClose}>Đóng</button>
      </div>}>
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-[#475569]">
          <span>{sizeText(model.sizeBytes)} · {fitText}{!manual && model.maxResidualMeters !== null ? ` · sai lệch lớn nhất ${model.maxResidualMeters.toFixed(2)} m` : ''}</span>
          <span>Tải lên {formatDateTime(model.uploadedAt)}</span>
          <label className="flex items-center gap-2 text-[#334155] sm:ml-auto">
            <input type="checkbox" checked={showScan} onChange={event => setShowScan(event.target.checked)} />Hiện bản quét 2D
          </label>
        </div>
        {scan.error && <p className="text-xs text-[#b23e31]">{scan.error}</p>}
        <div className="h-[min(65dvh,560px)] overflow-hidden rounded-xl border border-[#e2e8f0] bg-[#f8fafc]">
          <Suspense fallback={<p role="status" className="grid h-full place-items-center text-[13px] text-[#5b6b7f]">Đang mở mô hình…</p>}>
            <MapModelPreview source={source} fit={fit} scan={scan.map} showScan={showScan} />
          </Suspense>
        </div>
        <p className="text-xs text-[#5b6b7f]">Kéo để xoay, cuộn để phóng to, chuột phải để dời.</p>
      </div>
    </Drawer>
  )
}
