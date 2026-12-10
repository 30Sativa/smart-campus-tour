import { useState } from 'react'
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChartColumn, Table2 } from 'lucide-react'
import { panelClass, PanelHead, Segmented } from '../../../components/ui/ConsolePrimitives'
import { EmptyState } from '../../../components/ui/EmptyState'
import { tdClass, thClass } from '../../../components/ui/ui-classes'
import type { EngagementTrendPoint } from './engagement-api'
import { decimal, rate } from './engagement-labels'

const METRICS = [
  { value: 'joinRate', label: 'Tỷ lệ vào xem' },
  { value: 'questionsPerTour', label: 'Câu hỏi/buổi' },
  { value: 'tourCount', label: 'Số buổi' },
] as const
type TrendMetric = (typeof METRICS)[number]['value']

/** The plotted figure; null when the bucket has nothing to measure (no accepted invitation, no Tour). */
function valueOf(point: EngagementTrendPoint, metric: TrendMetric): number | null {
  if (metric === 'joinRate') return point.joinRate
  if (metric === 'questionsPerTour') return point.questionsPerTour
  return point.tourCount
}

function format(value: number | null, metric: TrendMetric): string {
  if (metric === 'joinRate') return rate(value)
  if (metric === 'questionsPerTour') return decimal(value)
  return value == null ? '-' : `${value}`
}

/** What the figure is made of, in the counts the backend returned. Never mixes two metrics in one label. */
function basis(point: EngagementTrendPoint, metric: TrendMetric): string {
  if (metric === 'joinRate') return `${point.joinedRows}/${point.acceptedRows} lời mời đã vào xem`
  if (metric === 'questionsPerTour') return `${point.questions} câu hỏi AI trong ${point.tourCount} buổi`
  return toursText(point)
}

function toursText(point: EngagementTrendPoint): string {
  const parts = [`${point.completedCount} hoàn thành`]
  if (point.endedEarlyCount > 0) parts.push(`${point.endedEarlyCount} kết thúc sớm`)
  return `${point.tourCount} buổi: ${parts.join(', ')}`
}

/** "+3 điểm %", "-0,5 câu", "+1 buổi": the change between two buckets, in the metric's own unit. */
function change(current: number, previous: number, metric: TrendMetric): { text: string; direction: -1 | 0 | 1 } {
  const raw = metric === 'joinRate' ? Math.round(current * 100) - Math.round(previous * 100)
    : metric === 'questionsPerTour' ? Math.round((current - previous) * 10) / 10 : current - previous
  const direction = raw > 0 ? 1 : raw < 0 ? -1 : 0
  const amount = metric === 'questionsPerTour' ? decimal(Math.abs(raw)) : `${Math.abs(raw)}`
  const unit = metric === 'joinRate' ? 'điểm %' : metric === 'questionsPerTour' ? 'câu/buổi' : 'buổi'
  return { text: direction === 0 ? 'Không đổi' : `${direction > 0 ? '+' : '-'}${amount} ${unit}`, direction }
}

/** The backend labels day buckets "dd/MM", week buckets "Tuần dd/MM" and month buckets "MM/yyyy". */
function bucketUnit(points: EngagementTrendPoint[]): string {
  const label = points[0]?.label ?? ''
  if (label.startsWith('Tuần')) return 'tuần'
  if (/^\d{2}\/\d{4}$/.test(label)) return 'tháng'
  return 'ngày'
}

/** The description already says each point is a week, so the axis drops the repeated "Tuần" prefix. */
const axisLabel = (label: string) => label.replace(/^Tuần /, '')

/** Four even steps to a round top: 1, 2, 2.5 or 5 times a power of ten. */
function niceStep(maximum: number, metric: TrendMetric): number {
  if (metric === 'joinRate') return 0.25
  const rough = Math.max(maximum, metric === 'tourCount' ? 4 : 1) / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map(factor => factor * power).find(candidate => candidate >= rough) ?? rough
  return metric === 'tourCount' ? Math.max(1, Math.ceil(step)) : step
}

/**
 * ADR-0071 Workflow E: one metric across the selected period, one point per day, week or month that had a Tour.
 * Buckets without a Tour are not returned, so the axis is the list of measured buckets, not a calendar; a bucket
 * whose metric cannot be computed (no accepted invitation) breaks the line instead of dropping to zero.
 */
