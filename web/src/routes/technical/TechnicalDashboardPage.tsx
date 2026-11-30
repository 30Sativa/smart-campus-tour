import { useState } from 'react'
import { Link } from 'react-router'
import { Bot, ChevronRight, ListChecks, LoaderCircle, MapPinCheck, RefreshCw, Wifi } from 'lucide-react'
import { PageHeader, StatStrip, StatTile, panelClass } from '../../components/ui/ConsolePrimitives'
import { FleetBreakdown, HealthSummary, OverviewCard, RobotResourceChart, WorkQueueChart } from '../../features/technical/TechnicalOverviewCharts'
import { dotClass, type StatusTone } from '../../components/ui/status-tone'
import { buttonClass, rowClass, tdClass, thClass } from '../../components/ui/ui-classes'
import { Note, TechnicalPage, ToneBadge } from '../../features/technical/TechnicalUi'
import { EmptyState } from '../../components/ui/EmptyState'
import type { TechnicalActionItem, TechnicalKpiSummary, TechnicalRobotSummary } from '../../features/technical/api/diagnostics-api'
import { connectionStatusView, reading, sensorStatusView, sourceState, sourceStateView } from '../../features/technical/diagnostics-status'
import { errorText, setupText, wrongMapText } from '../../features/technical/technical-format'
import { formatDateTime } from '../../components/ui/date-time'
import { useMapLabelByKey, useMapShortLabel, usePhysicalRobots, useTechnicalDashboard } from '../../features/technical/technical-hooks'
import { actionItemDescription, readyButNotDriving } from '../../features/technical/robot-readiness'
import { ReadinessBadge } from '../../features/technical/ReadinessBadge'
import type { PhysicalRobotOption } from '../../features/technical/api/technical'
import { technicalInternalLink } from '../../features/technical/technical-nav'

const REFRESH_MS = 15_000

const severityTone: Record<string, StatusTone> = { DANGER: 'danger', WARNING: 'warn', INFO: 'info' }
const severityLabel: Record<string, string> = { DANGER: 'Nghiêm trọng', WARNING: 'Cảnh báo' }
const severityRank: Record<string, number> = { DANGER: 0, WARNING: 1 }
const rankOf = (item: TechnicalActionItem) => severityRank[item.severity] ?? 2

const quietLinkClass = 'inline-flex min-h-8 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-[#1d4ed8] transition-colors hover:bg-[#eff6ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]'

/** The four figures a Technical member opens the page for, each opening the page that acts on it. */
function OverviewStats({ kpis, actionItems, robots }: { kpis: TechnicalKpiSummary; actionItems: TechnicalActionItem[]; robots: PhysicalRobotOption[] | undefined }) {
  const ready = robots?.filter(robot => robot.readiness.state === 'READY').length
  const danger = actionItems.filter(item => item.severity === 'DANGER').length
  const routes = kpis.pendingRouteTestsCount + (kpis.routeRerunsCount ?? 0)
  const verification = kpis.pendingPoiVerificationsCount + routes
  return (
    <StatStrip label="Số liệu chính" columns="sm:grid-cols-4">
      <StatTile to="/technical/monitoring" icon={Wifi} label="Robot trực tuyến" value={`${kpis.connectedRobots}/${kpis.totalRobots}`} hint={kpis.totalRobots === 0 ? 'Chưa có robot' : kpis.totalRobots > kpis.connectedRobots ? `${kpis.totalRobots - kpis.connectedRobots} robot chưa trực tuyến` : 'Tất cả đang trực tuyến'} />
      <StatTile to="/technical/robots" icon={Bot} label="Sẵn sàng chạy Tour" value={robots ? `${ready}/${robots.length}` : '-'} hint={!robots ? 'Đang tải' : robots.length === 0 ? 'Chưa có robot' : ready === robots.length ? 'Tất cả đã sẵn sàng' : `${robots.length - (ready ?? 0)} robot chưa sẵn sàng`} />
      <StatTile icon={ListChecks} label="Việc cần xử lý" value={actionItems.length} tone={danger > 0 ? 'danger' : 'warn'} hint={danger > 0 ? `${danger} nghiêm trọng` : actionItems.length > 0 ? 'Không có việc nghiêm trọng' : 'Không có việc'} />
      <StatTile to="/technical/pois" icon={MapPinCheck} label="Chờ kiểm chứng" value={verification} hint={`${kpis.pendingPoiVerificationsCount} POI, ${routes} tuyến chạy thử`} />
    </StatStrip>
  )
}

function ActionItemRow({ item, description }: { item: TechnicalActionItem; description: string }) {
  const to = technicalInternalLink(item.linkUrl)
  const label = severityLabel[item.severity]
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[13px] font-semibold text-[#0f172a]">{item.title}</span>
          {label && <ToneBadge tone={severityTone[item.severity]}>{label}</ToneBadge>}
        </p>
        <p className="mt-0.5 text-xs text-[#64748b]">{description}</p>
      </div>
      {to && <Link to={to} className={quietLinkClass}>Mở<ChevronRight size={14} aria-hidden="true" /></Link>}
    </li>
  )
}

