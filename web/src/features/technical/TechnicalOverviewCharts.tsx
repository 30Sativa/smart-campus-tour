import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowRight, ChevronRight, CircleAlert, CircleCheck, Info } from 'lucide-react'
import type { StatusTone } from '../../components/ui/status-tone'
import type { TechnicalActionItem, TechnicalKpiSummary } from './api/diagnostics-api'
import type { PhysicalRobotOption } from './api/technical'
import { connectionStatusView } from './diagnostics-status'
import { actionItemDescription, readinessView } from './robot-readiness'
import { technicalInternalLink } from './technical-nav'
import { overviewDotClass, overviewSegmentClass } from './overview-palette'
import { TechPanelHead, techLineButtonClass, techPanelClass } from './TechnicalUi'

/**
 * The Technical overview's charts. Every figure is read from the one Dashboard
 * snapshot (and the robot list for readiness): the backend keeps no history, so
 * nothing here is a trend, and nothing is estimated.
 */

const TRACK = 'bg-[#f1f5f9]'

/** Connection states in the order the eye should meet them: working first, then what needs a look. */
const FLEET_PARTS = [
  { status: 'CONNECTED', count: 'connectedRobots' },
  { status: 'WRONG_MAP', count: 'wrongMapRobots' },
  { status: 'DISCONNECTED', count: 'disconnectedRobots' },
  { status: 'AWAITING_DATA', count: 'awaitingDataRobots' },
  { status: 'UNCONFIRMED', count: 'unconfirmedRobots' },
] as const

const READINESS_PARTS = ['READY', 'NOT_READY', 'NOT_SET_UP'] as const

/**
 * One card of the overview. `label` names what the card is about and never changes (it is the region's name);
 * `title` says what the figures mean right now, so the card reads as a finding rather than a heading. A `bare` card
 * draws no panel of its own, to share one with another card (`OverviewCardGroup`).
 */
export function OverviewCard({ label, title, note, action, className = '', bare = false, children }: { label: string; title: ReactNode; note?: ReactNode; action?: ReactNode; className?: string; bare?: boolean; children: ReactNode }) {
  return (
    <section className={`${bare ? '' : techPanelClass} flex flex-col ${className}`} aria-label={label}>
      <TechPanelHead title={title} description={note} action={action} />
      {children}
    </section>
  )
}

/** One panel holding several `bare` cards one under another, so the overview rail stays short. */
export function OverviewCardGroup({ children }: { children: ReactNode }) {
  return <div className={`${techPanelClass} divide-y divide-[#f1f5f9]`}>{children}</div>
}

/** A quiet link in a card head: "Giám sát", "Xem tất cả robot". */
export const cardLinkClass = 'inline-flex min-h-8 items-center gap-0.5 rounded-lg px-2.5 text-[13px] font-semibold text-[#285c7d] transition-colors duration-150 hover:bg-[#f1f8fe] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none'

type Part = { key: string; label: string; tone: StatusTone; count: number }

/**
 * One whole split into its states: a tall bar, each part its own block with its
 * count printed on it when it fits, and a legend naming every state (zeros too),
 * so colour never carries the meaning alone.
 */
