import { useState } from 'react'
import { Donut } from '../../../components/ui/Charts'
import { FilterChips, panelClass, PanelHead } from '../../../components/ui/ConsolePrimitives'
import { EmptyState } from '../../../components/ui/EmptyState'
import { buttonClass } from '../../../components/ui/ui-classes'
import type { QuestionTotals } from './engagement-api'

const METRICS = [
  { value: 'questions', label: 'Câu hỏi' },
  { value: 'votesReceived', label: 'Được bầu' },
  { value: 'viewersLeft', label: 'Rời buổi' },
] as const
type Metric = (typeof METRICS)[number]['value']
type ComparisonItem = { id: string; name: string; questions: number; votesReceived: number; viewersLeft: number }

/** The bars use the returned counts; every value is also printed beside its label. */
export function EngagementComparisonChart({ items, ordered = false }: { items: ComparisonItem[]; ordered?: boolean }) {
  const [metric, setMetric] = useState<Metric>('questions')
  const [expanded, setExpanded] = useState(false)
  const sorted = ordered ? items : [...items].sort((a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name, 'vi'))
  const visible = expanded ? sorted : sorted.slice(0, 6)
  const maximum = Math.max(...items.map(item => item[metric]), 1)
  const metricLabel = METRICS.find(option => option.value === metric)!.label

  return (
    <section className={`${panelClass} min-w-0`} aria-label="Biểu đồ tương tác theo điểm dừng">
      <PanelHead title="Tương tác theo điểm dừng"
        description={ordered ? 'Theo thứ tự của tuyến.' : 'So sánh số lượt, từ cao đến thấp.'} />
      <div className="px-3.5 pt-3">
        <FilterChips label="Chỉ số biểu đồ" value={metric} options={[...METRICS]} onChange={value => setMetric(value as Metric)} />
      </div>
      {items.length === 0 ? <EmptyState variant="empty" title="Chưa có dữ liệu điểm dừng để vẽ biểu đồ." />
        : <figure className="p-3.5">
          <figcaption className="mb-3 flex justify-between text-xs text-muted">
            <span>{ordered ? 'Điểm dừng' : `${visible.length}/${items.length} POI`}</span><span>{metricLabel} (lượt)</span>
          </figcaption>
          <ul className="grid gap-2.5">
            {visible.map(item => (
              <li key={item.id} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-3 text-xs">
                <span className="min-w-0 truncate font-medium text-[#334155]" title={item.name}>{item.name}</span>
                <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[#f1f5f9]">
                  <span className="block h-full rounded-full bg-[#2563eb]" style={{ width: `${item[metric] / maximum * 100}%` }} />
                </span>
                <b className="min-w-5 text-right text-[#0f172a] tabular-nums">{item[metric]}</b>
              </li>
            ))}
          </ul>
          {items.length > 6 && <button type="button" className={`${buttonClass('ghost', 'sm')} mt-3 w-full`} aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>{expanded ? 'Thu gọn' : `Xem tất cả ${items.length} điểm`}</button>}
        </figure>}
    </section>
  )
}

export function QuestionDistributionChart({ questions }: { questions: QuestionTotals }) {
  return (
    <section className={`${panelClass} min-w-0`} aria-label="Phân bố câu hỏi AI">
      <PanelHead title="Phân bố câu hỏi AI" description="Câu hỏi ở phòng chờ và khi Tour diễn ra." />
      <Donut label="Câu hỏi theo giai đoạn" total={questions.total} unit="câu hỏi" parts={[
        { label: 'Trong Tour', value: questions.duringTour, color: '#2563eb' },
        { label: 'Phòng chờ', value: questions.waitingRoom, color: '#94a3b8' },
      ]} />
      <dl className="mx-3.5 mb-3.5 grid grid-cols-2 gap-3 border-t border-[#f1f5f9] pt-3 text-xs">
        <div><dt className="text-muted">Tại điểm dừng</dt><dd className="mt-1 font-semibold text-[#0f172a] tabular-nums">{questions.atStops} câu</dd></div>
        <div><dt className="text-muted">Ngoài phạm vi</dt><dd className="mt-1 font-semibold text-[#0f172a] tabular-nums">{questions.outOfScope} câu</dd></div>
      </dl>
      {questions.total === 0 && <p className="px-3.5 pb-3.5 text-xs text-muted">Chưa có câu hỏi AI trong khoảng này.</p>}
    </section>
  )
}
