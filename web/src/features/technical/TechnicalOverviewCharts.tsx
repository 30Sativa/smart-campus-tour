import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { panelClass } from '../../components/ui/ConsolePrimitives'
import { dotClass, type StatusTone } from '../../components/ui/status-tone'
import type { TechnicalKpiSummary, TechnicalRobotSummary } from './api/diagnostics-api'
import type { PhysicalRobotOption } from './api/technical'
import { connectionStatusView, reading, sourceState, sourceStateView } from './diagnostics-status'
import { readinessView } from './robot-readiness'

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

function ChartCard({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className={`${panelClass} flex min-w-0 flex-col`} aria-label={title}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 pt-4">
        <h2 className="text-[15px] font-semibold text-[#0f172a]">{title}</h2>
        {note && <p className="text-xs text-[#64748b] sm:ml-auto">{note}</p>}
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
    <ChartCard title="Tình trạng robot" note={<Link to="/technical/monitoring" className="font-semibold text-[#2d719e] hover:underline">Giám sát</Link>}>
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
    </ChartCard>
  )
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
  return (
    <ChartCard title="Hàng chờ kỹ thuật" note={total === 0 ? 'Không còn việc trong hàng chờ' : `${total} việc trong hàng chờ`}>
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
    </ChartCard>
  )
}

const LOW_BATTERY = 20
const HIGH_CPU = 85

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
  return (
    <ChartCard title="Pin và CPU Mini PC" note={`Pin dưới ${LOW_BATTERY}% hoặc CPU trên ${HIGH_CPU}% được đánh dấu`}>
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
                  <Meter name="Pin" percent={battery} state={sync} staleFigure alert={battery !== null && battery < LOW_BATTERY ? 'Pin yếu' : undefined} />
                  <Meter name="CPU" percent={cpu} state={diagnostics} alert={cpu !== null && cpu > HIGH_CPU ? 'Tải cao' : undefined}
                    detail={robot.cpuTemperatureCelsius !== null && diagnostics === 'LIVE' ? reading(robot.cpuTemperatureCelsius, ' °C') : undefined} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </ChartCard>
  )
}
