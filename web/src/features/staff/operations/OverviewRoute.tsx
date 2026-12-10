import { Check } from 'lucide-react'
import { isTourStale, useOperationTour } from './hooks'

const matchesStop = (stopId: string | undefined, executionId: string | null | undefined) =>
  Boolean(stopId && executionId && stopId.toLowerCase() === executionId.toLowerCase())

/**
 * Show the planned sequence, with progress marks only for a running Tour, and a footer: `note` on the left and,
 * on the right, where the Tour is in that sequence (or how many stops a planned Tour has).
 */
export function OverviewRoute({ tourId, now, planned = false, note }: { tourId: string; now: number; planned?: boolean; note: string }) {
  const query = useOperationTour(tourId, !planned)
  if (query.isPending) return <p role="status" className="text-xs text-slate-600">Đang tải sơ đồ tuyến…</p>
  if (!query.data) return <div className="text-xs text-slate-700">
    <p>Không tải được sơ đồ tuyến.</p>
    <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching}
      className="mt-1 min-h-8 rounded-sm font-semibold text-sky-800 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-sky-800 disabled:cursor-not-allowed disabled:opacity-60">
      Thử lại
    </button>
  </div>

  const { tour, routeRevision } = query.data
  const matchesMode = planned ? tour.state === 'SCHEDULED' || tour.state === 'READY' : tour.state === 'RUNNING'
  if (!matchesMode) return <p className="text-xs text-slate-600">Tour đã đổi trạng thái.</p>
  const execution = planned ? null : query.data.execution
  const stops = routeRevision?.stops.toSorted((a, b) => a.stopOrder - b.stopOrder) ?? []
  if (!stops.length) return <p className="text-xs text-slate-600">Tour chưa có sơ đồ điểm dừng.</p>

  const step = execution?.currentStep
  const current = step === 'OBSERVING' || step === 'NAVIGATING'
    ? stops.findIndex(stop => matchesStop(stop.id, execution?.currentRevisionStopId)) : -1
  const arrivedAt = stops.findIndex(stop => matchesStop(stop.id, execution?.lastArrivedRevisionStopId))
  const next = step === 'INITIALIZING' ? 0 : current >= 0 ? current + 1 : -1
  const paused = execution?.operationalStatus === 'PAUSED'
  const currentLabel = step === 'OBSERVING' ? 'Đang dừng' : paused ? 'Đang tạm dừng' : 'Điểm đích hiện tại'
  // How far along the sequence the line is drawn: to the current stop, else to the last confirmed arrival.
  const reached = current >= 0 ? current : arrivedAt
  const stale = !planned && isTourStale(query, now)
  const count = stops.length
  const position = planned ? `${count} điểm dừng`
    : step === 'RETURNING_TO_END' ? 'Đang về điểm kết thúc.'
    : current >= 0 ? (step === 'OBSERVING' ? `Đang ở điểm ${current + 1}/${count}` : paused ? `Đang tạm dừng, điểm ${current + 1}/${count}` : `Đang đến điểm ${current + 1}/${count}`)
    : next === 0 ? `Điểm kế tiếp 1/${count}`
    : `${count} điểm dừng`

  return <div className="min-w-0">
    <div tabIndex={0} role="region" aria-label="Sơ đồ tuyến theo thứ tự điểm dừng"
      className="overflow-x-auto rounded-sm p-1 focus-visible:outline-2 focus-visible:outline-sky-800">
      <ol className="flex w-full min-w-max">
        {stops.map((stop, index) => {
          const active = index === current
          // A stop earlier in the route may have been skipped. Tick only the last confirmed arrival; the stops the
          // line has passed without a confirmed arrival get a light fill, never a tick.
          const arrived = !active && index === arrivedAt
          const passed = !active && !arrived && index < reached
          const label = active ? currentLabel : arrived ? 'Đã đến' : index === next ? 'Điểm kế tiếp' : null
          const marker = active ? 'border-sky-500 bg-white shadow-[0_0_0_4px_rgba(14,165,233,0.15)]'
            : arrived ? 'border-sky-500 bg-sky-500 text-white'
            : passed ? 'border-sky-300 bg-sky-50'
            : 'border-slate-300 bg-white'
          return <li key={stop.id ?? `${stop.stopOrder}-${stop.poiRevisionId}`} aria-current={active ? 'step' : undefined}
            className={`relative isolate flex min-w-20 flex-1 basis-0 flex-col items-center gap-1.5 px-0.5 text-center text-xs sm:min-w-24 ${active ? 'font-semibold text-[#1e293b]' : 'text-[#64748b]'}`}>
            {index < count - 1 && <span aria-hidden="true" className={`absolute top-[11px] -right-1/2 left-1/2 -z-10 h-0.5 ${index < reached ? 'bg-sky-500' : 'bg-[#e2e8f0]'}`} />}
            <span aria-hidden="true" className={`grid size-6 place-items-center rounded-full border-2 ${marker}`}>
              {active ? <span className="size-2 rounded-full bg-sky-500" /> : arrived ? <Check size={12} strokeWidth={3} /> : null}
            </span>
            <span className="max-w-full break-words">{stop.name}</span>
            {/* The marker carries the state; the words are for a screen reader, and the footer says where the Tour is. */}
            {label && <span className="sr-only">{label}</span>}
          </li>
        })}
      </ol>
    </div>
    {stale && <p className="mt-1 text-center text-[11px] text-amber-800">Tiến độ có thể đã cũ. Đang thử cập nhật.</p>}
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-[#cfe8f7] pt-3 text-[12.5px] text-[#64748b]">
      <span>{note}</span><span className="tabular-nums">{position}</span>
    </div>
  </div>
}
