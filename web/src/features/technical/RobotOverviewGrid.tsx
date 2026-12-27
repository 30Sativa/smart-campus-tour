import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { TechnicalRobotSummary } from './api/diagnostics-api'
import { connectionStatusView, reading, sensorStatusView, sourceState, sourceStateView } from './diagnostics-status'
import { readyButNotDriving } from './robot-readiness'
import { ReadinessBadge } from './ReadinessBadge'
import { setupText, wrongMapText } from './technical-format'
import { DetailsToggle, LiveDot, detailsRevealClass, techGhostButtonClass } from './TechnicalUi'
import { OverviewCard } from './TechnicalOverviewCharts'
import { OVERVIEW_BAR, overviewBorderClass, overviewDotClass, overviewTextClass } from './overview-palette'
import { onlineRobotsFirst } from './robot-order'
import { formatDateTime } from '../../components/ui/date-time'
import { ToneBadge } from '../../components/ui/ToneBadge'
import type { PhysicalRobotOption } from '../robots/api/robots'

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

/** The last CPU loads the page has seen, one per robot per Dashboard snapshot; the server keeps no history. */
const CPU_SAMPLES = 24

/**
 * Collects one CPU figure per robot each time the Dashboard snapshot changes (`collectedAt`), so a card can draw the
 * last few minutes as a line. A robot whose diagnostics are not current starts over: an old load never joins the line.
 */
function useCpuSamples(robots: TechnicalRobotSummary[], collectedAt: string | null): Record<string, number[]> {
  const [state, setState] = useState<{ at: string | null; samples: Record<string, number[]> }>({ at: null, samples: {} })
  if (collectedAt !== null && collectedAt !== state.at) {
    const samples: Record<string, number[]> = {}
    for (const robot of robots) {
      if (!robot.hasDiagnostics || !robot.diagnosticsFresh || robot.cpuPercent === null) continue
      samples[robot.id] = [...(state.samples[robot.id] ?? []), Math.max(0, Math.min(100, robot.cpuPercent))].slice(-CPU_SAMPLES)
    }
    setState({ at: collectedAt, samples })
    return samples
  }
  return state.samples
}

