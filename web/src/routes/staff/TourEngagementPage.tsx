import { ArrowLeft, ArrowUpRight, CheckCircle2, Eye, Lock, LogOut, MessageCircleQuestion, Route as RouteIcon } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { LoadingPanel, PageHeader, panelClass, PanelHead } from '../../components/ui/ConsolePrimitives'
import { formatDateTime, formatDuration, formatMinutesSeconds, formatTime } from '../../components/ui/date-time'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass, rowClass, tdClass, thClass } from '../../components/ui/ui-classes'
import { useTourEngagement } from '../../features/staff/engagement/engagement-api'
import {
  ActionableInsightsPanel, AudiencePanel, OutcomeBadge, PRIVACY_NOTE, SignalTags, TourTimelinePanel,
} from '../../features/staff/engagement/EngagementParts'
import { EngagementComparisonChart, QuestionDistributionChart } from '../../features/staff/engagement/EngagementCharts'
import {
  deriveTourOutcome, formatSignedDuration, percent, rate, STOP_OUTCOME_LABEL, stopSuggestions,
} from '../../features/staff/engagement/engagement-labels'
import { ErrorPanel, StaffPage } from '../../features/staff/StaffUi'
import { StatCard, statRowClass } from '../../features/staff/StatCard'

const twoColumns = 'mb-4 grid min-w-0 gap-4 xl:mb-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] xl:gap-6'

