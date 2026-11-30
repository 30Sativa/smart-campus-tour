import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { dotClass } from '../../components/ui/status-tone'
import { formatDateTime } from '../../components/ui/date-time'
import type { TechnicalRobotSummary } from './api/diagnostics-api'
import type { PhysicalRobotOption } from './api/technical'
import { connectionStatusView, reading, sensorStatusView, sourceState, sourceStateView } from './diagnostics-status'
import { readyButNotDriving } from './robot-readiness'
import { ReadinessBadge } from './ReadinessBadge'
import { setupText, wrongMapText } from './technical-format'
import { ToneBadge } from './TechnicalUi'
import { OverviewCard } from './TechnicalOverviewCharts'
import { OVERVIEW_BAR, overviewBorderClass, overviewDotClass, overviewLinkClass, overviewTextClass } from './overview-palette'

/**
 * The robots of the Technical overview, one card each: connection and readiness, the map, battery and Mini PC load.
 * Every figure comes from the one Dashboard snapshot, so nothing is a trend, and only a current report is drawn in
 * colour or raises a flag.
 */

export const LOW_BATTERY = 20
export const HIGH_CPU = 85
/** Only a current report raises a flag: an old low battery or an old high load is not news about now. */
const lowBattery = (robot: TechnicalRobotSummary) => robot.syncFresh && robot.batteryPercent !== null && robot.batteryPercent < LOW_BATTERY
const highCpu = (robot: TechnicalRobotSummary) => robot.diagnosticsFresh && robot.hasDiagnostics && robot.cpuPercent !== null && robot.cpuPercent > HIGH_CPU

type Attention = 'danger' | 'warn' | null
const BORDER: Record<'danger' | 'warn' | 'none', string> = { danger: 'border-[#f3c9c4]', warn: 'border-[#f1dcae]', none: 'border-[#e2e8f0]' }

/** A robot the server cannot reach, or that runs the wrong map, comes first in the eye; a weak reading or a missing setup next. */
function attentionOf(robot: TechnicalRobotSummary, readiness: PhysicalRobotOption['readiness'] | undefined): Attention {
  if (robot.connectionStatus === 'DISCONNECTED' || robot.connectionStatus === 'WRONG_MAP') return 'danger'
  if (robot.needsInspection || robot.contextMismatch || lowBattery(robot) || highCpu(robot) || (readiness && readiness.state !== 'READY')) return 'warn'
  return null
}

/**
 * One ratio against 100%: a bar, its figure, and a word when it needs a look. A reading that is not current says
 * so instead; only battery keeps its last figure (grey, marked old), so an old CPU load never reads as now.
 */