/** The CPU line: 0 to 100% bottom to top, the oldest sample at the left. */
function Sparkline({ values }: { values: number[] }) {
  const step = 120 / (values.length - 1)
  const points = values.map((value, index) => `${(index * step).toFixed(1)} ${(25 - value * 0.24).toFixed(1)}`)
  const line = `M${points.join(' L')}`
  return (
    <svg data-testid="cpu-sparkline" viewBox="0 0 120 26" preserveAspectRatio="none" aria-hidden="true" className="h-[26px] w-full">
      <path d={`${line} L120 26 L0 26 Z`} className="fill-[#e3f0fa]" />
      <path d={line} fill="none" className="stroke-[#2d719e]" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/**
 * One ratio against 100% on one line: the name, a thin bar (or the CPU line once there are two samples), the figure,
 * and a word when it needs a look. A reading that is not current says so instead; only battery keeps its last figure
 * (grey, marked old), so an old CPU load never reads as now.
 */
function Meter({ name, percent, state, alert, title, samples, staleFigure = false }: { name: string; percent: number | null; state: 'LIVE' | 'STALE' | 'UNAVAILABLE'; alert?: string; title?: string; samples?: number[]; staleFigure?: boolean }) {
  const row = 'grid grid-cols-[30px_minmax(0,1fr)_auto] items-center gap-2 text-[12.5px] text-[#5b6b7f]'
  if (state === 'UNAVAILABLE' || percent === null || (state === 'STALE' && !staleFigure)) {
    const text = state === 'STALE' ? sourceStateView.STALE.label : 'Chưa có'
    return <div className={row}><span>{name}</span><span aria-hidden="true" className="h-1.5 rounded-full bg-[#f1f5f9]" /><span className="min-w-[38px] text-right font-medium">{text}</span></div>
  }
  const stale = state === 'STALE'
  const value = Math.max(0, Math.min(100, percent))
  const fill = stale ? overviewDotClass.muted : alert ? overviewDotClass.warn : OVERVIEW_BAR
  return (
    <div className={row} title={title ?? `${name}: ${value.toFixed(0)}%${stale ? ' (dữ liệu cũ)' : ''}`}>
      <span>{name}</span>
      {!stale && samples && samples.length >= 2 ? <Sparkline values={samples} /> : (
        <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[#f1f5f9]">
          <span className={`block h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${fill}`} style={{ width: `${value}%` }} />
        </span>
      )}
      <span className="flex items-baseline justify-end gap-1.5 whitespace-nowrap">
        {alert && !stale && <span className={`font-semibold ${overviewTextClass.warn}`}>{alert}</span>}
        {stale && <span>cũ</span>}
        <b className={`min-w-[38px] text-right font-semibold tabular-nums ${stale ? 'text-[#5b6b7f]' : 'text-[#0f172a]'}`}>{value.toFixed(0)}%</b>
      </span>
    </div>
  )
}

/** The map by name for the connection line; its MapKey stays in the tooltip for the MiniPC. */
function mapTextOf(robot: TechnicalRobotSummary, label: string | null) {
  if (!robot.assignedMapKey) return 'chưa gán bản đồ'
  return label ?? robot.assignedMapKey
}

/** One labelled line inside a card's details. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-x-2 @min-[260px]:grid-cols-[96px_minmax(0,1fr)]"><dt className="text-[#5b6b7f]">{label}</dt><dd className="min-w-0 break-words text-[#0f172a]">{children}</dd></div>
}

/**
 * One robot, kept short: the name (which opens its monitoring) with its code under it and the readiness chip, one
 * truncated line for the connection and the map, and the two meters on one row. Everything longer (the warnings, the
 * server's reason it is not ready, the map's MapKey, the last report and the sensors) waits behind "Chi tiết", which
 * counts the warnings inside so none goes unseen. A robot the server calls not set up keeps a link to its setup.
 */
function RobotCard({ robot, readiness, mapLabel, cpuSamples }: { robot: TechnicalRobotSummary; readiness: PhysicalRobotOption['readiness'] | undefined; mapLabel: string | null; cpuSamples: number[] | undefined }) {
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const connection = connectionStatusView(robot.connectionStatus)
  const sync = sourceState(robot.lastSeenAt !== null, robot.syncFresh)
  const diagnostics = sourceState(robot.hasDiagnostics, robot.diagnosticsFresh)
  const notes: ReactNode[] = []
  if (readyButNotDriving(readiness, robot)) notes.push(setupText.readyNotDriving)
  if (robot.connectionStatus === 'WRONG_MAP' && robot.lastRejectedReport) notes.push(wrongMapText(robot.lastRejectedReport, robot.assignedMapKey))
  if (robot.contextMismatch) notes.push(readiness?.reason ?? 'Khác bản đồ kiểm tra triển khai gần nhất')
  const warnings = notes.length + (robot.needsInspection ? 1 : 0)
  // The server's reason a robot is not ready, unless a map mismatch already said it above.
  const reason = readiness && readiness.state !== 'READY' && !robot.contextMismatch ? readiness.reason : null
  const live = robot.connectionStatus === 'CONNECTED' && robot.syncFresh
  const danger = connection.tone === 'danger'
  const temperature = robot.cpuTemperatureCelsius !== null && diagnostics === 'LIVE' ? `, ${reading(robot.cpuTemperatureCelsius, ' °C')}` : ''
  return (
    <li aria-label={`Robot ${robot.robotCode}`} className={`@container grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2 rounded-[13px] border bg-white px-4 pt-3 pb-2 ${danger ? overviewBorderClass.danger : overviewBorderClass.none}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0">
          <Link to={`/technical/monitoring?robot=${encodeURIComponent(robot.robotCode)}`} aria-label={`Giám sát ${robot.robotCode}`}
            className="block truncate rounded text-[14px] font-bold text-[#0f172a] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]">
            {robot.displayName ?? robot.robotCode}
          </Link>
          {robot.displayName && <span className="block font-mono text-[11.5px] text-[#5b6b7f]">{robot.robotCode}</span>}
        </div>
        {readiness && <span className="ml-auto shrink-0"><ReadinessBadge readiness={readiness} mapText="" /></span>}
      </div>
      <p className="flex min-w-0 items-center gap-[7px] text-[12.5px] text-[#5b6b7f]">
        <LiveDot live={live} />
        <span className="min-w-0 truncate">
          <span className={danger ? 'font-semibold text-[#b23e31]' : ''}>{connection.label}</span> · <span title={robot.assignedMapKey ? `MapKey ${robot.assignedMapKey}` : undefined}>{mapTextOf(robot, mapLabel)}</span>
        </span>
      </p>
      {/* Side by side once the card is wide enough (a 1366px screen and up), so a card stays one row shorter. */}
      <div className="grid gap-x-4 gap-y-1.5 @min-[280px]:grid-cols-2">
        <Meter name="Pin" percent={robot.batteryPercent} state={sync} staleFigure alert={lowBattery(robot) ? 'Pin yếu' : undefined} />
        <Meter name="CPU" percent={robot.cpuPercent} state={diagnostics} alert={highCpu(robot) ? 'Tải cao' : undefined} samples={cpuSamples}
          title={robot.cpuPercent !== null ? `CPU: ${Math.max(0, Math.min(100, robot.cpuPercent)).toFixed(0)}%${temperature}` : undefined} />
      </div>
      <div className="flex min-w-0 items-center gap-3">
        <DetailsToggle open={open} onToggle={() => setOpen(value => !value)} controls={detailsId}
          extra={warnings > 0 ? <span className={`font-medium ${overviewTextClass.warn}`}>· {warnings} lưu ý</span> : undefined} />
        {readiness?.state === 'NOT_SET_UP' && (
          <Link to={`/technical/robots?robot=${encodeURIComponent(robot.id)}`}
            className="ml-auto shrink-0 rounded text-[12.5px] font-semibold text-[#285c7d] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]">Mở thiết lập</Link>
        )}
      </div>
      {open && (
        <div id={detailsId} data-testid="robot-card-details" className={`grid gap-2 border-t border-[#f1f5f9] pt-2 pb-1 text-[12px] ${detailsRevealClass}`}>
          {notes.map((note, index) => <p key={index} className={overviewTextClass.warn}>{note}</p>)}
          {robot.needsInspection && <p><ToneBadge tone="warn">Chờ kiểm tra tại chỗ</ToneBadge></p>}
          {reason && <p className="text-[#5b6b7f]">{reason}</p>}
          <dl className="grid gap-1">
            <Fact label="Bản đồ">{robot.assignedMapKey
              ? <>{mapTextOf(robot, mapLabel)}<span className="block font-mono text-[11px] text-[#5b6b7f]">MapKey {robot.assignedMapKey}</span></>
              : 'Chưa gán bản đồ'}</Fact>
            <Fact label="Lần nhận cuối">{robot.lastSeenAt ? <>{formatDateTime(robot.lastSeenAt)}{sync === 'STALE' ? ' (dữ liệu cũ)' : ''}</> : 'Chưa có'}</Fact>
            {/* Mini PC readings only while current: an old temperature or sensor state is not news about now. */}
            {diagnostics === 'LIVE' && <Fact label="Nhiệt độ CPU">{reading(robot.cpuTemperatureCelsius, ' °C')}</Fact>}
            {diagnostics === 'LIVE' && <Fact label="Cảm biến">LiDAR {sensorStatusView(robot.lidarStatus).label.toLowerCase()} · IMU {sensorStatusView(robot.imuStatus).label.toLowerCase()}</Fact>}
            {robot.currentTourName && <Fact label="Tour hiện tại">{robot.currentTourName}</Fact>}
          </dl>
        </div>
      )}
    </li>
  )
}

function gridTitle(count: number, attention: number) {
  if (count === 0) return 'Chưa có robot để giám sát'
  return attention === 0 ? `Cả ${count} robot không có gì cần chú ý` : `${attention} trên ${count} robot cần chú ý`
}

/**
 * Every robot in use as cards, online robots first (`onlineRobotsFirst`, shared with the robot table); robots in the
 * same connection state keep the server's order, so a refresh only moves a card when its connection changes.
 * `physical` is the robot list, which carries the server readiness; it may still be loading.
 */
export function RobotOverviewGrid({ robots, physical, mapLabelOf, collectedAt = null, empty }: {
  robots: TechnicalRobotSummary[]
  /** The Dashboard snapshot time; each new one adds a CPU sample to every card. */
  collectedAt?: string | null
  physical: PhysicalRobotOption[] | undefined
  mapLabelOf: (mapKey: string | null) => string | null
  empty?: ReactNode
}) {
  const readinessOf = (robot: TechnicalRobotSummary) => physical?.find(item => item.id === robot.id)?.readiness
  const cpuSamples = useCpuSamples(robots, collectedAt)
  const attention = robots.filter(robot => attentionOf(robot, readinessOf(robot)) !== null).length
  return (
    <OverviewCard label="Robot và Mini PC" title={gridTitle(robots.length, attention)}
      note={robots.length > 0 ? `Pin dưới ${LOW_BATTERY}% hoặc CPU trên ${HIGH_CPU}% được đánh dấu` : undefined}
      action={robots.length > 0 ? <Link to="/technical/robots" className={techGhostButtonClass}>Xem tất cả robot</Link> : undefined}>
      {robots.length === 0 ? empty : (
        <ul className="grid gap-3 px-[18px] py-4 sm:grid-cols-2">
          {onlineRobotsFirst(robots).map(robot => <RobotCard key={robot.id} robot={robot} readiness={readinessOf(robot)} mapLabel={mapLabelOf(robot.assignedMapKey)} cpuSamples={cpuSamples[robot.id]} />)}
        </ul>
      )}
    </OverviewCard>
  )
}