/** ADR-0071 / Workflow E (UI-18): one Tour, stop by stop: overview, timeline, POI performance and Workflow A actions. */
export default function TourEngagementPage() {
  const { tourId = '' } = useParams()
  const report = useTourEngagement(tourId)
  const back = (
    <Link to="/staff/engagement" className={`${buttonClass('ghost', 'sm')} -ml-2`}>
      <ArrowLeft size={15} aria-hidden="true" />Phân tích tương tác
    </Link>
  )

  if (report.isPending) return <StaffPage><LoadingPanel label="Đang tổng hợp tương tác…" /></StaffPage>
  if (report.isError) return <StaffPage><div className="mb-4">{back}</div><ErrorPanel error={report.error} onRetry={() => void report.refetch()} /></StaffPage>
  const data = report.data

  const outcome = deriveTourOutcome(data.state, data.startedAt, data.outcomeKind)
  const accepted = data.audience.reduce((sum, segment) => sum + segment.acceptedRows, 0)
  const joined = data.audience.reduce((sum, segment) => sum + segment.joinedRows, 0)
  const voted = data.audience.reduce((sum, segment) => sum + segment.votedRows, 0)
  const sharedAccepted = data.audience.find(segment => segment.rowType === 'SHARED_VIEWING')?.acceptedRows ?? 0
  const visitedStops = data.visitedStops ?? data.stops.filter(stop => stop.outcome === 'VISITED').length
  const skippedStops = data.skippedStops ?? data.stops.filter(stop => stop.outcome === 'SKIPPED').length
  const notReachedStops = data.notReachedStops ?? data.stops.filter(stop => stop.outcome === 'NOT_REACHED').length
  const totalStops = data.stops.length
  const votingEnabled = data.viewerChoosesNextStop ?? data.stops.some(stop => stop.ballotVoters > 0 || stop.votesReceived > 0)
  const ballotsOpened = data.ballotsOpened ?? data.stops.filter(stop => stop.ballotOpened ?? stop.ballotVoters > 0).length
  const actualDuration = data.actualDurationSeconds ?? (data.startedAt && data.endedAt
    ? Math.max(0, Math.round((Date.parse(data.endedAt) - Date.parse(data.startedAt)) / 1000))
    : null)
  const durationDiff = actualDuration != null && data.plannedDurationSeconds != null
    ? actualDuration - data.plannedDurationSeconds
    : null
  // Only versioned Tours have a RouteRevision served by `/staff/manage/routes/:routeId`.
  const routeUrl = data.routeId && data.routeRevisionId
    ? `/staff/manage/routes/${data.routeId}?revisionId=${encodeURIComponent(data.routeRevisionId)}`
    : null
  const insights = stopSuggestions(data.stops, data.routeRevisionId ? data.routeId : null, data.routeRevisionId)
  const timeline = data.timeline ?? []

  return (
    <StaffPage>
      <div id="engagement-workspace" className="mx-auto w-full min-w-0 max-w-[1440px] [font-family:var(--eg-font)]">
        <PageHeader
          eyebrow="Báo cáo Tour"
          back={{ to: '/staff/engagement', label: 'Phân tích tương tác' }}
          title={data.name}
          description={`${data.routeName ? `${data.routeName} · ` : ''}${votingEnabled ? 'Tuyến có bầu chọn' : 'Tuyến cố định'} · lịch ${formatDateTime(data.startedAt ?? data.scheduledStartAt)}`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <OutcomeBadge outcome={outcome} />
              {routeUrl && (
                <Link to={routeUrl} className={buttonClass('ghost', 'sm')}>
                  <RouteIcon size={15} aria-hidden="true" />Xem tuyến
                </Link>
              )}
              <Link to={`/staff/manage/tours/${data.tourId}`} className={buttonClass('secondary', 'sm')}>Chi tiết Tour</Link>
            </div>
          }
        />

        <p className="mb-4 flex items-start gap-2 text-xs text-muted xl:mb-6">
          <Lock size={14} aria-hidden="true" className="mt-px shrink-0" />
          <span>{PRIVACY_NOTE}{data.state === 'RUNNING' ? ' Buổi đang chạy: số liệu cập nhật mỗi 30 giây.' : ''}</span>
        </p>

        {data.endReason && (outcome === 'ENDED_EARLY' || outcome === 'CANCELLED_BEFORE_START') && (
          <div role="status" className="mb-4 rounded-xl border border-[#f3d9a8] bg-[#fff8eb] px-4 py-3 text-xs text-[#8a5a00] xl:mb-6">
            <b>{outcome === 'ENDED_EARLY' ? 'Lý do kết thúc sớm:' : 'Lý do hủy buổi:'}</b> {data.endReason}
          </div>
        )}

        {outcome === 'CANCELLED_BEFORE_START' ? (
          <section className={panelClass} aria-label="Báo cáo trống">
            <EmptyState
              variant="empty"
              title="Tour đã bị hủy trước giờ bắt đầu nên chưa có dữ liệu vận hành."
              description={`Có ${accepted} dòng mời đã được duyệt trước khi hủy${sharedAccepted > 0 ? ` (gồm ${sharedAccepted} phòng xem chung)` : ''}. Không có lượt ghé thăm POI, phiếu bầu hay câu hỏi trong buổi.`}
            />
          </section>
        ) : (
          <>
            <section aria-label="Tổng hợp buổi" className="mb-4 xl:mb-6">
              <dl className={statRowClass}>
                <StatCard
                  label="Hoàn thành tuyến"
                  value={totalStops > 0 ? `${visitedStops}/${totalStops}` : '-'}
                  unit={totalStops > 0 ? `điểm (${percent(visitedStops, totalStops)})` : undefined}
                  note={actualDuration != null
                    ? `Thời lượng ${formatDuration(actualDuration)}${data.plannedDurationSeconds != null ? ` / kế hoạch ${formatDuration(data.plannedDurationSeconds)} (${formatSignedDuration(durationDiff)})` : ''}`
                    : (skippedStops > 0 || notReachedStops > 0 ? `Bỏ qua ${skippedStops}, chưa đến ${notReachedStops}` : 'Chưa ghi nhận thời lượng')}
                  icon={CheckCircle2}
                  tone="sky"
                />
                <StatCard
                  label="Tỷ lệ vào xem"
                  value={`${joined}/${accepted}`}
                  unit={accepted > 0 ? `(${percent(joined, accepted)})` : undefined}
                  note={sharedAccepted > 0 ? `Gồm ${sharedAccepted} dòng phòng xem chung (mỗi dòng là 1 phòng)` : 'dòng mời đã mở Tour'}
                  icon={Eye}
                  tone="emerald"
                />
                <StatCard
                  label="Câu hỏi AI & bầu chọn"
                  value={data.questions.total}
                  unit="câu hỏi"
                  note={votingEnabled
                    ? (ballotsOpened > 0
                      ? `Bầu chọn: ${voted}/${joined} (${rate(data.votingParticipationRate)}) · Ngoài phạm vi: ${data.questions.outOfScope}`
                      : `Chưa mở lượt bình chọn · Ngoài phạm vi: ${data.questions.outOfScope}`)
                    : `Tại điểm dừng: ${data.questions.atStops}, ngoài phạm vi: ${data.questions.outOfScope}`}
                  icon={MessageCircleQuestion}
                  tone="indigo"
                />
                <StatCard
                  label="Rời giữa buổi"
                  value={data.viewersLeftDuringTour}
                  unit={joined > 0 ? `(${percent(data.viewersLeftDuringTour, joined)})` : undefined}
                  note="dòng rời đi trước khi Tour kết thúc"
                  icon={LogOut}
                  tone="amber"
                  warn={data.viewersLeftDuringTour > 0}
                />
              </dl>
            </section>

            <div className={twoColumns}>
              <EngagementComparisonChart ordered items={data.stops.map(stop => ({ ...stop, id: stop.stopId }))} />
              <ActionableInsightsPanel
                items={insights}
                title="Gợi ý rà soát từ buổi này"
                description="Dựa trên tín hiệu thực tế của từng điểm dừng. Mở mục tương ứng ở Workflow A nếu cần điều chỉnh."
                emptyText="Không có điểm dừng nào kích hoạt tín hiệu bất thường trong buổi này."
              />
            </div>

            <div className={`${twoColumns} xl:items-start`}>
              <AudiencePanel audience={data.audience} votingEnabled={ballotsOpened > 0} />
              <QuestionDistributionChart questions={data.questions} />
            </div>

            <div className="mb-4 xl:mb-6">
              <TourTimelinePanel events={timeline} />
            </div>

            <section className={panelClass} aria-label="Theo điểm dừng">
              <PanelHead
                title="Hiệu quả từng điểm dừng (POI)"
                description="Theo thứ tự của tuyến. Điểm chưa đến hoặc không thuộc diện bầu chọn hiển thị dấu - thay vì 0."
              />
              {data.stops.length === 0 ? (
                <EmptyState variant="empty" title="Buổi này không chạy trên phiên bản tuyến nên chưa có số liệu theo điểm dừng." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[920px] text-left [&_th]:px-2.5 [&_th]:py-2.5 [&_td]:px-2.5 [&_td]:py-2.5" aria-label="Tương tác theo điểm dừng">
                    <thead className="border-b border-[#e2e8f0]">
                      <tr>
                        {['Điểm dừng', 'Trạng thái', 'Đến lúc', 'Dừng thực tế / kế hoạch', 'Chênh lệch', 'Câu hỏi', 'Bỏ phiếu tại đây', 'Được bầu', 'Rời buổi', 'Tín hiệu', 'Rà soát'].map(label => (
                          <th key={label} scope="col" className={thClass}>{label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef1f4]">
                      {data.stops.map(stop => {
                        const visited = stop.outcome === 'VISITED'
                        const dwellDiff = stop.dwellDifferenceSeconds ?? (stop.actualDwellSeconds != null ? stop.actualDwellSeconds - stop.plannedDwellSeconds : null)
                        const diffTone = stop.signals.includes('OVER_DWELL')
                          ? 'font-semibold text-[#8a5a00]'
                          : stop.signals.includes('SHORT_DWELL')
                            ? 'font-semibold text-[#235b80]'
                            : 'text-muted'
                        const canReceiveVotes = stop.eligibleAsVoteCandidate ?? (votingEnabled && ballotsOpened > 0 && stop.plannedOrder > 1)
                        const ballotOpened = stop.ballotOpened ?? (stop.ballotVoters > 0)
                        return (
                          <tr key={stop.stopId} className={rowClass}>
                            <th scope="row" className={`${tdClass} font-semibold text-[#0f172a]`}>
                              <span className="mr-1.5 text-muted tabular-nums">{stop.plannedOrder}.</span>
                              <Link to={`/staff/manage/pois/${stop.poiId}`} className="hover:text-[#2d719e] hover:underline">
                                {stop.name}
                              </Link>
                            </th>
                            <td className={tdClass}>
                              {STOP_OUTCOME_LABEL[stop.outcome]}
                              {stop.visitOrder != null && stop.visitOrder !== stop.plannedOrder && (
                                <span className="block text-xs text-muted">đến thứ {stop.visitOrder}</span>
                              )}
                            </td>
                            <td className={`${tdClass} tabular-nums`}>{stop.arrivedAt ? formatTime(stop.arrivedAt) : '-'}</td>
                            <td className={`${tdClass} whitespace-nowrap tabular-nums`}>
                              {formatMinutesSeconds(stop.actualDwellSeconds)}
                              <span className="text-muted"> / {formatMinutesSeconds(stop.plannedDwellSeconds)}</span>
                            </td>
                            <td className={`${tdClass} whitespace-nowrap tabular-nums ${diffTone}`}>
                              {formatSignedDuration(dwellDiff)}
                            </td>
                            <td className={`${tdClass} tabular-nums`}>{visited ? stop.questions : <span className="text-muted">-</span>}</td>
                            <td className={`${tdClass} tabular-nums`}>
                              {ballotOpened ? stop.ballotVoters : <span className="text-muted" title="Không mở bình chọn tại điểm này">-</span>}
                            </td>
                            <td className={`${tdClass} tabular-nums`}>
                              {canReceiveVotes ? stop.votesReceived : <span className="text-muted" title="Điểm không thuộc diện bầu chọn">-</span>}
                            </td>
                            <td className={`${tdClass} tabular-nums`}>{visited ? stop.viewersLeft : <span className="text-muted">-</span>}</td>
                            <td className={tdClass}><SignalTags signals={stop.signals} /></td>
                            <td className={`${tdClass} whitespace-nowrap`}>
                              <Link
                                to={`/staff/manage/pois/${stop.poiId}?tab=thuyet-minh`}
                                className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#2d719e] hover:underline"
                                aria-label={`Xem thuyết minh của ${stop.name}`}
                              >
                                Thuyết minh<ArrowUpRight size={13} aria-hidden="true" />
                              </Link>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </StaffPage>
  )
}
