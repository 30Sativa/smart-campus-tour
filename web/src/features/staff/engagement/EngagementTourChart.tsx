import { panelClass, PanelHead } from '../../../components/ui/ConsolePrimitives'
import { campusDateKey, formatDate, formatDateTime } from '../../../components/ui/date-time'
import { EmptyState } from '../../../components/ui/EmptyState'
import type { EngagementTourRow } from './engagement-api'

/** More campus days than this are grouped by week so each bar stays readable. */
const MAX_DAY_BUCKETS = 21

const SERIES = [
  { key: 'joinedRows' as const, label: 'Lời mời đã vào xem', color: 'var(--eg-series)' },
  { key: 'questions' as const, label: 'Câu hỏi AI', color: 'var(--eg-positive)' },
]

type Bucket = { key: string; label: string; tours: number; joinedRows: number; questions: number }

/** Monday of the campus week that contains a yyyy-mm-dd key. */
function weekKey(dayKey: string) {
  const day = new Date(`${dayKey}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7)
  return day.toISOString().slice(0, 10)
}

const shortDate = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`

/**
 * Sums of the returned Tours per campus day (or week), in time order. Only buckets that contain a Tour are drawn:
 * an empty day is not a measurement, so it is never drawn as a zero.
 */
export function EngagementTourChart({ tours }: { tours: EngagementTourRow[] }) {
  const rows = [...tours].filter(tour => tour.startedAt && Number.isFinite(Date.parse(tour.startedAt)))
    .sort((a, b) => Date.parse(a.startedAt!) - Date.parse(b.startedAt!))
  const dayKeys = rows.map(tour => campusDateKey(tour.startedAt!))
  const byWeek = new Set(dayKeys).size > MAX_DAY_BUCKETS
  const buckets: Bucket[] = []
  rows.forEach((tour, index) => {
    const key = byWeek ? weekKey(dayKeys[index]) : dayKeys[index]
    let bucket = buckets.at(-1)
    if (bucket?.key !== key) {
      bucket = { key, label: byWeek ? `Tuần ${shortDate(key)}` : shortDate(key), tours: 0, joinedRows: 0, questions: 0 }
      buckets.push(bucket)
    }
    bucket.tours += 1
    bucket.joinedRows += tour.joinedRows
    bucket.questions += tour.questions
  })
  const step = Math.max(1, Math.ceil(Math.max(...buckets.flatMap(bucket => [bucket.joinedRows, bucket.questions]), 1) / 4))
  const maximum = step * 4
  // Up to ~12 labels fit on a wide panel and ~5 on a phone; beyond that print every n-th so they never overlap.
  const labelEvery = Math.max(1, Math.ceil(buckets.length / 12))
  const phoneLabelEvery = Math.max(1, Math.ceil(buckets.length / 5))
  const showValues = buckets.length <= 10

  return <section className={`${panelClass} flex min-w-0 flex-col`} aria-label="Biểu đồ tương tác theo buổi">
    <PanelHead title="Tương tác theo buổi" description={byWeek ? 'Tổng các buổi theo tuần bắt đầu Tour.' : 'Tổng các buổi theo ngày bắt đầu Tour.'}
      action={<span className="rounded-md bg-[var(--eg-ground)] px-2.5 py-1 text-xs text-muted">{rows.length} buổi</span>} />
    {rows.length === 0 ? <EmptyState variant="empty" title="Chưa có buổi có giờ bắt đầu để vẽ biểu đồ." />
      : <figure className="flex min-h-80 flex-1 flex-col px-5 pb-4 pt-5">
        <figcaption className="mb-5 flex flex-wrap justify-between gap-2 text-xs text-muted">
          <span>Mỗi nhóm cột là một {byWeek ? 'tuần' : 'ngày'} có Tour</span>
          <span>{formatDate(rows[0].startedAt)} đến {formatDate(rows[rows.length - 1].startedAt)}</span>
        </figcaption>
        <div className="relative mb-8 ml-9 min-h-56 flex-1 sm:min-h-64">
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            {[0, 1, 2, 3, 4].map(tick => <div key={tick} className={`absolute inset-x-0 border-t ${tick === 0 ? 'border-[var(--eg-rule)]' : 'border-dashed border-[var(--eg-rule-soft)]'}`} style={{ bottom: `${tick * 25}%` }}>
              <span className="absolute right-full mr-3 -translate-y-1/2 text-[11px] text-muted tabular-nums">{tick * step}</span>
            </div>)}
          </div>
          <div className="absolute inset-0 flex items-stretch" role="img" aria-label={`Tương tác của ${rows.length} buổi: lời mời đã vào xem và câu hỏi AI`}>
            {buckets.map((bucket, index) => <div key={bucket.key} className="group relative flex min-w-0 flex-1 flex-col justify-end px-1 sm:px-2"
              title={`${bucket.label}: ${bucket.tours} buổi, ${bucket.joinedRows} lời mời đã vào xem, ${bucket.questions} câu hỏi AI`}>
              <div className="absolute inset-x-0.5 inset-y-0 rounded-md bg-[var(--eg-well)] opacity-0 transition-opacity duration-150 group-hover:opacity-100" aria-hidden="true" />
              <div className="relative flex h-full items-end justify-center gap-0.5 sm:gap-1">
                {SERIES.map(item => <div key={item.key} className="relative flex h-full max-w-6 flex-1 flex-col justify-end">
                  {showValues && <span className="mb-1 text-center text-[10px] font-medium text-muted tabular-nums" aria-hidden="true">{bucket[item.key]}</span>}
                  <div className="rounded-t-[3px]" style={{ height: `${bucket[item.key] / maximum * 100}%`, minHeight: bucket[item.key] > 0 ? 2 : 0, background: item.color }} />
                </div>)}
              </div>
              {index % labelEvery === 0 && <span className={`${index % phoneLabelEvery === 0 ? '' : 'max-sm:hidden '}absolute left-1/2 top-full mt-3 -translate-x-1/2 whitespace-nowrap text-[11px] text-muted tabular-nums`} aria-hidden="true">{bucket.label}</span>}
            </div>)}
          </div>
        </div>
        <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2 pt-2 text-xs text-[var(--eg-body)]">
          {SERIES.map(item => <li key={item.key} className="flex items-center gap-2"><span className="size-2.5 rounded-[3px]" style={{ background: item.color }} aria-hidden="true" />{item.label}</li>)}
        </ul>
        <ol className="sr-only" aria-label="Số liệu biểu đồ từng buổi">{rows.map(tour => <li key={tour.tourId}>{tour.name}, {formatDateTime(tour.startedAt)}: {tour.joinedRows} lời mời đã vào xem, {tour.questions} câu hỏi AI.</li>)}</ol>
        {rows.length < tours.length && <p className="mt-3 text-xs text-muted">{tours.length - rows.length} buổi chưa có giờ bắt đầu, xem trong bảng chi tiết.</p>}
      </figure>}
  </section>
}
