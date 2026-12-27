import { useId, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, Bot, ListChecks, MapPinCheck, Wifi } from 'lucide-react'
import { LoadErrorPanel, LoadingPanel, PageHeader, RefreshButton } from '../../components/ui/ConsolePrimitives'
import { FleetBreakdown, HealthSummary, OverviewCard, WorkQueueChart, arrowNudge } from '../../features/technical/TechnicalOverviewCharts'
import { RobotOverviewGrid } from '../../features/technical/RobotOverviewGrid'
import { buttonClass } from '../../components/ui/ui-classes'
import { DetailsToggle, LiveRefreshToggle, Note, TechTile, TechTiles, TechnicalPage, detailsRevealClass } from '../../features/technical/TechnicalUi'
import { overviewToneClass } from '../../features/technical/overview-palette'
import { EmptyState } from '../../components/ui/EmptyState'
import type { TechnicalActionItem, TechnicalKpiSummary } from '../../features/technical/api/diagnostics-api'
import { formatDateTime, formatTime } from '../../components/ui/date-time'
import type { MappingSessionView } from '../../features/technical/api/mapping-sessions'
import { mappingSessionPath } from '../../features/technical/technical-nav'
import { actionItemDescription } from '../../features/technical/robot-readiness'
import { technicalInternalLink } from '../../features/technical/technical-nav'
import { errorText } from '../../api/error-text'
import { ToneScaleProvider } from '../../components/ui/tone-scale'
import { ToneBadge } from '../../components/ui/ToneBadge'
import type { PhysicalRobotOption } from '../../features/robots/api/robots'
import { usePhysicalRobots } from '../../features/robots/hooks'
import { useMapLabelByKey } from '../../features/maps/hooks'
import { useTechnicalDashboard } from '../../features/technical/dashboard-hooks'
import { useMappingSessions } from '../../features/technical/mapping-hooks'
import { mappingEndReasonText, mappingText } from '../../features/technical/mapping-text'

const REFRESH_MS = 15_000
/** Items of work the rail shows before "Xem thêm"; every serious item shows even past this, so none hides. */
const WORK_SHOWN = 3

const severityRankLabel = 'Nghiêm trọng'
const severityRank: Record<string, number> = { DANGER: 0, WARNING: 1 }
const rankOf = (item: TechnicalActionItem) => severityRank[item.severity] ?? 2

const openLinkClass = 'inline-flex min-h-8 shrink-0 items-center gap-0.5 rounded-lg px-1 text-[13px] font-semibold text-[#285c7d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]'
const rowClass = 'group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-[18px] py-3 transition-colors duration-150 hover:bg-[#fafcfe] motion-reduce:transition-none'
const openArrow = <ArrowRight size={14} strokeWidth={2.2} aria-hidden="true" className={arrowNudge} />

/** The four figures a Technical member opens the page for, each opening the page that acts on it. */
function OverviewStats({ kpis, actionItems, scans, robots }: { kpis: TechnicalKpiSummary; actionItems: TechnicalActionItem[]; scans: MappingSessionView[]; robots: PhysicalRobotOption[] | undefined }) {
  const work = actionItems.length + scans.length
  const ready = robots?.filter(robot => robot.readiness.state === 'READY').length
  const danger = actionItems.filter(item => item.severity === 'DANGER').length
  const routes = kpis.pendingRouteTestsCount + (kpis.routeRerunsCount ?? 0)
  const verification = kpis.pendingPoiVerificationsCount + routes
  return (
    <TechTiles label="Số liệu chính">
      <TechTile to="/technical/monitoring" icon={Wifi} label="Robot trực tuyến" value={`${kpis.connectedRobots}/${kpis.totalRobots}`} hint={kpis.totalRobots === 0 ? 'Chưa có robot' : kpis.totalRobots > kpis.connectedRobots ? `${kpis.totalRobots - kpis.connectedRobots} robot chưa trực tuyến` : 'Tất cả đang trực tuyến'} />
      <TechTile to="/technical/robots" icon={Bot} label="Sẵn sàng chạy Tour" value={robots ? `${ready}/${robots.length}` : '-'} hint={!robots ? 'Đang tải' : robots.length === 0 ? 'Chưa có robot' : ready === robots.length ? 'Tất cả đã sẵn sàng' : `${robots.length - (ready ?? 0)} robot chưa sẵn sàng`} />
      <TechTile icon={ListChecks} label="Việc cần xử lý" value={work} tone={danger > 0 ? 'bad' : undefined} hint={danger > 0 ? `${danger} nghiêm trọng` : work > 0 ? 'Không có việc nghiêm trọng' : 'Không có việc'} />
      <TechTile to="/technical/pois" icon={MapPinCheck} label="Chờ kiểm chứng" value={verification} hint={`${kpis.pendingPoiVerificationsCount} POI, ${routes} tuyến chạy thử`} />
    </TechTiles>
  )
}

