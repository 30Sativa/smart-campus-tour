import { useState } from 'react'
import { AlertTriangle, ArrowUpRight, CheckCircle2, Clock, Flag, MapPin, Vote } from 'lucide-react'
import { Link } from 'react-router'
import { panelClass, PanelHead } from '../../../components/ui/ConsolePrimitives'
import { formatTime } from '../../../components/ui/date-time'
import { rowClass, tdClass, thClass } from '../../../components/ui/ui-classes'
import type { AudienceSegment, EngagementSignal, EngagementTourOutcome, TourTimelineEvent } from './engagement-api'
import {
  percent, ROW_TYPE_LABEL, SIGNAL, SIGNAL_TONE_CLASS, sortedAudience,
  timelineEventText, TOUR_OUTCOME_META, type ActionableInsightItem,
} from './engagement-labels'
import './tokens.css'

export function OutcomeBadge({ outcome }: { outcome: EngagementTourOutcome }) {
  const meta = TOUR_OUTCOME_META[outcome]
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${SIGNAL_TONE_CLASS[meta.tone]}`}>
      {meta.label}
    </span>
  )
}

export function SignalTags({ signals }: { signals: EngagementSignal[] }) {
  if (signals.length === 0) return <span className="text-muted">-</span>
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Nhận xét">
      {signals.map(signal => (
        <li
          key={signal}
          title={SIGNAL[signal].rule}
          className={`rounded-md border px-1.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap ${SIGNAL_TONE_CLASS[SIGNAL[signal].tone]}`}
        >
          {SIGNAL[signal].label}
        </li>
      ))}
    </ul>
  )
}

/**
 * Who took part, by invitation type. A shared-viewing row is one projector room, so its numbers say how many rooms
 * joined, not how many students watched there.
 */
export function AudiencePanel({ audience, votingEnabled = true }: { audience: AudienceSegment[]; votingEnabled?: boolean }) {
  return (
    <section className={`${panelClass} min-w-0`} aria-label="Ai tham gia tương tác">
      <PanelHead title="Ai tham gia tương tác" description="Theo loại lời mời. Một dòng phòng xem chung là một phòng chiếu chung, không phải số học sinh ngồi xem." />
      <div className="overflow-x-auto"><table className="w-full min-w-[400px] text-left [&_th]:px-3 [&_th]:py-2 [&_thead_th]:whitespace-normal [&_td]:whitespace-nowrap [&_td]:px-3 [&_td]:py-2" aria-label="Tham gia theo loại lời mời">
        <thead className="border-b border-[var(--eg-rule)]"><tr>
          {['Loại lời mời', 'Được mời', 'Đã vào xem', 'Đã bầu chọn', 'Câu hỏi AI'].map(label => <th key={label} scope="col" className={thClass}>{label}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-[var(--eg-rule-soft)]">
          {sortedAudience(audience).map(segment => (
            <tr key={segment.rowType} className={rowClass}>
              <th scope="row" className={`${tdClass} sticky left-0 bg-[var(--eg-paper)] whitespace-nowrap font-semibold text-[var(--eg-ink)]`}>{ROW_TYPE_LABEL[segment.rowType] ?? segment.rowType}</th>
              <td className={`${tdClass} tabular-nums`}>{segment.acceptedRows}</td>
              <td className={`${tdClass} tabular-nums`}>{segment.joinedRows} <span className="text-muted">({percent(segment.joinedRows, segment.acceptedRows)})</span></td>
              <td className={`${tdClass} tabular-nums`}>
                {votingEnabled
                  ? <>{segment.votedRows} <span className="text-muted">({percent(segment.votedRows, segment.joinedRows)})</span></>
                  : <span className="text-muted" title="Tuyến cố định không mở bầu chọn">-</span>}
              </td>
              <td className={`${tdClass} tabular-nums`}>{segment.questions}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  )
}

/**
 * Decision-making bridge from Workflow E back to Workflow A: explains why each POI signal fired,
 * recommends what to review, and links directly to POI Details, Narration, or Route/Dwell screens.
 * Never edits anything automatically; Staff decides and follows Workflow A rules.
 */
export function ActionableInsightsPanel({
  items,
  title = 'Gợi ý cải thiện tuyến',
  description = 'Ưu tiên xem lại trước Tour tiếp theo. Hệ thống chỉ gợi ý; Staff quyết định sửa theo quy trình duyệt (Workflow A).',
  emptyText = 'Chưa có điểm nào kích hoạt tín hiệu cần lưu ý trong phạm vi này.',
  initialLimit = 4,
}: {
  items: ActionableInsightItem[]
  title?: string
  description?: string
  emptyText?: string
  initialLimit?: number
}) {
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? items : items.slice(0, initialLimit)
  return (
    <section className={`${panelClass} min-w-0`} aria-label={title}>
      <PanelHead title={title} description={description} />
      {items.length === 0
        ? <p className="px-5 py-4 text-sm text-muted">{emptyText}</p>
        : <ul className="grid max-h-[26rem] content-start overflow-y-auto px-5 py-4" tabIndex={0} aria-label="Danh sách gợi ý">
          {visible.map(item => (
            <li key={`${item.poiId}-${item.signal}`} className="relative border-l border-[var(--eg-rule)] pb-3.5 pl-4 text-sm text-[var(--eg-body)] last:border-transparent last:pb-0">
              <span aria-hidden="true" className="absolute top-2 -left-[5px] size-[9px] rounded-full border-2 border-white bg-[var(--eg-accent)]" />
              <details>
                <summary className="cursor-pointer rounded py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--eg-focus)]">
                  <b className="mr-2 font-semibold text-[var(--eg-ink)]">{item.poi}</b>
                  <span className={`inline rounded-md border px-1.5 py-0.5 text-[11.5px] font-semibold ${SIGNAL_TONE_CLASS[SIGNAL[item.signal].tone]}`}>
                    {SIGNAL[item.signal].label}
                  </span>
                </summary>
                <div className="mt-2 space-y-1.5 pb-1">
                  <p className="text-xs font-medium text-[var(--eg-ink)]">{item.evidence}</p>
                  <p className="text-xs leading-5 text-[var(--eg-body)]">{item.advice}</p>
                  <p className="text-[11px] leading-4 text-muted">Ngưỡng tín hiệu: {item.rule}</p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {item.links.map(link => (
                      <Link
                        key={link.to}
                        to={link.to}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--eg-rule)] bg-[var(--eg-ground)] px-2.5 py-1 text-xs font-semibold text-[var(--eg-accent)] transition-colors hover:border-[var(--eg-accent)] hover:bg-[var(--eg-accent-soft)]"
                      >
                        {link.label}
                        <ArrowUpRight size={13} aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>}
      {items.length > initialLimit && (
        <div className="border-t border-[var(--eg-rule-soft)] px-5 py-2">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            className="w-full rounded-lg px-3 py-2 text-xs font-semibold text-[var(--eg-accent)] hover:bg-[var(--eg-accent-soft)] active:opacity-80 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eg-focus)]"
          >
            {expanded ? 'Thu gọn gợi ý' : `Xem tất cả ${items.length} gợi ý`}
          </button>
        </div>
      )}
    </section>
  )
}

function TimelineIcon({ category }: { category: TourTimelineEvent['category'] }) {
  switch (category) {
    case 'STOP':
      return <MapPin size={14} className="text-[#2563eb]" aria-hidden="true" />
    case 'VOTING':
      return <Vote size={14} className="text-[#1f6b49]" aria-hidden="true" />
    case 'INCIDENT':
      return <AlertTriangle size={14} className="text-[#8a5a00]" aria-hidden="true" />
    case 'RECOVERY':
      return <CheckCircle2 size={14} className="text-[#1f6b49]" aria-hidden="true" />
    default:
      return <Flag size={14} className="text-[#475569]" aria-hidden="true" />
  }
}

/**
 * Chronological Tour Timeline built strictly from real persisted TourEvents / TourStopVisits.
 * Never fabricates events when the system did not record them.
 */
export function TourTimelinePanel({ events }: { events: TourTimelineEvent[] }) {
  return (
    <section className={`${panelClass} min-w-0`} aria-label="Diễn biến Tour">
      <PanelHead title="Diễn biến Tour" description="Các mốc vận hành được hệ thống ghi nhận theo thời gian thực." />
      {events.length === 0
        ? <p className="px-5 py-4 text-sm text-muted">Chưa có sự kiện vận hành nào được ghi nhận cho buổi này.</p>
        : <ol className="max-h-[26rem] space-y-3 overflow-y-auto px-5 py-4" aria-label="Mốc thời gian vận hành">
          {events.map((event, index) => {
            const copy = timelineEventText(event)
            return (
              <li key={`${event.type}-${event.at}-${index}`} className="flex items-start gap-3 text-xs">
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border border-[var(--eg-rule)] bg-[var(--eg-ground)]">
                  <TimelineIcon category={event.category} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold text-[var(--eg-ink)]">{copy.title}</span>
                    <time className="inline-flex items-center gap-1 text-[11.5px] text-muted tabular-nums" dateTime={event.at}>
                      <Clock size={11} aria-hidden="true" />
                      {formatTime(event.at)}
                    </time>
                  </div>
                  {copy.detail && <p className="mt-0.5 text-xs leading-5 text-[var(--eg-body)]">{copy.detail}</p>}
                </div>
              </li>
            )
          })}
        </ol>}
    </section>
  )
}

export const PRIVACY_NOTE = 'Số liệu tổng hợp, không gắn với tên người xem. Câu hỏi AI chỉ được đếm, nội dung không được lưu (BR-42). Trường cá nhân tự động thay bằng giá trị trung tính sau 30 ngày.'
