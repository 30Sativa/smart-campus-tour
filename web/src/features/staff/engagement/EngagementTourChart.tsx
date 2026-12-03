import { useId } from 'react'
import { panelClass, PanelHead } from '../../../components/ui/ConsolePrimitives'
import { formatDate, formatDateTime, formatTime } from '../../../components/ui/date-time'
import { EmptyState } from '../../../components/ui/EmptyState'
import type { EngagementTourRow } from './engagement-api'

/** Each point is one returned Tour, not a daily aggregate or an inferred trend. */
export function EngagementTourChart({ tours }: { tours: EngagementTourRow[] }) {
  const patternId = useId()
  const rows = [...tours].filter(tour => tour.startedAt && Number.isFinite(Date.parse(tour.startedAt)))
    .sort((a, b) => Date.parse(a.startedAt!) - Date.parse(b.startedAt!))
  const step = Math.max(1, Math.ceil(Math.max(...rows.flatMap(tour => [tour.joinedRows, tour.questions]), 1) / 4))
  const maximum = step * 4
  const start = rows.length ? Date.parse(rows[0].startedAt!) : 0
  const end = rows.length ? Date.parse(rows[rows.length - 1].startedAt!) : 0
  const x = (index: number) => end > start ? (Date.parse(rows[index].startedAt!) - start) / (end - start) * 1000 : 500
  const y = (value: number) => 300 - value / maximum * 300
  const series = [
    { key: 'joinedRows' as const, label: 'Lời mời đã vào xem', color: 'var(--eg-series)' },
    { key: 'questions' as const, label: 'Câu hỏi AI', color: 'var(--eg-positive)' },
  ]
  const labels = end > start ? Array.from({ length: 4 }, (_, index) => start + (end - start) * index / 3) : [start]

  return <section className={`${panelClass} flex min-w-0 flex-col`} aria-label="Biểu đồ tương tác theo buổi">
    <PanelHead title="Tương tác theo buổi" description="Theo thứ tự thời gian bắt đầu Tour."
      action={<span className="rounded-md bg-[var(--eg-ground)] px-2.5 py-1 text-xs text-muted">{rows.length} buổi</span>} />
    {rows.length === 0 ? <EmptyState variant="empty" title="Chưa có buổi có giờ bắt đầu để vẽ biểu đồ." />
      : <figure className="flex min-h-80 flex-1 flex-col px-5 pb-4 pt-5">
        <figcaption className="mb-5 flex flex-wrap justify-between gap-2 text-xs text-muted">
          <span>Mỗi điểm là một Tour</span><span>{formatDate(rows[0].startedAt)} đến {formatDate(rows[rows.length - 1].startedAt)}</span>
        </figcaption>
        <div className="relative mb-8 ml-9 min-h-56 flex-1 sm:min-h-64">
          <div className="pointer-events-none absolute inset-y-0 right-full mr-3 w-8 text-right text-[11px] text-muted tabular-nums" aria-hidden="true">
            {[0, 1, 2, 3, 4].map(tick => <span key={tick} className="absolute right-0 translate-y-1/2" style={{ bottom: `${tick * 25}%` }}>{tick * step}</span>)}
          </div>
          <svg viewBox="0 0 1000 300" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" role="img" aria-label={`Tương tác của ${rows.length} buổi: lời mời đã vào xem và câu hỏi AI`}>
            <defs><pattern id={patternId} width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".8" fill="var(--eg-rule)" /></pattern></defs>
            <rect width="1000" height="300" fill={`url(#${patternId})`} />
            {series.map(item => {
              const points = rows.map((tour, index) => `${x(index)},${y(tour[item.key])}`).join(' ')
              return <g key={item.key}>
                {end > start && <polygon points={`0,300 ${points} 1000,300`} fill={item.color} opacity=".055" />}
                <polyline points={points} fill="none" stroke={item.color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                {rows.map((tour, index) => <circle key={tour.tourId} cx={x(index)} cy={y(tour[item.key])} r={rows.length > 40 ? 2 : 3.5} fill={item.color} stroke="white" strokeWidth="1" vectorEffect="non-scaling-stroke">
                  <title>{tour.name}, {formatDateTime(tour.startedAt)}: {item.label} {tour[item.key]}</title>
                </circle>)}
              </g>
            })}
          </svg>
          <div className="absolute inset-x-0 top-full mt-3 h-4 text-[11px] text-muted tabular-nums" aria-hidden="true">
            {labels.map((time, index) => <span key={time} className={`absolute whitespace-nowrap ${labels.length > 1 && index === 0 ? '' : labels.length > 1 && index === labels.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`}
              style={{ left: `${labels.length === 1 ? 50 : index / (labels.length - 1) * 100}%` }}>{end - start < 86_400_000 ? formatTime(new Date(time).toISOString()) : formatDate(new Date(time).toISOString()).slice(0, 5)}</span>)}
          </div>
        </div>
        <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2 pt-2 text-xs text-[var(--eg-body)]">
          {series.map(item => <li key={item.key} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: item.color }} aria-hidden="true" />{item.label}</li>)}
        </ul>
        <ol className="sr-only" aria-label="Số liệu biểu đồ từng buổi">{rows.map(tour => <li key={tour.tourId}>{tour.name}, {formatDateTime(tour.startedAt)}: {tour.joinedRows} lời mời đã vào xem, {tour.questions} câu hỏi AI.</li>)}</ol>
        {rows.length < tours.length && <p className="mt-3 text-xs text-muted">{tours.length - rows.length} buổi chưa có giờ bắt đầu, xem trong bảng chi tiết.</p>}
      </figure>}
  </section>
}