function SegmentedBar({ title, parts, summary }: { title: string; parts: Part[]; summary: ReactNode }) {
  const total = parts.reduce((sum, part) => sum + part.count, 0)
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[13px] font-semibold text-[#2d3748]">{title}</h3>
        <p className="text-[12.5px] text-[#5b6b7f]">{summary}</p>
      </div>
      <div role="img" aria-label={parts.map(part => `${part.label}: ${part.count}`).join(', ')} className={`mt-1.5 flex h-5 gap-0.5 overflow-hidden rounded-md ${TRACK}`}>
        {parts.filter(part => part.count > 0).map(part => (
          <span key={part.key} title={`${part.label}: ${part.count}`} className={`grid min-w-0 place-items-center text-[11.5px] font-bold tabular-nums ${overviewSegmentClass[part.tone]}`} style={{ flexGrow: part.count, flexBasis: 0 }}>
            {part.count / total >= 0.12 ? part.count : ''}
          </span>
        ))}
      </div>
      <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
        {parts.map(part => (
          <li key={part.key} className="flex items-center gap-1.5 text-[12.5px] text-[#2d3748]">
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-sm ${overviewDotClass[part.tone]}`} />
            {part.label}
            <b className={`font-semibold tabular-nums ${part.count > 0 ? 'text-[#0f172a]' : 'text-muted'}`}>{part.count}</b>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** How many robots are connected, and how many the server says may run a Tour on their map. */
export function FleetBreakdown({ kpis, robots, bare }: { kpis: TechnicalKpiSummary; robots: PhysicalRobotOption[] | undefined; bare?: boolean }) {
  const connection: Part[] = FLEET_PARTS.map(part => ({ key: part.status, ...connectionStatusView(part.status), count: kpis[part.count] ?? 0 }))
  const readiness: Part[] = READINESS_PARTS.map(state => {
    const view = readinessView({ state, mapLabel: null })
    return { key: state, label: view.label, tone: view.tone, count: robots?.filter(robot => robot.readiness.state === state).length ?? 0 }
  })
  return (
    <OverviewCard bare={bare} label="Tình trạng robot" title={fleetTitle(kpis)} action={<Link to="/technical/monitoring" className={cardLinkClass}>Giám sát<ChevronRight size={14} aria-hidden="true" /></Link>}>
      <div className="flex flex-1 flex-col gap-3.5 px-[18px] pt-3 pb-3.5">
        <SegmentedBar title="Kết nối" parts={connection} summary={`Tổng ${kpis.totalRobots} robot`} />
        {robots
          ? <SegmentedBar title="Sẵn sàng chạy Tour" parts={readiness} summary={`Tổng ${robots.length} robot`} />
          : <p className="text-[12.5px] text-[#5b6b7f]">Đang tải mức sẵn sàng của robot…</p>}
        <dl className="mt-auto flex flex-wrap gap-x-6 gap-y-1 border-t border-[#f1f5f9] pt-2.5 text-[12.5px] text-[#5b6b7f]">
          <div className="flex gap-1.5"><dt>Chờ kiểm tra tại chỗ</dt><dd className="font-semibold text-[#0f172a] tabular-nums">{kpis.heldForInspectionCount}</dd></div>
          <div className="flex gap-1.5"><dt>Bản đồ hợp lệ</dt><dd className="font-semibold text-[#0f172a] tabular-nums">{kpis.activeMapVersionsCount}</dd></div>
        </dl>
      </div>
    </OverviewCard>
  )
}

function fleetTitle(kpis: TechnicalKpiSummary) {
  if (kpis.totalRobots === 0) return 'Chưa đăng ký robot nào'
  const off = kpis.totalRobots - kpis.connectedRobots
  return off === 0 ? `Cả ${kpis.totalRobots} robot đang trực tuyến` : `${off} trên ${kpis.totalRobots} robot chưa trực tuyến`
}

/** The queues in the order the work is done, each in a step of the one blue scale. */
const QUEUE_FILL = ['bg-[#2d719e]', 'bg-[#5b9dc9]', 'bg-[#9cc3de]', 'bg-[#cbd5e1]']

/**
 * The queues Technical works through, as one stacked bar (each queue its share of the whole) and a legend whose
 * every line opens the page that clears it. Order is fixed so a refresh never shuffles the lines under the pointer.
 */
export function WorkQueueChart({ kpis, bare }: { kpis: TechnicalKpiSummary; bare?: boolean }) {
  const rows = [
    { key: 'poi', label: 'POI chờ kiểm chứng', count: kpis.pendingPoiVerificationsCount, to: '/technical/pois' },
    { key: 'route', label: 'Tuyến chờ chạy thử', count: kpis.pendingRouteTestsCount, to: '/technical/route-tests' },
    ...(kpis.routeRerunsCount === undefined ? [] : [{ key: 'rerun', label: 'Tuyến cần chạy lại', count: kpis.routeRerunsCount, to: '/technical/route-tests' }]),
    { key: 'held', label: 'Robot chờ kiểm tra tại chỗ', count: kpis.heldForInspectionCount, to: '/technical/robots' },
  ].map((row, index) => ({ ...row, fill: QUEUE_FILL[index] }))
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  const largest = rows.reduce((top, row) => row.count > top.count ? row : top, rows[0])
  return (
    <OverviewCard bare={bare} label="Hàng chờ kỹ thuật" title={total === 0 ? 'Không còn việc trong hàng chờ' : `${total} việc trong hàng chờ`}
      note={total > 0 ? `Nhiều nhất: ${largest.label} (${largest.count})` : undefined}>
      <div aria-hidden="true" className={`mx-[18px] mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full ${TRACK}`}>
        {rows.filter(row => row.count > 0).map(row => <span key={row.key} className={`h-full ${row.fill}`} style={{ flexGrow: row.count, flexBasis: 0 }} />)}
      </div>
      <ul className="grid gap-0.5 px-2.5 pt-1.5 pb-2 sm:grid-cols-2">
        {rows.map(row => (
          <li key={row.key}>
            <Link to={row.to} aria-label={`${row.label}: ${row.count}`} title={`${row.label}: ${row.count}`}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-[#2d3748] transition-colors duration-150 hover:bg-[#fafcfe] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none">
              <span aria-hidden="true" className={`size-2 shrink-0 rounded-sm ${row.fill}`} />
              <span className="min-w-0 flex-1 truncate">{row.label}</span>
              <b className={`font-semibold tabular-nums ${row.count > 0 ? 'text-[#0f172a]' : 'text-[#94a3b8]'}`}>{row.count}</b>
            </Link>
          </li>
        ))}
      </ul>
    </OverviewCard>
  )
}

/** Calm and waiting read in the soft blue; only a fault turns the callout red. */
/** The arrow on an "open" link slides 2px toward where it leads while the pointer is on it. */
export const arrowNudge = 'transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0'

const SUMMARY_TONE = {
  danger: { box: 'border-[#f5c8c2] bg-[#fff4f2]', icon: 'text-[#b23e31] ring-[#f5c8c2]', Icon: CircleAlert },
  warn: { box: 'border-[#d9e9f5] bg-[#f1f8fe]', icon: 'text-[#2d719e] ring-[#d9e9f5]', Icon: Info },
  ok: { box: 'border-[#d9e9f5] bg-[#f1f8fe]', icon: 'text-[#2d719e] ring-[#d9e9f5]', Icon: CircleCheck },
} as const

/**
 * The one sentence the page opens on: is anything wrong, and what to open first.
 * `items` arrive most severe first. Not drawn over figures that failed to refresh,
 * so "all clear" is never said about an old snapshot.
 */
export function HealthSummary({ items, kpis, robots }: { items: TechnicalActionItem[]; kpis: TechnicalKpiSummary; robots: PhysicalRobotOption[] | undefined }) {
  const danger = items.filter(item => item.severity === 'DANGER')
  const first = items[0]
  const tone = danger.length > 0 ? 'danger' : items.length > 0 ? 'warn' : 'ok'
  const { box, icon, Icon } = SUMMARY_TONE[tone]
  const title = danger.length === 1 ? `Việc nghiêm trọng: ${danger[0].title}`
    : danger.length > 1 ? `${danger.length} việc nghiêm trọng cần xử lý`
      : items.length > 0 ? `Không có sự cố nghiêm trọng, còn ${items.length} việc đang chờ`
        : 'Mọi thứ ổn, không có việc kỹ thuật cần xử lý'
  const detail = first
    ? (danger.length > 1 || (danger.length === 0 && items.length > 1) ? `Việc đầu tiên: ${first.title}. ` : '') + actionItemDescription(first, robots)
    : kpis.totalRobots === 0 ? 'Chưa có robot đang sử dụng.' : `${kpis.connectedRobots}/${kpis.totalRobots} robot trực tuyến.`
  const to = first ? technicalInternalLink(first.linkUrl) : null
  return (
    <section aria-label="Tóm tắt tình trạng" className={`flex flex-col gap-3.5 rounded-[15px] border px-[18px] py-3.5 sm:flex-row sm:items-center ${box}`}>
      <span aria-hidden="true" className={`hidden size-[34px] shrink-0 place-items-center rounded-[10px] bg-white ring-1 sm:grid ${icon}`}><Icon size={18} /></span>
      <div className="min-w-0 flex-1">
        <h2 className="text-[14.5px] leading-snug font-bold text-[#0f172a]">{title}</h2>
        <p className="mt-0.5 text-[13px] text-[#5b6b7f]">{detail}</p>
      </div>
      {to && (
        <Link to={to} className={`${techLineButtonClass} group min-h-10 shrink-0 self-start rounded-xl px-4 text-[14px] sm:self-auto`}>
          {danger.length > 0 ? 'Xử lý ngay' : 'Mở việc đầu tiên'}<ArrowRight size={14} strokeWidth={2.2} aria-hidden="true" className={arrowNudge} />
        </Link>
      )}
    </section>
  )
}