/**
 * The Mini PC cell: numbers appear only when the backend says the report is fresh. A stale or missing
 * report shows its state instead, so last-known CPU never reads as the current load.
 */
function MiniPcCell({ robot }: { robot: TechnicalRobotSummary }) {
  const state = sourceState(robot.hasDiagnostics, robot.diagnosticsFresh)
  if (state !== 'LIVE') return <ToneBadge tone={sourceStateView[state].tone}>{sourceStateView[state].label}</ToneBadge>
  return (
    <div className="space-y-0.5 text-[12.5px] text-[#334155]">
      <p>CPU {reading(robot.cpuPercent, '%')} · {reading(robot.cpuTemperatureCelsius, ' °C')}</p>
      <p className="text-[11.5px] text-[#64748b]">LiDAR: {sensorStatusView(robot.lidarStatus).label} · IMU: {sensorStatusView(robot.imuStatus).label}</p>
    </div>
  )
}

function BatteryCell({ robot }: { robot: TechnicalRobotSummary }) {
  const state = sourceState(robot.lastSeenAt !== null, robot.syncFresh)
  if (state === 'UNAVAILABLE' || robot.batteryPercent === null) return <span className="text-[#64748b]">-</span>
  return <span className={state === 'STALE' ? 'text-[#64748b]' : 'text-[#0f172a]'}>{robot.batteryPercent.toFixed(0)}%{state === 'STALE' && <span className="ml-1 text-[11px]">(cũ)</span>}</span>
}


/** `readiness` is the robot's server readiness from the robot list, which says what is wrong with its map in words. */
function MapFacts({ robot, readiness }: { robot: TechnicalRobotSummary; readiness: PhysicalRobotOption['readiness'] | undefined }) {
  const labelOf = useMapLabelByKey()
  const label = labelOf(robot.assignedMapKey)
  return <>
    {!robot.assignedMapKey ? <span className="text-[12.5px] text-[#334155]">Chưa gán bản đồ</span>
      : label ? <><span className="text-[12.5px] text-[#334155]" title={`MapKey ${robot.assignedMapKey}`}>{label}</span><p className="font-mono text-[11px] text-[#94a3b8]">{robot.assignedMapKey}</p></>
        : <span className="font-mono text-[12.5px] text-[#334155]">{robot.assignedMapKey}</span>}
    {robot.contextMismatch && <p className="mt-0.5 text-[11.5px] text-amber-800">{readiness?.reason ?? 'Khác bản đồ kiểm tra triển khai gần nhất'}</p>}
    {robot.needsInspection && <p className="mt-0.5"><ToneBadge tone="warn">Chờ kiểm tra tại chỗ</ToneBadge></p>}
  </>
}

function actionTitle(items: TechnicalActionItem[]) {
  if (items.length === 0) return 'Không có việc nào đang chờ'
  const danger = items.filter(item => item.severity === 'DANGER').length
  return danger > 0 ? `${items.length} việc, ${danger} nghiêm trọng` : `${items.length} việc đang chờ`
}

