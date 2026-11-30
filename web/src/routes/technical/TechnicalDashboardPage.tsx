import { useState } from 'react'
import { Link } from 'react-router'
import { Bot, ChevronRight, ListChecks, LoaderCircle, MapPinCheck, RefreshCw, Wifi } from 'lucide-react'
import { PageHeader, StatStrip, StatTile, panelClass } from '../../components/ui/ConsolePrimitives'
import { FleetBreakdown, HealthSummary, OverviewCard, WorkQueueChart } from '../../features/technical/TechnicalOverviewCharts'
import { RobotOverviewGrid } from '../../features/technical/RobotOverviewGrid'
import { dotClass, type StatusTone } from '../../components/ui/status-tone'
import { buttonClass } from '../../components/ui/ui-classes'
import { Note, TechnicalPage, ToneBadge } from '../../features/technical/TechnicalUi'

import type { StatusTone } from '../../components/ui/status-tone'
import { buttonClass } from '../../components/ui/ui-classes'
import { Note, TechnicalPage, ToneBadge, ToneScaleProvider } from '../../features/technical/TechnicalUi'
import { overviewDotClass, overviewLinkClass, overviewTextClass, overviewToneClass } from '../../features/technical/overview-palette'
import { EmptyState } from '../../components/ui/EmptyState'
import type { TechnicalActionItem, TechnicalKpiSummary } from '../../features/technical/api/diagnostics-api'
import { errorText } from '../../features/technical/technical-format'
import { formatDateTime } from '../../components/ui/date-time'
import { useMapLabelByKey, useMapShortLabel, usePhysicalRobots, useTechnicalDashboard } from '../../features/technical/technical-hooks'
import { actionItemDescription } from '../../features/technical/robot-readiness'
import type { PhysicalRobotOption } from '../../features/technical/api/technical'
import { technicalInternalLink } from '../../features/technical/technical-nav'

const REFRESH_MS = 15_000

const severityTone: Record<string, StatusTone> = { DANGER: 'danger', WARNING: 'warn', INFO: 'info' }
const severityLabel: Record<string, string> = { DANGER: 'Nghiêm trọng', WARNING: 'Cảnh báo' }
const severityRank: Record<string, number> = { DANGER: 0, WARNING: 1 }
const rankOf = (item: TechnicalActionItem) => severityRank[item.severity] ?? 2

const quietLinkClass = 'inline-flex min-h-8 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-[#1d4ed8] transition-colors hover:bg-[#eff6ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]'
const quietLinkClass = `inline-flex min-h-8 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${overviewLinkClass}`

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
      <StatTile icon={ListChecks} label="Việc cần xử lý" value={actionItems.length} tone={danger > 0 ? 'danger' : 'warn'} toneClassName={overviewTextClass[danger > 0 ? 'danger' : 'warn']} hint={danger > 0 ? `${danger} nghiêm trọng` : actionItems.length > 0 ? 'Không có việc nghiêm trọng' : 'Không có việc'} />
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
  // Read always: every robot card carries its readiness chip (2.2), and map mismatches take their reason from it.
  const robots = usePhysicalRobots()
  const mapLabelOf = useMapShortLabel()
  const mapLabelByKey = useMapLabelByKey()

  return (
    <TechnicalPage><ToneScaleProvider value={overviewToneClass}>
      <PageHeader eyebrow="Giám sát" title="Tổng quan" description="Xem tình trạng robot và xử lý việc kỹ thuật đang chờ."
        action={<>
          {data && <span className="text-xs text-[#64748b]">Cập nhật lúc {formatDateTime(data.collectedAt)}</span>}
          <button type="button" aria-pressed={autoRefresh} onClick={() => setAutoRefresh(value => !value)}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#eef1f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]">
            <span aria-hidden="true" className={`size-1.5 rounded-full ${autoRefresh ? overviewDotClass.ok : overviewDotClass.muted}`} />
            {autoRefresh ? 'Tự làm mới 15s' : 'Tự làm mới: Tắt'}
          </button>
          <button type="button" aria-label="Làm mới ngay" title="Làm mới ngay" disabled={dashboard.isFetching} onClick={() => void dashboard.refetch()}
            className="grid size-8 place-items-center rounded-lg border border-[#e2e8f0] bg-white text-[#475569] transition-colors hover:bg-[#f1f5f9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] disabled:opacity-60">
            <RefreshCw size={14} className={dashboard.isFetching ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
          </button>
        </>} />

      {dashboard.isPending ? (
        <p role="status" aria-busy="true" className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#64748b]"><LoaderCircle size={16} className="animate-spin text-[#2d6a93]" aria-hidden="true" />Đang tải bảng điều khiển kỹ thuật…</p>
      ) : dashboard.isError && !data ? (
        <div role="alert" className={`${panelClass} space-y-2 p-4 text-[13px] ${overviewTextClass.danger}`}>
          <p>{errorText(dashboard.error)}</p>
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void dashboard.refetch()}>Tải lại</button>
        </div>
      ) : !data || !kpis ? null : (
        <div className="space-y-4">
          {dashboard.isError && <div role="alert"><Note tone="warn">Không cập nhật được số liệu mới. Các số bên dưới là lần tải thành công gần nhất lúc <strong>{formatDateTime(data.collectedAt)}</strong>, không phải trạng thái hiện tại.</Note></div>}

          {/* What is wrong, the four figures, then each robot with the work beside it. */}
          {!dashboard.isError && <HealthSummary items={actionItems} kpis={kpis} robots={robots.data} />}

          <OverviewStats kpis={kpis} actionItems={actionItems} robots={robots.data} />

          {/* Robots first, as the page is about them; the rail beside them holds the work to do, the queues and the fleet split. */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
            <RobotOverviewGrid robots={data.robots} physical={robots.data} mapLabelOf={mapLabelByKey} readinessMapTextOf={mapLabelOf}
              empty={<EmptyState variant="empty" title="Chưa có robot đang sử dụng" action={<Link to="/technical/robots" className={buttonClass('secondary', 'sm')}>Đăng ký robot</Link>} />} />
            <div className="space-y-4">
              <OverviewCard label="Việc cần xử lý" title={actionTitle(actionItems)}
                note={actionItems.length > 0 ? 'Việc nghiêm trọng xếp trước' : undefined}>
                {actionItems.length === 0
                  ? <EmptyState variant="empty" title="Chưa có việc kỹ thuật cần xử lý" className="flex-1" />
                  : <ul className="mt-1.5 divide-y divide-[#eef1f4] pb-1.5">{actionItems.map((item, index) => <ActionItemRow key={`${item.type}-${item.targetId ?? index}`} item={item} description={actionItemDescription(item, robots.data)} />)}</ul>}
              </OverviewCard>
              <WorkQueueChart kpis={kpis} />
              <FleetBreakdown kpis={kpis} robots={robots.data} />
            </div>
          </div>

          <p className="px-1 text-xs text-[#64748b]">
            Số liệu lấy từ máy chủ lúc {formatDateTime(data.collectedAt)}, {autoRefresh ? 'tự làm mới mỗi 15 giây' : 'tự làm mới đang tắt'}. Máy chủ chưa lưu lịch sử nên trang chỉ cho thấy hiện trạng, không có xu hướng.
          </p>
        </div>
      )}
    </ToneScaleProvider></TechnicalPage>
  )
}
