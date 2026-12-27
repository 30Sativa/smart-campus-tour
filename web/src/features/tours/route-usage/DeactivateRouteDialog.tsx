import { useState } from 'react'
import { ConfirmationDialog } from '../../../components/ui/ConfirmationDialog'
import { routeAvailabilityError } from '../../tour-routes/route-messages'
import { RouteScheduledToursList } from './RouteScheduledTours'
import { useRouteScheduledTours } from '../../tour-routes/hooks'
import type { RouteScheduledTour, VersionedRoute } from '../../tour-routes/versioned-api'

/** A4: Technical's queue keeps a stopped route, marked as stopped, so Staff knows no run is needed. */
const AWAITING_RUN_NOTE = 'Tuyến đang chờ Kỹ thuật chạy thử; Kỹ thuật sẽ thấy tuyến đã ngừng dùng và không cần chạy.'
/** Submitted and not yet decided by a run: the same rows Technical's route test page lists as waiting. */
const awaitingRun = (route: Pick<VersionedRoute, 'isSubmitted' | 'verificationStatus'>) => route.isSubmitted && !['PASS', 'FAIL'].includes(route.verificationStatus)

/** Names the Tours that keep this route, so stopping it is a decision taken with them in view. */
export function DeactivateRouteDialog({ route, busy, error, onConfirm, onCancel }: { route: VersionedRoute; busy: boolean; error: string | null; onConfirm: (requestId: string) => void; onCancel: () => void }) {
  const [requestId] = useState(() => crypto.randomUUID())
  const tours = useRouteScheduledTours(route.routeId)
  return <ConfirmationDialog open title={`Ngừng sử dụng tuyến ${route.name}?`} confirmLabel="Ngừng sử dụng" tone="danger" withReason={false} busy={busy} error={error}
    description={<><p>Tuyến sẽ không dùng được cho Tour mới. Các bản đã lưu, kết quả chạy thử và Tour đã lên lịch không thay đổi.</p>{awaitingRun(route) && <p>{AWAITING_RUN_NOTE}</p>}</>}
    onConfirm={() => onConfirm(requestId)} onCancel={onCancel}>
    {tours.isPending ? <p aria-busy="true" className="text-xs text-[#64748b]">Đang tải Tour đã lên lịch…</p>
      : tours.isError ? <p role="alert" className="text-xs text-[#b23e31]">{routeAvailabilityError(tours.error)}</p>
      : <ScheduledTours tours={tours.data} />}
  </ConfirmationDialog>
}

function ScheduledTours({ tours }: { tours: RouteScheduledTour[] }) {
  if (!tours.length) return <p className="text-xs text-[#64748b]">Không có Tour nào đã lên lịch trên tuyến này.</p>
  return <div className="text-sm">
    <p className="font-medium text-[#334155]">{tours.length} Tour đã lên lịch vẫn giữ tuyến này:</p>
    <RouteScheduledToursList tours={tours} />
  </div>
}