export default function TechnicalDashboardPage() {
  const [autoRefresh, setAutoRefresh] = useState(true)
  const dashboard = useTechnicalDashboard(autoRefresh ? REFRESH_MS : false)
  const data = dashboard.data
  const kpis = data?.kpis
  const actionItems = data ? [...data.actionItems].sort((a, b) => rankOf(a) - rankOf(b)) : []
  // Read always: every robot row carries its readiness chip (2.2), and map mismatches take their reason from it.
  const robots = usePhysicalRobots()
  const mapLabelOf = useMapShortLabel()

  return (
    <TechnicalPage>
      <PageHeader eyebrow="Giám sát" title="Tổng quan" description="Xem tình trạng robot và xử lý việc kỹ thuật đang chờ."
        action={<>
          {data && <span className="text-xs text-[#64748b]">Cập nhật lúc {formatDateTime(data.collectedAt)}</span>}
          <button type="button" aria-pressed={autoRefresh} onClick={() => setAutoRefresh(value => !value)}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#eef1f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]">
            <span aria-hidden="true" className={`size-1.5 rounded-full ${autoRefresh ? dotClass.ok : dotClass.muted}`} />
            {autoRefresh ? 'Tự làm mới 15s' : 'Tự làm mới: Tắt'}
          </button>
          <button type="button" aria-label="Làm mới ngay" title="Làm mới ngay" disabled={dashboard.isFetching} onClick={() => void dashboard.refetch()}
            className="grid size-8 place-items-center rounded-lg border border-[#e2e8f0] bg-white text-[#475569] transition-colors hover:bg-[#f1f5f9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] disabled:opacity-60">
            <RefreshCw size={14} className={dashboard.isFetching ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
          </button>
        </>} />

      {dashboard.isPending ? (
        <p role="status" aria-busy="true" className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#64748b]"><LoaderCircle size={16} className="animate-spin text-[#2d719e]" aria-hidden="true" />Đang tải bảng điều khiển kỹ thuật…</p>
      ) : dashboard.isError && !data ? (
        <div role="alert" className={`${panelClass} space-y-2 p-4 text-[13px] text-[#b23e31]`}>
          <p>{errorText(dashboard.error)}</p>
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void dashboard.refetch()}>Tải lại</button>
        </div>
      ) : !data || !kpis ? null : (
        <div className="space-y-4">
          {dashboard.isError && <div role="alert"><Note tone="warn">Không cập nhật được số liệu mới. Các số bên dưới là lần tải thành công gần nhất lúc <strong>{formatDateTime(data.collectedAt)}</strong>, không phải trạng thái hiện tại.</Note></div>}

          {/* The page reads like an F: what is wrong, the four figures, the work to do, then the charts and the per-robot detail. */}
          {!dashboard.isError && <HealthSummary items={actionItems} kpis={kpis} robots={robots.data} />}

          <OverviewStats kpis={kpis} actionItems={actionItems} robots={robots.data} />

          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <OverviewCard label="Việc cần xử lý" title={actionTitle(actionItems)}
              note={actionItems.length > 0 ? 'Việc nghiêm trọng xếp trước' : undefined}>
              {actionItems.length === 0
                ? <EmptyState variant="empty" title="Chưa có việc kỹ thuật cần xử lý" className="flex-1" />
                : <ul className="mt-1.5 divide-y divide-[#eef1f4] pb-1.5">{actionItems.map((item, index) => <ActionItemRow key={`${item.type}-${item.targetId ?? index}`} item={item} description={actionItemDescription(item, robots.data)} />)}</ul>}
            </OverviewCard>
            <FleetBreakdown kpis={kpis} robots={robots.data} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <RobotResourceChart robots={data.robots} />
            <WorkQueueChart kpis={kpis} />
          </div>

          <OverviewCard label="Robot và Mini PC" title={data.robots.length === 0 ? 'Chưa có robot để giám sát' : `Chi tiết ${data.robots.length} robot đang sử dụng`}>
            {data.robots.length === 0 ? <EmptyState variant="empty" title="Chưa có robot đang sử dụng" action={<Link to="/technical/robots" className={buttonClass('secondary', 'sm')}>Đăng ký robot</Link>} /> : (
              <div className="mt-3 overflow-x-auto">
                {/* Battery sits under the connection and the map under the robot, so the table fits a narrow screen without scrolling. */}
                <table className="w-full text-left">
                <thead className="border-y border-[#eef1f4]"><tr><th className={thClass}>Robot và bản đồ</th><th className={thClass}>Kết nối và pin</th><th className={thClass}>Mini PC</th><th aria-label="Thao tác" className={thClass} /></tr></thead>
                <tbody className="divide-y divide-[#eef1f4]">
                  {data.robots.map(robot => {
                    const connection = connectionStatusView(robot.connectionStatus)
                    const readiness = robots.data?.find(physical => physical.id === robot.id)?.readiness
                    return (
                      <tr key={robot.id} className={rowClass}>
                        <td className={tdClass}><p className="font-semibold text-[#0f172a]">{robot.displayName ?? robot.robotCode}</p><p className="font-mono text-[11.5px] text-[#64748b]">{robot.robotCode}</p>
                          <div className="mt-1"><MapFacts robot={robot} readiness={readiness} /></div></td>
                        <td className={tdClass}><span className="flex flex-wrap items-center gap-1.5"><ToneBadge tone={connection.tone}>{connection.label}</ToneBadge>{readiness && <ReadinessBadge readiness={readiness} mapText={mapLabelOf(readiness.mapVersionId)} />}</span>{readyButNotDriving(readiness, robot) && <p className="mt-0.5 max-w-xs text-[11.5px] text-amber-800">{setupText.readyNotDriving}</p>}{robot.connectionStatus === 'WRONG_MAP' && robot.lastRejectedReport && <p className="mt-0.5 max-w-xs text-[11.5px] text-amber-800">{wrongMapText(robot.lastRejectedReport, robot.assignedMapKey)}</p>}{robot.lastSeenAt && <p className="mt-0.5 text-[11.5px] text-[#64748b]">Lần nhận cuối: {formatDateTime(robot.lastSeenAt)}</p>}
                          <p className="mt-0.5 text-[12.5px]">Pin <BatteryCell robot={robot} /></p></td>
                        <td className={tdClass}><MiniPcCell robot={robot} /></td>
                        <td className={`${tdClass} text-right`}><Link to={`/technical/monitoring?robot=${encodeURIComponent(robot.robotCode)}`} aria-label={`Giám sát ${robot.robotCode}`} className={quietLinkClass}>Giám sát<ChevronRight size={14} aria-hidden="true" /></Link></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table></div>
            )}
          </OverviewCard>

          <p className="px-1 text-xs text-[#64748b]">
            Số liệu lấy từ máy chủ lúc {formatDateTime(data.collectedAt)}, {autoRefresh ? 'tự làm mới mỗi 15 giây' : 'tự làm mới đang tắt'}. Máy chủ chưa lưu lịch sử nên trang chỉ cho thấy hiện trạng, không có xu hướng.
          </p>
        </div>
      )}
    </TechnicalPage>
  )
}