export function EngagementTrendChart({ points }: { points: EngagementTrendPoint[] }) {
  const [metric, setMetric] = useState<TrendMetric>('joinRate')
  const [showTable, setShowTable] = useState(false)
  const [active, setActive] = useState<number | null>(null)
  const metricLabel = METRICS.find(item => item.value === metric)!.label
  const unit = bucketUnit(points)

  const values = points.map(point => valueOf(point, metric))
  const step = niceStep(Math.max(0, ...values.map(value => value ?? 0)), metric)
  const top = step * 4
  const ticks = [0, 1, 2, 3, 4].map(index => index * step)
  const tickText = (tick: number) => (metric === 'joinRate' ? rate(tick) : decimal(tick))
  // Up to ~12 labels fit side by side; beyond that print every n-th so they never overlap.
  const labelEvery = Math.max(1, Math.ceil(points.length / 12))

  const measured = points.map((point, index) => ({ point, value: values[index], index })).filter(item => item.value != null)
  const latest = measured.at(-1)
  const previous = measured.at(-2)
  const delta = latest && previous ? change(latest.value!, previous.value!, metric) : null
  const DeltaIcon = delta?.direction === 1 ? ArrowUpRight : delta?.direction === -1 ? ArrowDownRight : ArrowRight
  const tooltip = active == null ? null : points[active]
  // Runs of measured buckets: a bucket that cannot be measured breaks the line instead of dropping it to zero.
  const segments: Array<Array<{ x: number; y: number }>> = []
  values.forEach((value, index) => {
    if (value == null) { segments.push([]); return }
    if (segments.length === 0) segments.push([])
    segments.at(-1)!.push({ x: (index + 0.5) / points.length * 100, y: 100 - Math.min(100, value / top * 100) })
  })
  for (let i = segments.length - 1; i >= 0; i--) if (segments[i].length === 0) segments.splice(i, 1)

  return (
    <section className={`${panelClass} flex min-w-0 flex-col`} aria-label="Xu hướng tương tác theo thời gian">
      <PanelHead
        title="Xu hướng theo kỳ"
        description={`Mỗi điểm là một ${unit} có Tour trong khoảng đã chọn.`}
        action={<Segmented label="Chỉ số xu hướng" value={metric} options={[...METRICS]} onChange={value => { setMetric(value); setActive(null) }} />}
      />
      {points.length === 0 ? (
        <EmptyState variant="empty" title="Chưa có dữ liệu theo thời gian trong khoảng này." />
      ) : (
        <div className="flex flex-1 flex-col px-5 pb-4 pt-4">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            {latest ? (
              <div className="min-w-0">
                <p className="text-xs text-muted">Mốc gần nhất, {latest.point.label}</p>
                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <strong className="text-[28px] leading-8 font-semibold text-[var(--eg-ink)]">{format(latest.value, metric)}</strong>
                  <span className="text-xs text-[var(--eg-body)]">{basis(latest.point, metric)}</span>
                </p>
                {delta && previous && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-muted">
                    <DeltaIcon size={14} aria-hidden="true" className="text-[var(--eg-body)]" />
                    <span><b className="font-semibold text-[var(--eg-body)]">{delta.text}</b> so với {previous.point.label}</span>
                  </p>
                )}
              </div>
            ) : <p className="text-xs text-muted">Chưa mốc nào đo được {metricLabel.toLocaleLowerCase('vi')}.</p>}
            <button
              type="button"
              aria-pressed={showTable}
              onClick={() => setShowTable(!showTable)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--eg-rule)] px-2.5 py-1.5 text-xs font-semibold text-[var(--eg-accent)] hover:bg-[var(--eg-accent-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--eg-focus)]"
            >
              {showTable ? <ChartColumn size={14} aria-hidden="true" /> : <Table2 size={14} aria-hidden="true" />}
              {showTable ? 'Xem biểu đồ' : 'Xem bảng số liệu'}
            </button>
          </div>

          {showTable ? (
            <div className="-mx-5 overflow-x-auto border-t border-[var(--eg-rule-soft)]">
              <table className="w-full min-w-[560px] text-left [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2 [&_tr>*:first-child]:pl-5 [&_tr>*:last-child]:pr-5" aria-label="Số liệu xu hướng theo kỳ">
                <thead className="border-b border-[var(--eg-rule)]">
                  <tr>{['Mốc', 'Buổi', 'Lời mời đã vào xem', 'Tỷ lệ vào xem', 'Câu hỏi AI', 'Câu hỏi/buổi'].map(label => <th key={label} scope="col" className={thClass}>{label}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-[var(--eg-rule-soft)]">
                  {points.map(point => (
                    <tr key={point.bucketStart}>
                      <th scope="row" className={`${tdClass} whitespace-nowrap font-semibold text-[var(--eg-ink)]`}>{point.label}</th>
                      <td className={`${tdClass} tabular-nums`}>{point.tourCount} <span className="text-xs text-muted">({point.completedCount} hoàn thành{point.endedEarlyCount > 0 ? `, ${point.endedEarlyCount} kết thúc sớm` : ''})</span></td>
                      <td className={`${tdClass} tabular-nums`}>{point.joinedRows}/{point.acceptedRows}</td>
                      <td className={`${tdClass} tabular-nums`}>{rate(point.joinRate)}</td>
                      <td className={`${tdClass} tabular-nums`}>{point.questions}</td>
                      <td className={`${tdClass} tabular-nums`}>{decimal(point.questionsPerTour)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <figure className="flex flex-1 flex-col" aria-label={`${metricLabel} qua ${points.length} mốc thời gian`}>
              <div className="relative mb-7 ml-10 min-h-52 flex-1" onMouseLeave={() => setActive(null)}>
                <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                  {ticks.map(tick => (
                    <div key={tick} className={`absolute inset-x-0 border-t ${tick === 0 ? 'border-[var(--eg-reference)]' : 'border-[var(--eg-rule-soft)]'}`} style={{ bottom: `${tick / top * 100}%` }}>
                      <span className="absolute right-full mr-2.5 -translate-y-1/2 text-[11px] text-muted tabular-nums">{tickText(tick)}</span>
                    </div>
                  ))}
                </div>
                <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  {segments.map(segment => (
                    <g key={segment[0].x}>
                      <path d={`M${segment[0].x},100 ${segment.map(dot => `L${dot.x},${dot.y}`).join(' ')} L${segment.at(-1)!.x},100 Z`} fill="var(--eg-series)" fillOpacity={0.1} />
                      <path d={segment.map((dot, i) => `${i ? 'L' : 'M'}${dot.x},${dot.y}`).join(' ')} fill="none" stroke="var(--eg-series)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                    </g>
                  ))}
                </svg>
                <ul className="absolute inset-0 flex items-stretch" aria-label={`Các mốc ${metricLabel.toLocaleLowerCase('vi')}`}>
                  {points.map((point, index) => {
                    const value = values[index]
                    const isLatest = latest?.index === index
                    return (
                      <li
                        key={point.bucketStart}
                        data-trend-hit=""
                        tabIndex={0}
                        aria-label={`${point.label}: ${metricLabel} ${format(value, metric)}. ${point.joinedRows}/${point.acceptedRows} lời mời đã vào xem, ${toursText(point)}, ${point.questions} câu hỏi AI.`}
                        onMouseEnter={() => setActive(index)}
                        onFocus={() => setActive(index)}
                        onBlur={() => setActive(null)}
                        className="group relative flex min-w-0 flex-1 cursor-default flex-col items-center justify-end rounded-md outline-none focus-visible:ring-2 focus-visible:ring-[var(--eg-focus)]"
                      >
                        {/* Crosshair: a hairline through the bucket under the pointer or focus. */}
                        <span aria-hidden="true" className={`absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[var(--eg-reference)] transition-opacity duration-150 ${active === index ? 'opacity-100' : 'opacity-0'}`} />
                        {value == null
                          ? <span aria-hidden="true" className="relative mb-1 text-[11px] text-muted">-</span>
                          : (
                            <span aria-hidden="true" className="absolute left-1/2 -translate-x-1/2 translate-y-1/2" style={{ bottom: `${Math.min(100, value / top * 100)}%` }}>
                              {isLatest && (
                                <span className="absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold text-[var(--eg-ink)] tabular-nums">{format(value, metric)}</span>
                              )}
                              <span className={`block rounded-full bg-[var(--eg-series)] ring-2 ring-[var(--eg-paper)] transition-[width,height] duration-150 ${active === index ? 'size-3' : 'size-2'}`} />
                            </span>
                          )}
                        {index % labelEvery === 0 && (
                          <span aria-hidden="true" className="absolute left-1/2 top-full mt-2 -translate-x-1/2 whitespace-nowrap text-[11px] text-muted tabular-nums">{axisLabel(point.label)}</span>
                        )}
                      </li>
                    )
                  })}
                </ul>
                {tooltip && active != null && (
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute top-1 z-10 w-60 rounded-lg border border-[var(--eg-rule)] bg-[var(--eg-paper)] p-3 text-xs shadow-lg"
                    style={(active + 0.5) / points.length > 0.6
                      ? { right: `${(1 - (active + 0.5) / points.length) * 100}%`, marginRight: 16 }
                      : { left: `${(active + 0.5) / points.length * 100}%`, marginLeft: 16 }}
                  >
                    <p className="mb-2 font-semibold text-[var(--eg-ink)]">{tooltip.label}</p>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[var(--eg-body)]">
                      {METRICS.map(item => (
                        <div key={item.value} className="contents">
                          <dt className={item.value === metric ? 'font-semibold text-[var(--eg-ink)]' : 'text-muted'}>{item.label}</dt>
                          <dd className="text-right tabular-nums">
                            <b className={item.value === metric ? 'font-semibold text-[var(--eg-ink)]' : 'font-medium'}>{format(valueOf(tooltip, item.value), item.value)}</b>
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <ul className="mt-2 space-y-0.5 border-t border-[var(--eg-rule-soft)] pt-2 text-[11px] text-muted">
                      <li>{tooltip.joinedRows}/{tooltip.acceptedRows} lời mời đã vào xem</li>
                      <li>{toursText(tooltip)}</li>
                      <li>{tooltip.questions} câu hỏi AI</li>
                    </ul>
                  </div>
                )}
              </div>
              {points.length === 1 && (
                <p className="text-[11.5px] text-muted">Cần từ 2 mốc thời gian trở lên để quan sát rõ xu hướng thay đổi.</p>
              )}
              {metric === 'joinRate' && values.some(value => value == null) && (
                <p className="text-[11.5px] text-muted">Mốc ghi dấu - là mốc không có lời mời nào được chấp nhận, nên chưa tính được tỷ lệ.</p>
              )}
            </figure>
          )}
        </div>
      )}
    </section>
  )
}
