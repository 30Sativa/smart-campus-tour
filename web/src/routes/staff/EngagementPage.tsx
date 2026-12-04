import { useMemo, useState } from 'react'
import { ArrowUpRight, CircleCheck, Eye, Lock, LogOut, MessageCircleQuestion } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { FilterChips, LoadingPanel, PageHeader, Pagination, SearchField, panelClass, PanelHead } from '../../components/ui/ConsolePrimitives'
import { DateInput } from '../../components/ui/DateInput'
import { campusDateKey, formatDateTime, formatDuration, formatMinutesSeconds } from '../../components/ui/date-time'
import { EmptyState } from '../../components/ui/EmptyState'
import { inputClass, rowClass, tdClass, thClass } from '../../components/ui/ui-classes'
import { useEngagementOverview, type EngagementOutcomeFilter } from '../../features/staff/engagement/engagement-api'
import {
  ActionableInsightsPanel, AudiencePanel, OutcomeBadge, PRIVACY_NOTE, SignalTags,
} from '../../features/staff/engagement/EngagementParts'
import {
  EngagementComparisonChart, EngagementTrendChart, QuestionDistributionChart,
} from '../../features/staff/engagement/EngagementCharts'
import {
  decimal, deriveTourOutcome, formatSignedDuration, percent, rate, suggestions,
} from '../../features/staff/engagement/engagement-labels'
import { CalendarDays, Lock } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { FilterChips, LoadingPanel, PageHeader, Pagination, RefreshButton, SearchField, panelClass, PanelHead } from '../../components/ui/ConsolePrimitives'
import { formatDate, formatDateTime, formatMinutesSeconds } from '../../components/ui/date-time'
import { EmptyState } from '../../components/ui/EmptyState'
import { rowClass, tdClass, thClass } from '../../components/ui/ui-classes'
import { TOUR_STATE_LABEL } from '../../features/administration/tours/tour-messages'
import { useEngagementOverview } from '../../features/staff/engagement/engagement-api'
import { AudiencePanel, PRIVACY_NOTE, SignalTags } from '../../features/staff/engagement/EngagementParts'
import { EngagementComparisonChart } from '../../features/staff/engagement/EngagementCharts'
import { EngagementTourChart } from '../../features/staff/engagement/EngagementTourChart'
import { decimal, percent, rate, SIGNAL, SIGNAL_TONE_CLASS, suggestions } from '../../features/staff/engagement/engagement-labels'
import { ErrorPanel, StaffPage } from '../../features/staff/StaffUi'

const PERIODS = [
  { value: '7', label: '7 ngày' },
  { value: '30', label: '30 ngày' },
  { value: '90', label: '90 ngày' },
  { value: '365', label: '12 tháng' },
  { value: 'custom', label: 'Tùy chọn' },
] as const
type Period = (typeof PERIODS)[number]['value']

const OUTCOME_OPTIONS: Array<{ value: EngagementOutcomeFilter; label: string }> = [
  { value: '', label: 'Tất cả buổi đã chạy' },
  { value: 'COMPLETED', label: 'Hoàn thành' },
  { value: 'ENDED_EARLY', label: 'Kết thúc sớm' },
]

const DETAIL_PAGE_SIZE = 6
const MAX_RANGE_DAYS = 366
const twoColumns = 'mb-4 grid min-w-0 gap-4 xl:mb-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] xl:gap-6'
const detailTable = 'w-full text-left [&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3 [&_th]:py-2.5 [&_tr>*:first-child]:pl-5 [&_tr>*:last-child]:pr-5'

/** The period ends now and starts that many days earlier; fixed when chosen, so the query key does not move every render. */
function presetRange(days: Exclude<Period, 'custom'>, now = Date.now()) {
  return { from: new Date(now - Number(days) * 86_400_000).toISOString(), to: new Date(now).toISOString() }
}

function defaultCustomDates(now = Date.now()) {
  return { fromDate: campusDateKey(new Date(now - 29 * 86_400_000)), toDate: campusDateKey(new Date(now)) }
}

/** Converts inclusive dd/mm/yyyy-backed yyyy-mm-dd custom dates (campus UTC+07:00) into [from, to) ISO bounds. */
function customRange(fromDate: string, toDate: string): { from: string; to: string; error?: string } | null {
  if (!fromDate || !toDate) return null
  const start = new Date(`${fromDate}T00:00:00+07:00`)
  const endInclusive = new Date(`${toDate}T00:00:00+07:00`)
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(endInclusive.getTime())) return null
  const endExclusive = new Date(endInclusive.getTime() + 86_400_000)
  const diffDays = (endExclusive.getTime() - start.getTime()) / 86_400_000
  if (diffDays <= 0) return { from: '', to: '', error: 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.' }
  if (diffDays > MAX_RANGE_DAYS) return { from: '', to: '', error: `Khoảng thời gian tối đa là ${MAX_RANGE_DAYS} ngày.` }
  return { from: start.toISOString(), to: endExclusive.toISOString() }
}