/** A work item's text up to this length reads in one line under its title; a longer one waits behind "Chi tiết". */
const DESCRIPTION_INLINE_MAX = 60

/**
 * One item of work: what it is, the whole row opening it. A short why stays under the title; a long one (a deployment
 * check message, a reason a robot is not ready) opens with "Chi tiết", so the rail reads as a list of titles. Only a
 * serious item carries a chip, in red.
 */
function ActionItemRow({ item, description }: { item: TechnicalActionItem; description: string }) {
  const to = technicalInternalLink(item.linkUrl)
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const folded = description.trim().length > DESCRIPTION_INLINE_MAX
  const danger = item.severity === 'DANGER'
  return (
    <li className={rowClass}>
      <div className="min-w-0">
        <p className="text-[13.5px] font-semibold text-[#0f172a]">{item.title}</p>
        {!folded && description && <p className="mt-0.5 text-[12.5px] text-[#5b6b7f]">{description}</p>}
        {(danger || folded) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            {danger && <ToneBadge tone="danger">{severityRankLabel}</ToneBadge>}
            {folded && <DetailsToggle open={open} onToggle={() => setOpen(value => !value)} controls={detailsId} />}
          </div>
        )}
        {folded && open && <p id={detailsId} className={`mt-1 text-[12.5px] text-[#5b6b7f] ${detailsRevealClass}`}>{description}</p>}
      </div>
      {to && <Link to={to} className={`${openLinkClass} after:absolute after:inset-0 after:content-['']`}>Mở{openArrow}</Link>}
    </li>
  )
}

function actionTitle(items: TechnicalActionItem[], extra: number) {
  const total = items.length + extra
  if (total === 0) return 'Không có việc nào đang chờ'
  const danger = items.filter(item => item.severity === 'DANGER').length
  return danger > 0 ? `${total} việc, ${danger} nghiêm trọng` : `${total} việc đang chờ`
}

/** A failed scan stays on the list this long after it ended, so the person who ran it sees why. */
const FAILED_SCAN_WINDOW_MS = 24 * 60 * 60 * 1000

/** ADR-0092: scans running now and those that failed lately, newest first; the server's own items stay as sent. */
function scanWork(sessions: MappingSessionView[] | undefined, now: number) {
  return (sessions ?? []).filter(session => session.state === 'RUNNING' || session.state === 'SAVING'
    || (session.state === 'FAILED' && session.endedAt !== null && now - Date.parse(session.endedAt) < FAILED_SCAN_WINDOW_MS))
}

function ScanWorkRow({ session }: { session: MappingSessionView }) {
  const failed = session.state === 'FAILED'
  return (
    <li className={rowClass}>
      <div className="min-w-0">
        <p className="text-[13.5px] font-semibold text-[#0f172a]">{failed ? mappingText.actionFailed(session.areaName) : session.state === 'SAVING' ? mappingText.actionSaving(session.areaName) : mappingText.actionRunning(session.areaName)}</p>
        <p className="mt-0.5 text-[12.5px] text-[#5b6b7f]">{failed
          ? `${mappingText.codeLabel} ${session.endReason ?? '-'}: ${mappingEndReasonText(session.endReason)}`
          : mappingText.actionRobot(session.robotCode, formatTime(session.startedAt))}</p>
      </div>
      <Link to={mappingSessionPath(session.id)} className={`${openLinkClass} after:absolute after:inset-0 after:content-['']`} aria-label={`Mở phiên quét ${session.areaName}`}>Mở{openArrow}</Link>
    </li>
  )
}