function Meter({ name, percent, state, alert, detail, staleFigure = false }: { name: string; percent: number | null; state: 'LIVE' | 'STALE' | 'UNAVAILABLE'; alert?: string; detail?: string; staleFigure?: boolean }) {
  if (state === 'UNAVAILABLE' || percent === null || (state === 'STALE' && !staleFigure)) {
    const text = state === 'LIVE' ? reading(null, '%') : sourceStateView[state].label
    return <div className="text-xs text-[#64748b]"><span className="text-[#475569]">{name}</span> · <span>{text}</span></div>
  }
  const stale = state === 'STALE'
  const value = Math.max(0, Math.min(100, percent))
  const fill = stale ? dotClass.muted : alert ? dotClass.warn : 'bg-[#2d719e]'
  const fill = stale ? overviewDotClass.muted : alert ? overviewDotClass.warn : OVERVIEW_BAR
  return (
    <div title={`${name}: ${value.toFixed(0)}%${stale ? ' (dữ liệu cũ)' : ''}`}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="truncate text-[#475569]">{name}{detail && <span className="text-[#64748b]"> · {detail}</span>}</span>
        <span className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap">
          {alert && !stale && <span className="font-semibold text-[#8a5a06]">{alert}</span>}
          {alert && !stale && <span className={`font-semibold ${overviewTextClass.warn}`}>{alert}</span>}
          {stale && <span className="text-[#64748b]">cũ</span>}
          <b className={`text-[13px] font-semibold tabular-nums ${stale ? 'text-[#64748b]' : 'text-[#0f172a]'}`}>{value.toFixed(0)}%</b>
        </span>
      </div>
      <div aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded-full bg-[#eef1f4]">
        <span className={`block h-full rounded-full ${fill}`} style={{ width: `${value}%` }} />
      </div>
    </div>
  )
}

/** The map by name, its MapKey kept small for the MiniPC, and what is wrong with it in the server's words. */
function MapFacts({ robot, readiness, label }: { robot: TechnicalRobotSummary; readiness: PhysicalRobotOption['readiness'] | undefined; label: string | null }) {
  return (
    <div className="min-w-0 text-[12.5px] text-[#334155]">
      {!robot.assignedMapKey ? <span>Chưa gán bản đồ</span>
        : label ? <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5"><span title={`MapKey ${robot.assignedMapKey}`}>{label}</span><span className="truncate font-mono text-[11px] text-[#94a3b8]">{robot.assignedMapKey}</span></p>
          : <span className="font-mono">{robot.assignedMapKey}</span>}
      {robot.contextMismatch && <p className="mt-0.5 text-[11.5px] text-amber-800">{readiness?.reason ?? 'Khác bản đồ kiểm tra triển khai gần nhất'}</p>}
      {robot.contextMismatch && <p className={`mt-0.5 text-[11.5px] ${overviewTextClass.warn}`}>{readiness?.reason ?? 'Khác bản đồ kiểm tra triển khai gần nhất'}</p>}
      {robot.needsInspection && <p className="mt-1"><ToneBadge tone="warn">Chờ kiểm tra tại chỗ</ToneBadge></p>}
    </div>
  )
}

function RobotCard({ robot, readiness, mapLabel, readinessMapText }: { robot: TechnicalRobotSummary; readiness: PhysicalRobotOption['readiness'] | undefined; mapLabel: string | null; readinessMapText: string | null }) {
  const connection = connectionStatusView(robot.connectionStatus)
  const sync = sourceState(robot.lastSeenAt !== null, robot.syncFresh)
  const diagnostics = sourceState(robot.hasDiagnostics, robot.diagnosticsFresh)
  const attention = attentionOf(robot, readiness)
  const notes: ReactNode[] = []
  if (readyButNotDriving(readiness, robot)) notes.push(setupText.readyNotDriving)
  if (robot.connectionStatus === 'WRONG_MAP' && robot.lastRejectedReport) notes.push(wrongMapText(robot.lastRejectedReport, robot.assignedMapKey))
  return (
    <li aria-label={`Robot ${robot.robotCode}`} className={`flex min-w-0 flex-col gap-3 rounded-xl border bg-white p-3.5 ${BORDER[attention ?? 'none']}`}>
    <li aria-label={`Robot ${robot.robotCode}`} className={`flex min-w-0 flex-col gap-3 rounded-xl border bg-white p-3.5 ${overviewBorderClass[attention ?? 'none']}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[14px] font-semibold text-[#0f172a]">{robot.displayName ?? robot.robotCode}</p>
          {robot.displayName && <p className="truncate font-mono text-[11.5px] text-[#64748b]">{robot.robotCode}</p>}
        </div>
        <ToneBadge tone={connection.tone}>{connection.label}</ToneBadge>
      </div>
      <div className="space-y-1">
        {readiness && <ReadinessBadge readiness={readiness} mapText={readinessMapText} />}
        {notes.map((note, index) => <p key={index} className="text-[11.5px] text-amber-800">{note}</p>)}
        {notes.map((note, index) => <p key={index} className={`text-[11.5px] ${overviewTextClass.warn}`}>{note}</p>)}
        <MapFacts robot={robot} readiness={readiness} label={mapLabel} />
      </div>
      <div className="space-y-2.5">
        <Meter name="Pin" percent={robot.batteryPercent} state={sync} staleFigure alert={lowBattery(robot) ? 'Pin yếu' : undefined} />
        <Meter name="CPU" percent={robot.cpuPercent} state={diagnostics} alert={highCpu(robot) ? 'Tải cao' : undefined}
          detail={robot.cpuTemperatureCelsius !== null && diagnostics === 'LIVE' ? reading(robot.cpuTemperatureCelsius, ' °C') : undefined} />
        {diagnostics === 'LIVE' && <p className="text-[11.5px] text-[#64748b]">LiDAR: {sensorStatusView(robot.lidarStatus).label} · IMU: {sensorStatusView(robot.imuStatus).label}</p>}
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 border-t border-[#eef1f4] pt-2.5">
        <span className="min-w-0 text-[11.5px] text-[#64748b]">{robot.lastSeenAt ? `Lần nhận cuối: ${formatDateTime(robot.lastSeenAt)}` : 'Chưa nhận dữ liệu'}</span>
        <Link to={`/technical/monitoring?robot=${encodeURIComponent(robot.robotCode)}`} aria-label={`Giám sát ${robot.robotCode}`}
          className="inline-flex min-h-8 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-[#1d4ed8] transition-colors hover:bg-[#eff6ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]">

          className={`inline-flex min-h-8 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${overviewLinkClass}`}>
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
export function RobotOverviewGrid({ robots, physical, mapLabelOf, readinessMapTextOf, empty }: {
  robots: TechnicalRobotSummary[]
  physical: PhysicalRobotOption[] | undefined
  mapLabelOf: (mapKey: string | null) => string | null
  readinessMapTextOf: (mapVersionId: string | null) => string | null
  empty?: ReactNode
}) {
  const readinessOf = (robot: TechnicalRobotSummary) => physical?.find(item => item.id === robot.id)?.readiness
  const attention = robots.filter(robot => attentionOf(robot, readinessOf(robot)) !== null).length
  return (
    <OverviewCard label="Robot và Mini PC" title={gridTitle(robots.length, attention)}
      note={robots.length > 0 ? `Pin dưới ${LOW_BATTERY}% hoặc CPU trên ${HIGH_CPU}% được đánh dấu` : undefined}>
      {robots.length === 0 ? empty : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3 p-4">
          {robots.map(robot => {
            const readiness = readinessOf(robot)
            return <RobotCard key={robot.id} robot={robot} readiness={readiness} mapLabel={mapLabelOf(robot.assignedMapKey)} readinessMapText={readiness ? readinessMapTextOf(readiness.mapVersionId) : null} />
          })}
        </ul>
      )}
    </OverviewCard>
  )
}