/** ADR-0071 / Workflow E (UI-19): Period Analytics with filters, trends, POI comparison and Workflow A actions. */
export default function EngagementPage() {
  const [params, setParams] = useSearchParams()
  const period: Period = PERIODS.find(item => item.value === params.get('period'))?.value ?? '30'
  const detail = params.get('view') === 'tours' ? 'tours' : 'pois'
  const tableSearch = params.get('q') ?? ''
  const routeId = params.get('routeId') ?? ''
  const outcomeParam = params.get('outcome')
  const outcome: EngagementOutcomeFilter = outcomeParam === 'COMPLETED' || outcomeParam === 'ENDED_EARLY' ? outcomeParam : ''
  const defaults = useMemo(() => defaultCustomDates(), [])
  const todayKey = defaults.toDate
  const paramFrom = params.get('fromDate') ?? defaults.fromDate
  const paramTo = params.get('toDate') ?? defaults.toDate
  // Local draft keeps incomplete typed dates from snapping back to URL defaults while Staff edits dd/mm/yyyy.
  const [fromDraft, setFromDraft] = useState<string | null>(null)
  const [toDraft, setToDraft] = useState<string | null>(null)
  const fromDate = fromDraft ?? paramFrom
  const toDate = toDraft ?? paramTo
  const detailPage = Math.max(1, Math.floor(Number(params.get('page')) || 1))
  const hasFilters = Boolean(routeId || outcome)

  const update = (values: Record<string, string>, replace = false) => {
    const next = new URLSearchParams(params)
    Object.entries(values).forEach(([key, value]) => { if (value) next.set(key, value); else next.delete(key) })
    setParams(next, { replace })
  }

  const resolvedRange = useMemo(() => {
    if (period !== 'custom') return { ...presetRange(period), error: undefined }
    return customRange(fromDate, toDate) ?? { from: '', to: '', error: 'Chọn đủ ngày bắt đầu và ngày kết thúc.' }
  }, [period, fromDate, toDate])

  const queryValid = Boolean(resolvedRange.from && resolvedRange.to && !resolvedRange.error)
  const report = useEngagementOverview(resolvedRange.from, resolvedRange.to, { routeId: routeId || undefined, outcome }, queryValid)

  const term = tableSearch.trim().toLocaleLowerCase('vi')
  const pois = (report.data?.pois ?? []).filter(poi => poi.name.toLocaleLowerCase('vi').includes(term))
  const tours = (report.data?.tours ?? []).filter(tour => `${tour.name} ${tour.routeName ?? ''}`.toLocaleLowerCase('vi').includes(term))
  const detailCount = detail === 'pois' ? pois.length : tours.length
  const detailPageCount = Math.max(1, Math.ceil(detailCount / DETAIL_PAGE_SIZE))
  const visiblePage = Math.min(detailPage, detailPageCount)
  const offset = (visiblePage - 1) * DETAIL_PAGE_SIZE

  const completedCount = report.data?.completedTourCount ?? (report.data?.tours.filter(t => deriveTourOutcome(t.state, t.startedAt, t.outcomeKind) === 'COMPLETED').length ?? 0)
  const endedEarlyCount = report.data?.endedEarlyTourCount ?? (report.data?.tours.filter(t => deriveTourOutcome(t.state, t.startedAt, t.outcomeKind) === 'ENDED_EARLY').length ?? 0)
  const cancelledBeforeStartCount = report.data?.cancelledBeforeStartTourCount ?? 0
  const totalScheduledCount = report.data?.totalScheduledTourCount ?? ((report.data?.tourCount ?? 0) + cancelledBeforeStartCount)
  const totalLeft = report.data?.tours.reduce((sum, tour) => sum + tour.viewersLeft, 0) ?? 0
  const routeOptions = report.data?.routes ?? []
  const insights = report.data ? suggestions(report.data.pois) : []
  const trends = report.data?.trends ?? []

  return (
    <StaffPage>
      <div id="engagement-workspace" className="mx-auto w-full min-w-0 max-w-[1440px] [font-family:var(--eg-font)] [&_button]:min-h-8 [&_button]:min-w-8 [&_input]:border-[var(--eg-muted)] [&_input:hover]:border-[var(--eg-muted)] [&_p]:text-xs">
        <PageHeader
          eyebrow="Lịch sử"
          title="Phân tích tương tác"
          description="So sánh kết quả qua nhiều Tour, nhận diện tín hiệu POI và liên kết sang Workflow A để cải thiện các buổi tiếp theo."
          action={
            <div className="min-w-0 max-w-full [&_div[role=group]]:flex-wrap">
              <FilterChips
                label="Khoảng thời gian"
                value={period}
                options={[...PERIODS]}
                onChange={value => {
                  setFromDraft(null)
                  setToDraft(null)
                  if (value === 'custom') update({ period: 'custom', fromDate: paramFrom, toDate: paramTo, page: '' })
                  else update({ period: value, fromDate: '', toDate: '', page: '' })
                }}
              />
      <div id="engagement-workspace" className="mx-auto w-full min-w-0 max-w-[1440px] rounded-2xl border border-[var(--eg-rule)] bg-white p-4 [font-family:var(--eg-font)] sm:p-6 [&_.ct-panel]:!rounded-xl [&_.ct-panel]:!border [&_.ct-panel]:!border-[var(--eg-rule)] [&_.ct-panel]:bg-white [&_.ct-panel]:!shadow-none [&_button]:min-h-8 [&_button]:min-w-8 [&_input]:border-[var(--eg-rule)] [&_input:hover]:border-[var(--eg-muted)] [&_p]:text-xs">
      <PageHeader eyebrow="Lịch sử" title="Phân tích tương tác"
        description="Theo dõi mức độ tham gia và tìm điểm cần cải thiện cho các Tour tiếp theo."
        action={<FilterChips label="Khoảng thời gian" value={period} options={[...PERIODS]}
          onChange={value => update({ period: value, page: '' })} />} />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-[var(--eg-rule-soft)] pb-4">
        <p className="flex items-start gap-2 text-xs text-muted"><Lock size={13} aria-hidden="true" className="mt-px shrink-0" />{PRIVACY_NOTE}</p>
        <p className="flex shrink-0 items-center gap-2 text-xs text-muted"><CalendarDays size={14} aria-hidden="true" />{formatDate(from)} đến {formatDate(to)}</p>
      </div>

      {report.isPending ? <LoadingPanel label="Đang tổng hợp tương tác…" />
        : report.isError ? <ErrorPanel error={report.error} onRetry={() => void report.refetch()} />
        : report.data.tourCount === 0 ? <section className={panelClass}><EmptyState variant="empty" title="Chưa có buổi nào kết thúc trong khoảng này."
          description="Số liệu xuất hiện sau khi một Tour đã bắt đầu và kết thúc." /></section>
        : <>
          <section aria-label="Tổng hợp tương tác" className="mb-6 overflow-hidden rounded-xl border border-[var(--eg-rule)]">
            <dl className="grid grid-cols-2 divide-x divide-[var(--eg-rule)] sm:grid-cols-3 xl:grid-cols-6">
              {[
                { label: 'Buổi đã kết thúc', value: report.data.tourCount, note: report.data.truncated ? 'các buổi gần nhất' : 'trong khoảng đã chọn' },
                { label: 'Tỷ lệ vào xem', value: rate(report.data.joinRate), note: 'lời mời đã mở Tour' },
                { label: 'Câu hỏi AI', value: report.data.questions.total, note: `${report.data.questions.waitingRoom} câu ở phòng chờ` },
                { label: 'Câu hỏi AI mỗi buổi', value: decimal(report.data.questionsPerTour), note: 'trung bình mỗi Tour' },
                { label: 'Đã bầu chọn', value: report.data.audience.reduce((sum, segment) => sum + segment.votedRows, 0), note: 'dòng lời mời' },
                { label: 'Rời giữa buổi', value: report.data.tours.reduce((sum, tour) => sum + tour.viewersLeft, 0), note: 'lượt rời khi Tour chạy' },
              ].map(item => <div key={item.label} className="min-w-0 border-b border-[var(--eg-rule-soft)] px-4 py-4 xl:border-b-0">
                <dt className="truncate text-xs text-muted" title={item.label}>{item.label}</dt>
                <dd className="mt-2 text-2xl font-semibold tracking-tight text-[var(--eg-ink)] tabular-nums">{item.value}</dd>
                <dd className="mt-2 text-[11px] leading-4 text-muted">{item.note}</dd>
              </div>)}
            </dl>
          </section>

          {report.data.truncated && <p role="status" className="mb-4 text-xs text-muted">Khoảng này có nhiều buổi; toàn bộ số liệu chỉ tính các buổi gần nhất do hệ thống trả về.</p>}

          <div className="mb-6 grid min-w-0 items-stretch gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
            <EngagementComparisonChart items={report.data.pois.map(poi => ({ ...poi, id: poi.poiId }))} questions={report.data.questions} />
            <EngagementTourChart tours={report.data.tours} />
          </div>

          <section className={panelClass} aria-label="Số liệu chi tiết">
            <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-3 border-b border-[var(--eg-rule)] px-4 pt-3 sm:px-5">
              <div role="group" aria-label="Xem số liệu chi tiết" className="flex gap-5">
                {[{ value: 'pois', label: `Theo POI (${report.data.pois.length})` }, { value: 'tours', label: `Theo buổi (${report.data.tours.length})` }].map(option =>
                  <button key={option.value} type="button" aria-pressed={detail === option.value} onClick={() => update({ view: option.value === 'pois' ? '' : option.value, page: '', q: '' })}
                    className={`border-b-2 px-1 pb-3 pt-1 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--eg-focus)] ${detail === option.value ? 'border-[var(--eg-accent)] text-[var(--eg-accent)]' : 'border-transparent text-muted hover:text-[var(--eg-ink)]'}`}>{option.label}</button>)}
              </div>
              <div className="flex flex-wrap items-center gap-2 pb-3">
              <SearchField value={tableSearch} onChange={value => update({ q: value, page: '' }, true)} label="Tìm trong số liệu chi tiết"
                placeholder={detail === 'pois' ? 'Tìm điểm tham quan…' : 'Tìm tên Tour hoặc tuyến…'} className="w-full sm:w-60" />
                <RefreshButton onClick={() => void report.refetch()} refreshing={report.isFetching} />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs text-muted">
              <h2 className="font-medium text-[var(--eg-body)]">Số liệu chi tiết</h2>
              <p role="status">{detailCount} {detail === 'pois' ? 'POI' : 'buổi'}{term && ' phù hợp'}, {DETAIL_PAGE_SIZE} dòng mỗi trang</p>
            </div>
          }
        />

        <section aria-label="Bộ lọc phân tích" className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-[#e2e8f0] bg-white px-4 py-3 shadow-xs xl:mb-5">
          {period === 'custom' && (
            <>
              <label className="grid gap-1 text-xs font-medium text-[#475569]">
                Từ ngày
                <DateInput
                  value={fromDate}
                  max={todayKey}
                  onChange={value => {
                    setFromDraft(value)
                    if (value) update({ fromDate: value, page: '' })
                  }}
                  className={`${inputClass} h-9 w-36`}
                  aria-label="Từ ngày"
                />
              </label>
              <label className="grid gap-1 text-xs font-medium text-[#475569]">
                Đến ngày
                <DateInput
                  value={toDate}
                  max={todayKey}
                  onChange={value => {
                    setToDraft(value)
                    if (value) update({ toDate: value, page: '' })
                  }}
                  className={`${inputClass} h-9 w-36`}
                  aria-label="Đến ngày"
                />
              </label>
            </>
          )}
          <label className="grid min-w-[190px] gap-1 text-xs font-medium text-[#475569]">
            Kết quả buổi
            <select
              aria-label="Lọc theo kết quả buổi"
              value={outcome}
              onChange={event => update({ outcome: event.target.value, page: '' })}
              className={`${inputClass} h-9 py-1 text-xs`}
            >
              {OUTCOME_OPTIONS.map(option => <option key={option.value || 'all'} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="grid min-w-[210px] gap-1 text-xs font-medium text-[#475569]">
            Tuyến tham quan
            <select
              aria-label="Lọc theo tuyến tham quan"
              value={routeId}
              onChange={event => update({ routeId: event.target.value, page: '' })}
              className={`${inputClass} h-9 py-1 text-xs`}
            >
              <option value="">Tất cả tuyến</option>
              {routeId && !routeOptions.some(option => option.routeId === routeId) && (
                <option value={routeId}>Tuyến đang chọn</option>
              )}
              {routeOptions.map(option => <option key={option.routeId} value={option.routeId}>{option.name}</option>)}
            </select>
          </label>
          {(routeId || outcome || period === 'custom') && (
            <button
              type="button"
              onClick={() => {
                setFromDraft(null)
                setToDraft(null)
                update({ period: '30', fromDate: '', toDate: '', routeId: '', outcome: '', page: '' })
              }}
              className="ml-auto rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#2d719e] hover:bg-[#edf5fc]"
            >
              Đặt lại bộ lọc
            </button>
          )}
        </section>

        {resolvedRange.error && (
          <p role="alert" className="mb-4 rounded-xl border border-[#f5c8c2] bg-[#fff1ef] px-4 py-2.5 text-xs font-medium text-[#b23e31]">
            {resolvedRange.error}
          </p>
        )}

        <p className="mb-4 flex items-start gap-2 text-xs text-muted xl:mb-6">
          <Lock size={14} aria-hidden="true" className="mt-px shrink-0" />
          {PRIVACY_NOTE}
        </p>

        {!queryValid ? null
          : report.isPending ? <LoadingPanel label="Đang tổng hợp tương tác…" />
          : report.isError ? <ErrorPanel error={report.error} onRetry={() => void report.refetch()} />
          : report.data.tourCount === 0 ? (
            <section className={panelClass}>
              {hasFilters ? (
                <EmptyState
                  variant="noMatch"
                  title="Không có buổi nào phù hợp với bộ lọc đã chọn."
                  description={cancelledBeforeStartCount > 0
                    ? `Có ${cancelledBeforeStartCount} buổi đã hủy trước giờ chạy thuộc tuyến này nhưng chưa có buổi nào chạy và kết thúc.`
                    : 'Thử chọn tuyến khác, bỏ lọc kết quả buổi hoặc mở rộng khoảng thời gian.'}
                  onClear={() => update({ routeId: '', outcome: '', page: '' })}
                />
              ) : (
                <EmptyState
                  variant="empty"
                  title="Chưa có buổi nào kết thúc trong khoảng này."
                  description={cancelledBeforeStartCount > 0
                    ? `Có ${cancelledBeforeStartCount} buổi đã hủy trước giờ chạy trong khoảng thời gian này. Số liệu tương tác chỉ tính cho các buổi đã bắt đầu và kết thúc.`
                    : 'Số liệu xuất hiện sau khi một Tour đã bắt đầu và kết thúc.'}
                />
              )}
            </section>
          ) : (
            <>
              <section aria-label="Tổng hợp tương tác" className="mb-4 xl:mb-6">
                <dl className={statRowClass}>
                  <StatCard
                    label="Buổi trong kỳ"
                    value={report.data.tourCount}
                    unit={cancelledBeforeStartCount > 0 ? `/ ${totalScheduledCount} lịch` : 'đã chạy'}
                    note={report.data.truncated
                      ? 'chỉ tính các buổi gần nhất'
                      : `${completedCount} hoàn thành${endedEarlyCount > 0 ? `, ${endedEarlyCount} kết thúc sớm` : ''}${cancelledBeforeStartCount > 0 ? `, ${cancelledBeforeStartCount} hủy trước giờ` : ''}${report.data.completionRate != null ? ` · Hoàn thành ${rate(report.data.completionRate)}` : ''}`}
                    icon={CircleCheck}
                    tone="sky"
                  />
                  <StatCard
                    label="Tỷ lệ vào xem"
                    value={rate(report.data.joinRate)}
                    note={report.data.votingTourCount && report.data.votingTourCount > 0
                      ? `dòng mời đã mở · Bầu chọn: ${rate(report.data.votingParticipationRate)} (${report.data.votingTourCount} buổi có bầu)`
                      : 'dòng mời đã mở Tour'}
                    icon={Eye}
                    tone="emerald"
                  />
                  <StatCard
                    label="Câu hỏi AI mỗi buổi"
                    value={decimal(report.data.questionsPerTour)}
                    note={`${report.data.questions.total} câu, ${report.data.questions.waitingRoom} ở phòng chờ, ${report.data.questions.outOfScope} ngoài phạm vi`}
                    icon={MessageCircleQuestion}
                    tone="indigo"
                  />
                  <StatCard
                    label="Rời giữa buổi"
                    value={totalLeft}
                    note={report.data.averageDwellSeconds != null
                      ? `lượt rời · Dừng TB ${formatMinutesSeconds(report.data.averageDwellSeconds)} / ${formatMinutesSeconds(report.data.averagePlannedDwellSeconds)}`
                      : 'lượt rời khi Tour đang chạy'}
                    icon={LogOut}
                    tone="amber"
                    warn={totalLeft > 0}
                  />
                </dl>
              </section>

              {report.data.truncated && (
                <p role="status" className="mb-4 text-xs text-muted">
                  Khoảng này có nhiều buổi; toàn bộ số liệu chỉ tính các buổi gần nhất do hệ thống trả về.
                </p>
              )}

              <div className={twoColumns}>
                <EngagementComparisonChart items={report.data.pois.map(poi => ({ ...poi, id: poi.poiId }))} />
                <ActionableInsightsPanel
                  items={insights}
                  title="Gợi ý cải thiện tuyến"
                  description="Ưu tiên xem lại trước Tour tiếp theo. Mở trực tiếp POI, thuyết minh hoặc tuyến ở Workflow A."
                  emptyText="Chưa có điểm nào nổi bật. Cần thêm buổi để so sánh."
                />
              </div>

              {trends.length > 0 && (
                <div className="mb-4 xl:mb-6">
                  <EngagementTrendChart points={trends} />
                </div>
              )}

              <div className={`${twoColumns} xl:items-start`}>
                <AudiencePanel audience={report.data.audience} votingEnabled={(report.data.votingTourCount ?? 0) > 0} />
                <QuestionDistributionChart questions={report.data.questions} />
              </div>

              <section className={panelClass} aria-label="Số liệu chi tiết">
                <PanelHead
                  title="Số liệu chi tiết"
                  description={detail === 'pois'
                    ? 'Theo POI, sắp xếp theo số câu hỏi mỗi lượt đến. POI chưa từng được ghé thăm hiển thị dấu - thay vì 0.'
                    : 'Theo buổi. Mở một buổi để xem báo cáo chi tiết và diễn biến theo từng điểm dừng.'}
                  action={
                    <FilterChips
                      label="Xem số liệu chi tiết"
                      value={detail}
                      onChange={value => update({ view: value === 'pois' ? '' : value, page: '', q: '' })}
                      options={[
                        { value: 'pois', label: `Theo POI (${report.data.pois.length})` },
                        { value: 'tours', label: `Theo buổi (${report.data.tours.length})` },
                      ]}
                    />
                  }
                />
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--eg-rule-soft)] px-5 py-3">
                  <SearchField
                    value={tableSearch}
                    onChange={value => update({ q: value, page: '' }, true)}
                    label="Tìm trong số liệu chi tiết"
                    placeholder={detail === 'pois' ? 'Tìm điểm tham quan…' : 'Tìm tên Tour hoặc tuyến…'}
                    className="w-full sm:max-w-sm"
                  />
                  <p role="status" className="text-xs text-muted">
                    {detailCount} {detail === 'pois' ? 'POI' : 'buổi'}{term && ' phù hợp'}, {DETAIL_PAGE_SIZE} dòng mỗi trang
                  </p>
                </div>

                {detail === 'pois' ? (
                  <>
                    {pois.length === 0 ? (
                      <EmptyState variant={term ? 'noMatch' : 'empty'} title={term ? 'Không tìm thấy POI phù hợp.' : 'Các buổi trong khoảng này chưa đi qua POI nào.'} />
                    ) : (
                      <div className="overflow-x-auto">
                        <table className={`${detailTable} min-w-[920px]`} aria-label="Tương tác theo POI">
                          <thead className="border-b border-[var(--eg-rule)]">
                            <tr>
                              {['POI', 'Lượt đến / bỏ qua', 'Câu hỏi', 'Hỏi/lượt', 'Dừng thực tế / kế hoạch', 'Được bầu', 'Rời buổi', 'Tín hiệu', 'Rà soát'].map(label => (
                                <th key={label} scope="col" className={`${thClass} ${label === 'POI' ? 'sticky left-0 z-10 bg-[var(--eg-ground)]' : ''}`}>{label}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--eg-rule-soft)]">
                            {pois.slice(offset, offset + DETAIL_PAGE_SIZE).map(poi => {
                              const diff = poi.averageDwellDifferenceSeconds ?? (poi.averageDwellSeconds != null && poi.averagePlannedDwellSeconds != null
                                ? poi.averageDwellSeconds - poi.averagePlannedDwellSeconds : null)
                              const notReached = poi.notReached ?? 0
                              const voteEligible = poi.voteEligibleTours == null ? true : poi.voteEligibleTours > 0
                              return (
                                <tr key={poi.poiId} className={rowClass}>
                                  <th scope="row" className={`${tdClass} sticky left-0 bg-[var(--eg-paper)] font-semibold text-[var(--eg-ink)]`}>
                                    <Link to={`/staff/manage/pois/${poi.poiId}`} className="hover:text-[var(--eg-accent)] hover:underline">
                                      {poi.name}
                                    </Link>
                                  </th>
                                  <td className={`${tdClass} tabular-nums`}>
                                    <span>{poi.visits}/{poi.tours}</span>
                                    {poi.skips > 0 && <span className="block text-xs text-muted">bỏ qua {poi.skips} ({rate(poi.skipRate ?? (poi.tours > 0 ? poi.skips / poi.tours : null))})</span>}
                                    {notReached > 0 && <span className="block text-xs text-muted">chưa tới {notReached}</span>}
                                  </td>
                                  <td className={`${tdClass} tabular-nums`}>{poi.visits > 0 ? poi.questions : <span className="text-muted">-</span>}</td>
                                  <td className={`${tdClass} tabular-nums`}>{poi.visits > 0 ? decimal(poi.questionsPerVisit) : <span className="text-muted">-</span>}</td>
                                  <td className={`${tdClass} whitespace-nowrap tabular-nums`}>
                                    {formatMinutesSeconds(poi.averageDwellSeconds)}
                                    <span className="text-muted"> / {formatMinutesSeconds(poi.averagePlannedDwellSeconds)}</span>
                                    {diff != null && <span className="block text-xs text-muted">{formatSignedDuration(diff)}</span>}
                                  </td>
                                  <td className={`${tdClass} tabular-nums`}>
                                    {voteEligible ? poi.votesReceived : <span className="text-muted" title="Chưa từng thuộc diện bầu chọn">-</span>}
                                  </td>
                                  <td className={`${tdClass} tabular-nums`}>
                                    {poi.visits > 0 ? (
                                      <>
                                        {poi.viewersLeft}
                                        {poi.dropOffRate != null && poi.viewersLeft > 0 && <span className="ml-1 text-xs text-muted">({rate(poi.dropOffRate)})</span>}
                                      </>
                                    ) : <span className="text-muted">-</span>}
                                  </td>
                                  <td className={tdClass}><SignalTags signals={poi.signals} /></td>
                                  <td className={`${tdClass} whitespace-nowrap`}>
                                    <Link
                                      to={`/staff/manage/pois/${poi.poiId}?tab=thuyet-minh`}
                                      className="inline-flex items-center gap-0.5 text-xs font-semibold text-[var(--eg-accent)] hover:underline"
                                      aria-label={`Xem thuyết minh của ${poi.name}`}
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
                    <Pagination page={visiblePage} pageCount={detailPageCount} total={pois.length} pageSize={DETAIL_PAGE_SIZE} onPage={value => update({ page: String(value) })} label="Phân trang POI" />
                  </>
                ) : (
                  <>
                    {tours.length === 0 ? (
                      <EmptyState variant="noMatch" title="Không tìm thấy buổi phù hợp." />
                    ) : (
                      <div className="overflow-x-auto">
                        <table className={`${detailTable} min-w-[780px]`} aria-label="Tương tác từng buổi">
                          <thead className="border-b border-[var(--eg-rule)]">
                            <tr>
                              {['Tour', 'Bắt đầu', 'Kết quả', 'Thời lượng', 'Điểm đến', 'Vào xem', 'Câu hỏi', 'Rời buổi'].map(label => (
                                <th key={label} scope="col" className={`${thClass} ${label === 'Tour' ? 'sticky left-0 z-10 bg-[var(--eg-ground)]' : ''}`}>{label}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--eg-rule-soft)]">
                            {tours.slice(offset, offset + DETAIL_PAGE_SIZE).map(tour => {
                              const tourOutcome = deriveTourOutcome(tour.state, tour.startedAt, tour.outcomeKind)
                              return (
                                <tr key={tour.tourId} className={rowClass}>
                                  <td className={`${tdClass} sticky left-0 bg-[var(--eg-paper)]`}>
                                    <Link to={`/staff/engagement/${tour.tourId}`} className="line-clamp-2 max-w-60 break-words font-semibold text-[var(--eg-ink)] hover:text-[var(--eg-accent)] hover:underline">{tour.name}</Link>
                                    {tour.routeName && <span className="line-clamp-2 max-w-60 break-words text-xs text-muted">{tour.routeName}</span>}
                                    {(tour.name.length > 45 || (tour.routeName?.length ?? 0) > 45) && (
                                      <details className="mt-1 max-w-60 text-xs text-muted">
                                        <summary className="w-fit cursor-pointer rounded py-1 text-[var(--eg-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--eg-focus)]">Tên đầy đủ</summary>
                                        <div className="mt-1 space-y-1 whitespace-normal break-words leading-5">
                                          <p>{tour.name}</p>
                                          {tour.routeName && <p>{tour.routeName}</p>}
                                        </div>
                                      </details>
                                    )}
                                  </td>
                                  <td className={`${tdClass} whitespace-nowrap`}>{formatDateTime(tour.startedAt)}</td>
                                  <td className={tdClass}><OutcomeBadge outcome={tourOutcome} /></td>
                                  <td className={`${tdClass} whitespace-nowrap tabular-nums`}>{formatDuration(tour.actualDurationSeconds)}</td>
                                  <td className={`${tdClass} whitespace-nowrap tabular-nums`}>
                                    {tour.totalStops ? `${tour.visitedStops ?? 0}/${tour.totalStops}` : '-'}
                                  </td>
                                  <td className={`${tdClass} tabular-nums`}>{tour.joinedRows}/{tour.acceptedRows} <span className="text-muted">({percent(tour.joinedRows, tour.acceptedRows)})</span></td>
                                  <td className={`${tdClass} tabular-nums`}>{tour.questions}</td>
                                  <td className={`${tdClass} tabular-nums`}>{tour.viewersLeft}</td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <Pagination page={visiblePage} pageCount={detailPageCount} total={tours.length} pageSize={DETAIL_PAGE_SIZE} onPage={value => update({ page: String(value) })} label="Phân trang buổi" />
                  </>
                )}
              </section>
            </>
          )}

            {detail === 'pois' ? <>
              {pois.length === 0 ? <EmptyState variant={term ? 'noMatch' : 'empty'} title={term ? 'Không tìm thấy POI phù hợp.' : 'Các buổi trong khoảng này chưa đi qua POI nào.'} />
                : <div className="overflow-x-auto"><table className={`${detailTable} min-w-[760px]`} aria-label="Tương tác theo POI">
                  <thead className="border-b border-[var(--eg-rule)]"><tr>
                    {['POI', 'Lượt đến', 'Câu hỏi', 'Hỏi/lượt', 'Dừng thực tế', 'Được bầu', 'Rời buổi', 'Nhận xét'].map(label => <th key={label} scope="col" className={`${thClass} ${label === 'POI' ? 'sticky left-0 z-10 bg-[var(--eg-ground)]' : ''}`}>{label}</th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-[var(--eg-rule-soft)]">{pois.slice(offset, offset + DETAIL_PAGE_SIZE).map(poi => (
                    <tr key={poi.poiId} className={rowClass}>
                      <th scope="row" className={`${tdClass} sticky left-0 bg-[var(--eg-paper)] font-semibold text-[var(--eg-ink)]`}>{poi.name}</th>
                      <td className={`${tdClass} tabular-nums`}>{poi.visits}{poi.skips > 0 && <span className="text-muted"> (bỏ qua {poi.skips})</span>}</td>
                      <td className={`${tdClass} tabular-nums`}>{poi.questions}</td>
                      <td className={`${tdClass} tabular-nums`}>{decimal(poi.questionsPerVisit)}</td>
                      <td className={`${tdClass} whitespace-nowrap tabular-nums`}>{formatMinutesSeconds(poi.averageDwellSeconds)}
                        <span className="text-muted"> / {formatMinutesSeconds(poi.averagePlannedDwellSeconds)}</span></td>
                      <td className={`${tdClass} tabular-nums`}>{poi.votesReceived}</td>
                      <td className={`${tdClass} tabular-nums`}>{poi.viewersLeft}</td>
                      <td className={tdClass}><SignalTags signals={poi.signals} /></td>
                    </tr>
                  ))}</tbody>
                </table></div>}
              <Pagination page={visiblePage} pageCount={detailPageCount} total={pois.length} pageSize={DETAIL_PAGE_SIZE} onPage={value => update({ page: String(value) })} label="Phân trang POI" />
            </> : <>
              {tours.length === 0 ? <EmptyState variant="noMatch" title="Không tìm thấy buổi phù hợp." /> : <div className="overflow-x-auto"><table className={`${detailTable} min-w-[640px]`} aria-label="Tương tác từng buổi">
                <thead className="border-b border-[var(--eg-rule)]"><tr>
                  {['Tour', 'Bắt đầu', 'Kết quả', 'Vào xem', 'Câu hỏi', 'Rời buổi'].map(label => <th key={label} scope="col" className={`${thClass} ${label === 'Tour' ? 'sticky left-0 z-10 bg-[var(--eg-ground)]' : ''}`}>{label}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-[var(--eg-rule-soft)]">{tours.slice(offset, offset + DETAIL_PAGE_SIZE).map(tour => (
                  <tr key={tour.tourId} className={rowClass}>
                    <td className={`${tdClass} sticky left-0 bg-[var(--eg-paper)]`}>
                      <Link to={`/staff/engagement/${tour.tourId}`} className="line-clamp-2 max-w-60 break-words font-semibold text-[var(--eg-ink)] hover:text-[var(--eg-accent)] hover:underline">{tour.name}</Link>
                      {tour.routeName && <span className="line-clamp-2 max-w-60 break-words text-xs text-muted">{tour.routeName}</span>}
                      {(tour.name.length > 45 || (tour.routeName?.length ?? 0) > 45) && <details className="mt-1 max-w-60 text-xs text-muted"><summary className="w-fit cursor-pointer rounded py-1 text-[var(--eg-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--eg-focus)]">Tên đầy đủ</summary><div className="mt-1 space-y-1 whitespace-normal break-words leading-5"><p>{tour.name}</p>{tour.routeName && <p>{tour.routeName}</p>}</div></details>}
                    </td>
                    <td className={`${tdClass} whitespace-nowrap`}>{formatDateTime(tour.startedAt)}</td>
                    <td className={tdClass}>{TOUR_STATE_LABEL[tour.state as keyof typeof TOUR_STATE_LABEL] ?? tour.state}</td>
                    <td className={`${tdClass} tabular-nums`}>{tour.joinedRows}/{tour.acceptedRows} <span className="text-muted">({percent(tour.joinedRows, tour.acceptedRows)})</span></td>
                    <td className={`${tdClass} tabular-nums`}>{tour.questions}</td>
                    <td className={`${tdClass} tabular-nums`}>{tour.viewersLeft}</td>
                  </tr>
                ))}</tbody>
              </table></div>}
              <Pagination page={visiblePage} pageCount={detailPageCount} total={tours.length} pageSize={DETAIL_PAGE_SIZE} onPage={value => update({ page: String(value) })} label="Phân trang buổi" />
            </>}
          </section>
          <div className={`${twoColumns} mt-6 xl:items-start`}>
            <AudiencePanel audience={report.data.audience} />
            <Suggestions pois={report.data.pois} />
          </div>
        </>}
      </div>
    </StaffPage>
  )
}
