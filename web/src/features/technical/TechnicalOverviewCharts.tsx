import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronRight, CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react'
import { panelClass } from '../../components/ui/ConsolePrimitives'
import { dotClass, type StatusTone } from '../../components/ui/status-tone'
import type { TechnicalActionItem, TechnicalKpiSummary, TechnicalRobotSummary } from './api/diagnostics-api'
import type { PhysicalRobotOption } from './api/technical'
import { connectionStatusView, reading, sourceState, sourceStateView } from './diagnostics-status'
import { actionItemDescription, readinessView } from './robot-readiness'
import { technicalInternalLink } from './technical-nav'

/**
 * The Technical overview's charts. Every figure is read from the one Dashboard
 * snapshot (and the robot list for readiness): the backend keeps no history, so
 * nothing here is a trend, and nothing is estimated.
 */

const BAR = 'bg-[#2d719e]'
const TRACK = 'bg-[#eef1f4]'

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
 * `title` says what the figures mean right now, so the card reads as a finding rather than a heading.
 */
export function OverviewCard({ label, title, note, className = '', children }: { label: string; title: ReactNode; note?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`${panelClass} flex min-w-0 flex-col ${className}`} aria-label={label}>
      <div className="flex flex-wrap items-end gap-x-3 gap-y-0.5 px-4 pt-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#64748b]">{label}</p>
          <h2 className="mt-0.5 text-[15px] leading-snug font-semibold text-[#0f172a]">{title}</h2>
        </div>
        {note && <div className="text-xs text-[#64748b] sm:ml-auto">{note}</div>}
      </div>
      {children}
    </section>
  )
}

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
        <h3 className="text-[13px] font-semibold text-[#334155]">{title}</h3>
        <p className="text-xs text-[#64748b]">{summary}</p>
      </div>
      <div role="img" aria-label={parts.map(part => `${part.label}: ${part.count}`).join(', ')} className={`mt-2 flex h-7 gap-0.5 overflow-hidden rounded-md ${TRACK}`}>
        {parts.filter(part => part.count > 0).map(part => (
          <span key={part.key} title={`${part.label}: ${part.count}`} className={`grid min-w-0 place-items-center text-[11.5px] font-bold text-white tabular-nums ${dotClass[part.tone]}`} style={{ flexGrow: part.count, flexBasis: 0 }}>
            {part.count / total >= 0.12 ? part.count : ''}
          </span>
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {parts.map(part => (
          <li key={part.key} className="flex items-center gap-1.5 text-xs text-[#475569]">
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-sm ${dotClass[part.tone]}`} />
            {part.label}
            <b className={`font-semibold tabular-nums ${part.count > 0 ? 'text-[#0f172a]' : 'text-muted'}`}>{part.count}</b>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** How many robots are connected, and how many the server says may run a Tour on their map. */
export function FleetBreakdown({ kpis, robots }: { kpis: TechnicalKpiSummary; robots: PhysicalRobotOption[] | undefined }) {
  const connection: Part[] = FLEET_PARTS.map(part => ({ key: part.status, ...connectionStatusView(part.status), count: kpis[part.count] ?? 0 }))
  const readiness: Part[] = READINESS_PARTS.map(state => {
    const view = readinessView({ state, mapLabel: null })
    return { key: state, label: view.label, tone: view.tone, count: robots?.filter(robot => robot.readiness.state === state).length ?? 0 }
  })
  return (
    <OverviewCard label="Tình trạng robot" title={fleetTitle(kpis)} note={<Link to="/technical/monitoring" className="font-semibold text-[#2d719e] hover:underline">Giám sát</Link>}>
      <div className="flex flex-1 flex-col gap-5 px-4 pt-3 pb-4">
        <SegmentedBar title="Kết nối" parts={connection} summary={`Tổng ${kpis.totalRobots} robot`} />
        {robots
          ? <SegmentedBar title="Sẵn sàng chạy Tour" parts={readiness} summary={`Tổng ${robots.length} robot`} />
          : <p className="text-xs text-[#64748b]">Đang tải mức sẵn sàng của robot…</p>}
        <dl className="mt-auto flex flex-wrap gap-x-6 gap-y-1 border-t border-[#eef1f4] pt-3 text-[12.5px] text-[#64748b]">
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

/**
 * The queues Technical works through, as bars on one baseline in the order the
 * work is done. Each row opens its page. Order is fixed so a refresh never
 * shuffles the rows under the pointer.
 */
export function WorkQueueChart({ kpis }: { kpis: TechnicalKpiSummary }) {
  const rows = [
    { key: 'poi', label: 'POI chờ kiểm chứng', count: kpis.pendingPoiVerificationsCount, to: '/technical/pois' },
    { key: 'route', label: 'Tuyến chờ chạy thử', count: kpis.pendingRouteTestsCount, to: '/technical/route-tests' },
    ...(kpis.routeRerunsCount === undefined ? [] : [{ key: 'rerun', label: 'Tuyến cần chạy lại', count: kpis.routeRerunsCount, to: '/technical/route-tests' }]),
    { key: 'held', label: 'Robot chờ kiểm tra tại chỗ', count: kpis.heldForInspectionCount, to: '/technical/robots' },
  ]
  const max = Math.max(1, ...rows.map(row => row.count))
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  const largest = rows.reduce((top, row) => row.count > top.count ? row : top, rows[0])
  return (
    <OverviewCard label="Hàng chờ kỹ thuật" title={total === 0 ? 'Không còn việc trong hàng chờ' : `${total} việc trong hàng chờ`}
      note={total > 0 ? `Nhiều nhất: ${largest.label} (${largest.count})` : undefined}>
      <ul className="flex flex-1 flex-col justify-center gap-1 px-2 pt-2 pb-3">
        {rows.map(row => (
          <li key={row.key}>
            <Link to={row.to} aria-label={`${row.label}: ${row.count}`} title={`${row.label}: ${row.count}`}
              className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-lg px-2 py-3 transition-colors hover:bg-[#f8fafc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] sm:grid-cols-[11rem_minmax(0,1fr)_2.5rem]">
              <span className="truncate text-[12.5px] text-[#334155] group-hover:text-[#0f172a]">{row.label}</span>
              <span aria-hidden="true" className={`col-span-2 row-start-2 h-2.5 overflow-hidden rounded-full sm:col-span-1 sm:row-start-auto ${TRACK}`}>
                {row.count > 0 && <span className={`block h-full rounded-full ${BAR}`} style={{ width: `${(row.count / max) * 100}%` }} />}
              </span>
              <b className={`col-start-2 row-start-1 text-right text-[13px] font-semibold tabular-nums sm:col-start-auto sm:row-start-auto ${row.count > 0 ? 'text-[#0f172a]' : 'text-muted'}`}>{row.count}</b>
            </Link>
          </li>
        ))}
      </ul>
    </OverviewCard>
  )
}

const LOW_BATTERY = 20
const HIGH_CPU = 85
/** Only a current report raises a flag: an old low battery or an old high load is not news about now. */
const lowBattery = (robot: TechnicalRobotSummary) => robot.syncFresh && robot.batteryPercent !== null && robot.batteryPercent < LOW_BATTERY
const highCpu = (robot: TechnicalRobotSummary) => robot.diagnosticsFresh && robot.hasDiagnostics && robot.cpuPercent !== null && robot.cpuPercent > HIGH_CPU

/**
 * One ratio against 100%: a bar, its figure, and a word when it needs a look. A reading that is not current says
 * so instead; only battery keeps its last figure (grey, marked old), as in the table, so an old CPU load never reads as now.
 */
function Meter({ name, percent, state, alert, detail, staleFigure = false }: { name: string; percent: number | null; state: 'LIVE' | 'STALE' | 'UNAVAILABLE'; alert?: string; detail?: string; staleFigure?: boolean }) {
  if (state === 'UNAVAILABLE' || percent === null || (state === 'STALE' && !staleFigure)) {
    const text = state === 'LIVE' ? reading(null, '%') : sourceStateView[state].label
    return <div className="text-xs text-[#64748b]"><span className="text-[#475569]">{name}</span> · {text}</div>
  }
  const stale = state === 'STALE'
  const value = Math.max(0, Math.min(100, percent))
  const fill = stale ? dotClass.muted : alert ? dotClass.warn : BAR
  return (
    <div title={`${name}: ${value.toFixed(0)}%${stale ? ' (dữ liệu cũ)' : ''}`}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="truncate text-[#475569]">{name}{detail && <span className="text-[#64748b]"> · {detail}</span>}</span>
        <span className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap">
          {alert && !stale && <span className="font-semibold text-[#8a5a06]">{alert}</span>}
          {stale && <span className="text-[#64748b]">cũ</span>}
          <b className={`text-[13px] font-semibold tabular-nums ${stale ? 'text-[#64748b]' : 'text-[#0f172a]'}`}>{value.toFixed(0)}%</b>
        </span>
      </div>
      <div aria-hidden="true" className={`mt-1 h-2 overflow-hidden rounded-full ${TRACK}`}>
        <span className={`block h-full rounded-full ${fill}`} style={{ width: `${value}%` }} />
      </div>
    </div>
  )
}

/** Battery and Mini PC CPU per robot, each against 100%. Only a current report is drawn in colour or raises a flag. */
export function RobotResourceChart({ robots }: { robots: TechnicalRobotSummary[] }) {
  const flagged = robots.filter(robot => lowBattery(robot) || highCpu(robot)).length
  const title = robots.length === 0 ? 'Chưa có số liệu pin và CPU' : flagged === 0 ? 'Không robot nào pin yếu hay CPU tải cao' : `${flagged} robot pin yếu hoặc CPU tải cao`
  return (
    <OverviewCard label="Pin và CPU Mini PC" title={title} note={`Pin dưới ${LOW_BATTERY}% hoặc CPU trên ${HIGH_CPU}% được đánh dấu`}>
      {robots.length === 0 ? (
        <p className="px-4 py-6 text-[13px] text-[#64748b]">Chưa có robot đang sử dụng.</p>
      ) : (
        <ul className="divide-y divide-[#eef1f4] px-4 pt-1 pb-2">
          {robots.map(robot => {
            const sync = sourceState(robot.lastSeenAt !== null, robot.syncFresh)
            const diagnostics = sourceState(robot.hasDiagnostics, robot.diagnosticsFresh)
            const battery = robot.batteryPercent
            const cpu = robot.cpuPercent
            return (
              <li key={robot.id} aria-label={`Robot ${robot.robotCode}`} className="py-3">
                <p className="flex min-w-0 items-baseline gap-2">
                  <span className="truncate text-[13px] font-semibold text-[#0f172a]">{robot.displayName ?? robot.robotCode}</span>
                  {robot.displayName && <span className="shrink-0 font-mono text-[11px] text-[#64748b]">{robot.robotCode}</span>}
                </p>
                <div className="mt-1.5 grid grid-cols-2 gap-4">
                  <Meter name="Pin" percent={battery} state={sync} staleFigure alert={lowBattery(robot) ? 'Pin yếu' : undefined} />
                  <Meter name="CPU" percent={cpu} state={diagnostics} alert={highCpu(robot) ? 'Tải cao' : undefined}
                    detail={robot.cpuTemperatureCelsius !== null && diagnostics === 'LIVE' ? reading(robot.cpuTemperatureCelsius, ' °C') : undefined} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </OverviewCard>
  )
}

const SUMMARY_TONE = {
  danger: { box: 'border-[#f3c9c4] bg-[#fdf3f2]', icon: 'text-[#b23e31]', Icon: CircleAlert },
  warn: { box: 'border-[#f1dcae] bg-[#fdf8ec]', icon: 'text-[#a16207]', Icon: TriangleAlert },
  ok: { box: 'border-[#cfe7dc] bg-[#f3faf6]', icon: 'text-[#2f8f6b]', Icon: CircleCheck },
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
    <section aria-label="Tóm tắt tình trạng" className={`flex flex-col gap-3 rounded-xl border px-4 py-3.5 sm:flex-row sm:items-center ${box}`}>
      <Icon size={22} className={`hidden shrink-0 sm:block ${icon}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <h2 className="text-base leading-snug font-semibold text-[#0f172a]">{title}</h2>
        <p className="mt-0.5 text-[12.5px] text-[#475569]">{detail}</p>
      </div>
      {to && (
        <Link to={to} className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 self-start rounded-lg border border-[#cbd5e1] bg-white px-3 text-[13px] font-semibold text-[#0f172a] transition-colors hover:bg-[#f8fafc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] sm:self-auto">
          {danger.length > 0 ? 'Xử lý ngay' : 'Mở việc đầu tiên'}<ChevronRight size={15} aria-hidden="true" />
        </Link>
      )}
    </section>
  )
}
