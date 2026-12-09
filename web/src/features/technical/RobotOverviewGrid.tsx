import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { buttonClass } from '../../components/ui/ui-classes'
import type { TechnicalRobotSummary } from './api/diagnostics-api'
import type { PhysicalRobotOption } from './api/technical'
import { connectionStatusView, reading, sourceState, sourceStateView } from './diagnostics-status'
import { readyButNotDriving } from './robot-readiness'
import { ReadinessBadge } from './ReadinessBadge'
import { setupText, wrongMapText } from './technical-format'
import { LiveDot, ToneBadge } from './TechnicalUi'
import { OverviewCard, cardLinkClass } from './TechnicalOverviewCharts'
import { OVERVIEW_BAR, overviewBorderClass, overviewDotClass, overviewTextClass } from './overview-palette'

/**
 * The robots of the Technical overview, one short card each: readiness, connection and map, battery and Mini PC load.
 * Every figure comes from the one Dashboard snapshot, so nothing is a trend, and only a current report is drawn in
 * colour or raises a flag.
 */

export const LOW_BATTERY = 20
export const HIGH_CPU = 85
/** Only a current report raises a flag: an old low battery or an old high load is not news about now. */
const lowBattery = (robot: TechnicalRobotSummary) => robot.syncFresh && robot.batteryPercent !== null && robot.batteryPercent < LOW_BATTERY
const highCpu = (robot: TechnicalRobotSummary) => robot.diagnosticsFresh && robot.hasDiagnostics && robot.cpuPercent !== null && robot.cpuPercent > HIGH_CPU

type Attention = 'danger' | 'warn' | null

/** A robot the server cannot reach, or that runs the wrong map, comes first in the eye; a weak reading or a missing setup next. */
function attentionOf(robot: TechnicalRobotSummary, readiness: PhysicalRobotOption['readiness'] | undefined): Attention {
  if (robot.connectionStatus === 'DISCONNECTED' || robot.connectionStatus === 'WRONG_MAP') return 'danger'
  if (robot.needsInspection || robot.contextMismatch || lowBattery(robot) || highCpu(robot) || (readiness && readiness.state !== 'READY')) return 'warn'
  return null
}

/**
 * One ratio against 100% on one line: the name, a thin bar, the figure, and a word when it needs a look. A reading
 * that is not current says so instead; only battery keeps its last figure (grey, marked old), so an old CPU load
 * never reads as now.
 */
