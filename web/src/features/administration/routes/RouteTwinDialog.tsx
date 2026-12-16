import { lazy, Suspense, useState } from 'react'
import { Box, Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { Drawer } from '../../../components/ui/Drawer'
import { buttonClass } from '../../../components/ui/ui-classes'
import { twinIconButton } from '../../digital-twin/twin-classes'
import { useTwinMap, type UploadedModelRef } from '../../digital-twin/use-uploaded-model'
import { configuredModel, routeHas3d, routeTwin, type RouteShape } from './route-twin'

const TwinScene = lazy(() => import('../../digital-twin/TwinScene'))

/** Staff route detail: a read-only 3D view of the route's stops on its map's model, as Students will see the map. */
export function RouteTwinButton({ route, model }: { route: RouteShape; model: UploadedModelRef | null | undefined }) {
  const [open, setOpen] = useState(false)
  if (!routeHas3d(route.mapKey, model)) return null
  return <>
    <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setOpen(true)}><Box size={14} aria-hidden="true" />Xem 3D</button>
    {open && <RouteTwinDialog route={route} model={model} onClose={() => setOpen(false)} />}
  </>
}

function RouteTwinDialog({ route, model, onClose }: { route: RouteShape; model: UploadedModelRef | null | undefined; onClose: () => void }) {
  const twin = useTwinMap(route.mapKey, model)
  const configured = configuredModel(route.mapKey)
  const [showNames, setShowNames] = useState(true)
  const namesLabel = showNames ? 'Ẩn tên điểm dừng' : 'Hiện tên điểm dừng'
  return <Drawer open wide="xl" title="Xem tuyến trên bản đồ 3D" description={`${route.name} · ${route.stops.length} điểm dừng`} onClose={onClose}
    footer={<button type="button" className={buttonClass('primary')} onClick={onClose}>Đóng</button>}>
    <div className="relative h-[min(65dvh,560px)] overflow-hidden rounded-xl bg-[#20313f]">
      <div className="h-full" role="img" aria-label={`Bản đồ 3D của tuyến ${route.name} với ${route.stops.length} điểm dừng`}>
        {twin.state === 'ready'
          ? <Suspense fallback={<Loading />}>
            <TwinScene modelKey={configured ?? 'uploaded'} uploadedModel={configured ? null : twin.uploaded} robots={[]}
              route={routeTwin(route, twin.scene)} showRoute overhead={false} showLabels={showNames} frameloop="demand" />
          </Suspense>
          : twin.state === 'failed' ? <p className="grid h-full place-items-center px-4 text-center text-sm text-white">Không tải được mô hình 3D của bản đồ. Đóng rồi mở lại để thử lại.</p>
            : <Loading />}
      </div>
      {twin.state === 'ready' && <button type="button" className={`absolute top-2 right-2 z-10 ${twinIconButton(showNames)}`} aria-pressed={showNames}
        aria-label={namesLabel} title={namesLabel} onClick={() => setShowNames(value => !value)}>
        {showNames ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
      </button>}
    </div>
    <p className="mt-2 text-xs text-[#64748b]">Số trên bản đồ là thứ tự điểm dừng{route.endMode === 'POSE' ? '; cờ là nơi robot kết thúc tuyến' : ', robot kết thúc ở điểm dừng cuối'}. Kéo để xoay, cuộn để phóng to, chuột phải để dời. Tắt tên điểm thì bấm vào một điểm để xem tên.</p>
  </Drawer>
}

function Loading() {
  return <p className="flex h-full items-center justify-center gap-2 text-sm text-white"><LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />Đang tải bản đồ 3D…</p>
}