export default function TechnicalDashboardPage() {
  const [autoRefresh, setAutoRefresh] = useState(true)
  const dashboard = useTechnicalDashboard(autoRefresh ? REFRESH_MS : false)
  const data = dashboard.data
  const kpis = data?.kpis
  const actionItems = data ? [...data.actionItems].sort((a, b) => rankOf(a) - rankOf(b)) : []
  // Read always: every robot card carries its readiness chip (2.2), and map mismatches take their reason from it.
  const robots = usePhysicalRobots()
  const mapLabelByKey = useMapLabelByKey()
  const sessions = useMappingSessions(false, autoRefresh ? REFRESH_MS : false)
  const scans = scanWork(sessions.data, data ? Date.parse(data.collectedAt) : 0)
  const [allWork, setAllWork] = useState(false)
  const work = [
    ...actionItems.map(item => <ActionItemRow key={`${item.type}-${item.targetId ?? ''}-${item.title}`} item={item} description={actionItemDescription(item, robots.data)} />),
    ...scans.map(session => <ScanWorkRow key={session.id} session={session} />),
  ]
  const workShown = Math.max(WORK_SHOWN, actionItems.filter(item => item.severity === 'DANGER').length)

  return (
    <TechnicalPage><ToneScaleProvider value={overviewToneClass}>
      <PageHeader eyebrow="Giám sát" title="Tổng quan" description="Xem tình trạng robot và xử lý việc kỹ thuật đang chờ."
        action={<>
          {data && <span className="text-[12.5px] text-[#5b6b7f]">Cập nhật lúc <span className="tabular-nums">{formatDateTime(data.collectedAt)}</span></span>}
          <LiveRefreshToggle on={autoRefresh} onToggle={() => setAutoRefresh(value => !value)} seconds={REFRESH_MS / 1000} cycleKey={dashboard.dataUpdatedAt} />
          <RefreshButton refreshing={dashboard.isFetching} onClick={() => void dashboard.refetch()} />
        </>} />

      {dashboard.isPending ? (
        <LoadingPanel label="Đang tải bảng điều khiển kỹ thuật…" />
      ) : dashboard.isError && !data ? (
        <LoadErrorPanel title={errorText(dashboard.error)} description={null} onRetry={() => void dashboard.refetch()} />
      ) : !data || !kpis ? null : (
        <div className="space-y-4">
          {dashboard.isError && <div role="alert"><Note tone="warn">Không cập nhật được số liệu mới. Các số bên dưới là lần tải thành công gần nhất lúc <strong>{formatDateTime(data.collectedAt)}</strong>, không phải trạng thái hiện tại.</Note></div>}

          {/* What is wrong, the four figures, then each robot with the work beside it. */}
          {!dashboard.isError && <HealthSummary items={actionItems} kpis={kpis} robots={robots.data} />}

          <OverviewStats kpis={kpis} actionItems={actionItems} scans={scans} robots={robots.data} />

          {/* Robots first, as the page is about them, with the fleet split under them; the rail beside them holds the
              work to do and the queues, so both columns end at about the same height. */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
            <div className="min-w-0 space-y-4">
              <RobotOverviewGrid robots={data.robots} physical={robots.data} mapLabelOf={mapLabelByKey} collectedAt={data.collectedAt}
                empty={<EmptyState variant="empty" title="Chưa có robot đang sử dụng" action={<Link to="/technical/robots" className={buttonClass('secondary', 'sm')}>Đăng ký robot</Link>} />} />
              <FleetBreakdown kpis={kpis} robots={robots.data} />
            </div>
            <div className="min-w-0 space-y-4">
              <OverviewCard label="Việc cần xử lý" title={actionTitle(actionItems, scans.length)}
                note={actionItems.length > 0 ? 'Việc nghiêm trọng xếp trước' : undefined}>
                {work.length === 0
                  ? <EmptyState variant="empty" title="Chưa có việc kỹ thuật cần xử lý" className="flex-1" />
                  : <>
                    <ul className="divide-y divide-[#f1f5f9]">{allWork ? work : work.slice(0, workShown)}</ul>
                    {work.length > workShown && (
                      <button type="button" aria-expanded={allWork} onClick={() => setAllWork(value => !value)}
                        className="border-t border-[#f1f5f9] px-[18px] py-2.5 text-left text-[13px] font-semibold text-[#285c7d] transition-colors duration-150 hover:bg-[#f1f8fe] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] focus-visible:ring-inset motion-reduce:transition-none">
                        {allWork ? 'Thu gọn' : `Xem thêm ${work.length - workShown} việc`}
                      </button>
                    )}
                  </>}
              </OverviewCard>
              <WorkQueueChart kpis={kpis} />
            </div>
          </div>

          <p className="px-1 text-xs text-[#5b6b7f]">
            Số liệu lấy từ máy chủ lúc {formatDateTime(data.collectedAt)}, {autoRefresh ? 'tự làm mới mỗi 15 giây' : 'tự làm mới đang tắt'}. Máy chủ chưa lưu lịch sử nên trang chỉ cho thấy hiện trạng, không có xu hướng.
          </p>
        </div>
      )}
    </ToneScaleProvider></TechnicalPage>
  )
}