function Meter({ name, percent, state, alert, detail, staleFigure = false }: { name: string; percent: number | null; state: 'LIVE' | 'STALE' | 'UNAVAILABLE'; alert?: string; detail?: string; staleFigure?: boolean }) {
  const row = 'grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-2.5 text-[12.5px]'
  if (state === 'UNAVAILABLE' || percent === null || (state === 'STALE' && !staleFigure)) {
    const text = state === 'LIVE' ? reading(null, '%') : sourceStateView[state].label
    return <div className={row}><span className="text-[#5b6b7f]">{name}</span><span aria-hidden="true" className="h-1.5 rounded-full bg-[#f1f5f9]" /><span className="text-[#5b6b7f]">{text}</span></div>
  }
  const stale = state === 'STALE'
  const value = Math.max(0, Math.min(100, percent))
  const fill = stale ? overviewDotClass.muted : alert ? overviewDotClass.warn : OVERVIEW_BAR
  return (
    <div className={row} title={`${name}: ${value.toFixed(0)}%${stale ? ' (dữ liệu cũ)' : ''}`}>
      <span className="text-[#5b6b7f]">{name}</span>
      <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[#f1f5f9]">
        <span className={`block h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${fill}`} style={{ width: `${value}%` }} />
      </span>
      <span className="flex items-baseline gap-1.5 whitespace-nowrap">
        {alert && !stale && <span className={`font-semibold ${overviewTextClass.warn}`}>{alert}</span>}
        {stale && <span className="text-[#5b6b7f]">cũ</span>}
        {detail && <span className="text-[#5b6b7f]">{detail}</span>}
        <b className={`font-semibold tabular-nums ${stale ? 'text-[#5b6b7f]' : 'text-[#0f172a]'}`}>{value.toFixed(0)}%</b>
      </span>
    </div>
  )
}

/** The map by name, as one part of the connection line, with its MapKey kept small for the MiniPC. */
function MapText({ robot, label }: { robot: TechnicalRobotSummary; label: string | null }) {
  if (!robot.assignedMapKey) return <span className="text-[#5b6b7f]">chưa gán bản đồ</span>
  if (!label) return <span className="truncate font-mono text-[11.5px]">{robot.assignedMapKey}</span>
  return (
    <>
      <span className="min-w-0 truncate" title={`MapKey ${robot.assignedMapKey}`}>{label}</span>
      {/* The key shows only on a wide screen; the map name always keeps its room and the key stays in its tooltip. */}
      <span className="hidden min-w-0 shrink-[100] truncate font-mono text-[11px] text-[#94a3b8] 2xl:inline">{robot.assignedMapKey}</span>
    </>
  )
}

/**
 * One robot, kept short: name and readiness, one line for the connection and the map, the two meters, and only the
 * warnings that apply. A robot the server calls not set up gets the way to its setup.
 */
function RobotCard({ robot, readiness, mapLabel }: { robot: TechnicalRobotSummary; readiness: PhysicalRobotOption['readiness'] | undefined; mapLabel: string | null }) {
  const connection = connectionStatusView(robot.connectionStatus)
  const sync = sourceState(robot.lastSeenAt !== null, robot.syncFresh)
  const diagnostics = sourceState(robot.hasDiagnostics, robot.diagnosticsFresh)
  const attention = attentionOf(robot, readiness)
  const notes: ReactNode[] = []
  if (readyButNotDriving(readiness, robot)) notes.push(setupText.readyNotDriving)
  if (robot.connectionStatus === 'WRONG_MAP' && robot.lastRejectedReport) notes.push(wrongMapText(robot.lastRejectedReport, robot.assignedMapKey))
  if (robot.contextMismatch) notes.push(readiness?.reason ?? 'Khác bản đồ kiểm tra triển khai gần nhất')
  const live = robot.connectionStatus === 'CONNECTED' && robot.syncFresh
  return (
    <li aria-label={`Robot ${robot.robotCode}`} className={`grid min-w-0 content-start gap-2.5 rounded-[13px] border bg-white px-4 py-3.5 ${overviewBorderClass[attention ?? 'none']}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-[14px] font-semibold text-[#0f172a]">{robot.displayName ?? robot.robotCode}</span>
          {robot.displayName && <span className="shrink-0 font-mono text-[11.5px] text-[#5b6b7f]">{robot.robotCode}</span>}
        </p>
        {readiness && <span className="shrink-0"><ReadinessBadge readiness={readiness} mapText="" /></span>}
      </div>
      <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-[#2d3748]">
        <LiveDot live={live} />
        <span className={`shrink-0 font-semibold ${connection.tone === 'danger' ? 'text-[#b23e31]' : ''}`}>{connection.label}</span>
        <span aria-hidden="true" className="text-[#94a3b8]">·</span>
        <MapText robot={robot} label={mapLabel} />
      </p>
      {notes.map((note, index) => <p key={index} className={`text-[11.5px] ${overviewTextClass.warn}`}>{note}</p>)}
      {robot.needsInspection && <p><ToneBadge tone="warn">Chờ kiểm tra tại chỗ</ToneBadge></p>}
      <div className="grid gap-1.5">
        <Meter name="Pin" percent={robot.batteryPercent} state={sync} staleFigure alert={lowBattery(robot) ? 'Pin yếu' : undefined} />
        <Meter name="CPU" percent={robot.cpuPercent} state={diagnostics} alert={highCpu(robot) ? 'Tải cao' : undefined}
          detail={robot.cpuTemperatureCelsius !== null && diagnostics === 'LIVE' ? reading(robot.cpuTemperatureCelsius, ' °C') : undefined} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {readiness?.state === 'NOT_SET_UP' && (
          <Link to={`/technical/robots?robot=${encodeURIComponent(robot.id)}`} className={`${buttonClass('secondary', 'sm')} mr-auto`}>Mở thiết lập</Link>
        )}
        <Link to={`/technical/monitoring?robot=${encodeURIComponent(robot.robotCode)}`} aria-label={`Giám sát ${robot.robotCode}`} className={cardLinkClass}>
          Giám sát<ChevronRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </li>
  )
}

function gridTitle(count: number, attention: number) {
  if (count === 0) return 'Chưa có robot để giám sát'
  return attention === 0 ? `Cả ${count} robot không có gì cần chú ý` : `${attention} trên ${count} robot cần chú ý`
}

/**
 * Every robot in use, as cards in the server's order so a refresh never shuffles them under the pointer.
 * `physical` is the robot list, which carries the server readiness; it may still be loading.
 */
export function RobotOverviewGrid({ robots, physical, mapLabelOf, empty }: {
  robots: TechnicalRobotSummary[]
  physical: PhysicalRobotOption[] | undefined
  mapLabelOf: (mapKey: string | null) => string | null
  empty?: ReactNode
}) {
  const readinessOf = (robot: TechnicalRobotSummary) => physical?.find(item => item.id === robot.id)?.readiness
  const attention = robots.filter(robot => attentionOf(robot, readinessOf(robot)) !== null).length
  return (
    <OverviewCard label="Robot và Mini PC" title={gridTitle(robots.length, attention)}
      note={robots.length > 0 ? `Pin dưới ${LOW_BATTERY}% hoặc CPU trên ${HIGH_CPU}% được đánh dấu` : undefined}
      action={robots.length > 0 ? <Link to="/technical/robots" className={cardLinkClass}>Xem tất cả robot</Link> : undefined}>
      {robots.length === 0 ? empty : (
        <ul className="grid gap-3 px-[18px] py-4 sm:grid-cols-2">
          {robots.map(robot => <RobotCard key={robot.id} robot={robot} readiness={readinessOf(robot)} mapLabel={mapLabelOf(robot.assignedMapKey)} />)}
        </ul>
      )}
    </OverviewCard>
  )
}
