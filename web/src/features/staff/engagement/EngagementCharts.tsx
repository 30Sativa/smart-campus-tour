import { useState } from 'react'
import { FilterChips, panelClass, PanelHead } from '../../../components/ui/ConsolePrimitives'
import { EmptyState } from '../../../components/ui/EmptyState'
import { buttonClass } from '../../../components/ui/ui-classes'
import type { EngagementTrendPoint, QuestionTotals } from './engagement-api'
import { decimal, rate } from './engagement-labels'

const BASE_METRICS = [
  { value: 'questions', label: 'Câu hỏi' },
  { value: 'votesReceived', label: 'Được bầu' },
  { value: 'viewersLeft', label: 'Rời buổi' },
] as const

const PERIOD_METRICS = [
  ...BASE_METRICS,
  { value: 'skips', label: 'Bỏ qua' },
] as const

type Metric = (typeof PERIOD_METRICS)[number]['value']
type ComparisonItem = { id: string; name: string; questions: number; votesReceived: number; viewersLeft: number; skips?: number }

/** The bars use the returned counts; every value is also printed beside its label. */
export function EngagementComparisonChart({ items, ordered = false }: { items: ComparisonItem[]; ordered?: boolean }) {
  const showSkips = !ordered && items.some(item => item.skips !== undefined)
  const options = showSkips ? PERIOD_METRICS : BASE_METRICS
export function EngagementComparisonChart({ items, ordered = false, questions }: { items: ComparisonItem[]; ordered?: boolean; questions?: QuestionTotals }) {
  const [metric, setMetric] = useState<Metric>('questions')
  const [expanded, setExpanded] = useState(false)
  const valueOf = (item: ComparisonItem) => (metric === 'skips' ? item.skips ?? 0 : item[metric])
  const sorted = ordered ? items : [...items].sort((a, b) => valueOf(b) - valueOf(a) || a.name.localeCompare(b.name, 'vi'))
  const visible = expanded ? sorted : sorted.slice(0, 6)
  const maximum = Math.max(...items.map(valueOf), 1)
  const metricLabel = options.find(option => option.value === metric)?.label ?? 'Câu hỏi'

  return (
    <section className={`${panelClass} min-w-0`} aria-label="Biểu đồ tương tác theo điểm dừng">
      <PanelHead title="Tương tác theo điểm dừng"
        description={ordered ? 'Theo thứ tự của tuyến.' : 'So sánh số lượt, từ cao đến thấp.'} />
      {questions && <div className="border-b border-[var(--eg-rule-soft)] px-5 py-4"><figure role="img"
        aria-label={`Câu hỏi theo giai đoạn: Trong Tour ${questions.duringTour}, Phòng chờ ${questions.waitingRoom}`}>
        <figcaption className="mb-3 flex items-baseline justify-between gap-2"><span className="text-xs text-muted">Phân bố câu hỏi AI</span><strong className="text-xl font-semibold text-[var(--eg-ink)] tabular-nums">{questions.total} <span className="text-xs font-normal text-muted">câu</span></strong></figcaption>
        <div className="flex h-2 overflow-hidden rounded-sm bg-[var(--eg-well)]" aria-hidden="true">
          <span className="bg-[var(--eg-series)]" style={{ width: `${questions.total ? questions.duringTour / questions.total * 100 : 0}%` }} />
          <span className="bg-[var(--eg-positive)]" style={{ width: `${questions.total ? questions.waitingRoom / questions.total * 100 : 0}%` }} />
        </div>
        <div className="mt-2 flex justify-between gap-3 text-[11px] text-muted"><span>Trong Tour <b className="font-semibold text-[var(--eg-body)]">{questions.duringTour}</b></span><span>Phòng chờ <b className="font-semibold text-[var(--eg-body)]">{questions.waitingRoom}</b></span></div>
        </figure>
        <p className="mt-2 text-[11px] text-muted">Tại điểm dừng: {questions.atStops} · Ngoài phạm vi: {questions.outOfScope}</p>
        {questions.total === 0 && <p className="mt-2 text-xs text-muted">Chưa có câu hỏi AI trong khoảng này.</p>}
      </div>}
      <div className="px-3.5 pt-3">
        <FilterChips label="Chỉ số biểu đồ" value={metric} options={[...options]} onChange={value => setMetric(value as Metric)} />
      </div>
      {items.length === 0 ? <EmptyState variant="empty" title="Chưa có dữ liệu điểm dừng để vẽ biểu đồ." />
        : <figure className="p-3.5">
          <figcaption className="mb-3 flex justify-between text-xs text-muted">
            <span>{ordered ? 'Điểm dừng' : `${visible.length}/${items.length} POI`}</span><span>{metricLabel} (lượt)</span>
          </figcaption>
          <ul className="grid max-h-72 gap-2.5 overflow-y-auto">
            {visible.map(item => (
              <li key={item.id} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-3 text-xs">
                <span className="min-w-0 truncate font-medium text-[var(--eg-body)]" title={item.name}>{item.name}</span>
                <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[var(--eg-well)]">
                  <span className="block h-full rounded-full bg-[var(--eg-series)]" style={{ width: `${valueOf(item) / maximum * 100}%` }} />
                </span>
                <b className="min-w-5 text-right text-[var(--eg-ink)] tabular-nums">{valueOf(item)}</b>
              </li>
            ))}
          </ul>
          {items.length > 6 && <button type="button" className={`${buttonClass('ghost', 'sm')} mt-3 w-full focus-visible:outline-2 focus-visible:outline-[var(--eg-focus)] active:opacity-80 disabled:cursor-not-allowed disabled:opacity-50`} aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>{expanded ? 'Thu gọn' : `Xem tất cả ${items.length} điểm`}</button>}
        </figure>}
    </section>
  )
}

const TREND_METRICS = [
  { value: 'joinRate', label: 'Tỷ lệ vào xem' },
  { value: 'questionsPerTour', label: 'Câu hỏi/buổi' },
  { value: 'tourCount', label: 'Số buổi' },
] as const
type TrendMetric = (typeof TREND_METRICS)[number]['value']

/** Chronological trend across the selected period; every bar prints its exact figure. */
export function EngagementTrendChart({ points }: { points: EngagementTrendPoint[] }) {
  const [metric, setMetric] = useState<TrendMetric>('joinRate')

  const numericValue = (point: EngagementTrendPoint): number => {
    if (metric === 'joinRate') return point.joinRate != null ? Math.round(point.joinRate * 100) : 0
    if (metric === 'questionsPerTour') return point.questionsPerTour ?? 0
    return point.tourCount
  }

  const formatValue = (point: EngagementTrendPoint): string => {
    if (metric === 'joinRate') return rate(point.joinRate)
    if (metric === 'questionsPerTour') return decimal(point.questionsPerTour)
    return `${point.tourCount}`
  }

  const max = metric === 'joinRate' ? 100 : Math.max(...points.map(numericValue), 1)
  const metricLabel = TREND_METRICS.find(m => m.value === metric)!.label

  return (
    <section className={`${panelClass} min-w-0`} aria-label="Xu hướng tương tác theo thời gian">
      <PanelHead title="Xu hướng theo kỳ" description="Theo dõi sự thay đổi mức độ tương tác qua các buổi trong khoảng đã chọn." />
      <div className="px-3.5 pt-3">
        <FilterChips label="Chỉ số xu hướng" value={metric} options={[...TREND_METRICS]} onChange={value => setMetric(value as TrendMetric)} />
      </div>
      {points.length === 0 ? (
        <EmptyState variant="empty" title="Chưa có dữ liệu theo thời gian trong khoảng này." />
      ) : (
        <figure className="p-3.5" aria-label={`Xu hướng ${metricLabel} qua ${points.length} mốc thời gian`}>
          <figcaption className="mb-3 flex justify-between text-xs text-muted">
            <span>{points.length} mốc thời gian</span>
            <span>{metricLabel}</span>
          </figcaption>
          <ul className="grid max-h-64 gap-2 overflow-y-auto">
            {points.map(point => (
              <li key={point.bucketStart} className="grid grid-cols-[minmax(68px,auto)_minmax(0,1fr)_auto] items-center gap-3 text-xs">
                <span className="font-medium whitespace-nowrap text-[var(--eg-body)] tabular-nums">{point.label}</span>
                <span aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-[var(--eg-well)]">
                  <span
                    className="block h-full rounded-full bg-[var(--eg-series)]"
                    style={{ width: `${Math.min(100, (numericValue(point) / max) * 100)}%` }}
                  />
                </span>
                <span className="min-w-14 text-right whitespace-nowrap text-[var(--eg-ink)] tabular-nums">
                  <b>{formatValue(point)}</b>
                  <span className="ml-1.5 text-[11px] text-muted">({point.completedCount}/{point.tourCount} xong)</span>
                </span>
              </li>
            ))}
          </ul>
          {points.length === 1 && (
            <p className="mt-2.5 text-[11.5px] text-muted">Cần từ 2 mốc thời gian trở lên để quan sát rõ xu hướng thay đổi.</p>
          )}
        </figure>
      )}
    </section>
  )
}

export function QuestionDistributionChart({ questions }: { questions: QuestionTotals }) {
  return (
    <section className={`${panelClass} min-w-0`} aria-label="Phân bố câu hỏi AI">
      <PanelHead title="Phân bố câu hỏi AI" description="Câu hỏi ở phòng chờ và khi Tour diễn ra." />
      <figure className="px-3.5 py-3" role="img" aria-label={`Câu hỏi theo giai đoạn: Trong Tour ${questions.duringTour}, Phòng chờ ${questions.waitingRoom}`}>
        <figcaption className="mb-3 flex items-baseline justify-between text-xs text-muted"><span>{questions.total} câu hỏi</span><span>Phân theo giai đoạn</span></figcaption>
        <div className="flex h-2.5 overflow-hidden rounded-sm bg-[var(--eg-well)]" aria-hidden="true">
          <span className="bg-[var(--eg-series)]" style={{ width: `${questions.total ? questions.duringTour / questions.total * 100 : 0}%` }} />
          <span className="bg-[var(--eg-reference)]" style={{ width: `${questions.total ? questions.waitingRoom / questions.total * 100 : 0}%` }} />
        </div>
        <dl className="mt-3 flex justify-between gap-4 text-xs text-[var(--eg-body)]"><div><dt>Trong Tour</dt><dd className="mt-1 font-semibold tabular-nums">{questions.duringTour}</dd></div><div className="text-right"><dt>Phòng chờ</dt><dd className="mt-1 font-semibold tabular-nums">{questions.waitingRoom}</dd></div></dl>
      </figure>
      <dl className="mx-3.5 mb-3.5 grid grid-cols-2 gap-3 border-t border-[var(--eg-well)] pt-3 text-xs">
        <div><dt className="text-muted">Tại điểm dừng</dt><dd className="mt-1 font-semibold text-[var(--eg-ink)] tabular-nums">{questions.atStops} câu</dd></div>
        <div><dt className="text-muted">Ngoài phạm vi</dt><dd className="mt-1 font-semibold text-[var(--eg-ink)] tabular-nums">{questions.outOfScope} câu</dd></div>
      </dl>
      {questions.total === 0 && <p className="px-3.5 pb-3.5 text-xs text-muted">Chưa có câu hỏi AI trong khoảng này.</p>}
    </section>
  )
}
