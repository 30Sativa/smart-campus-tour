import { useMemo, useState } from 'react'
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
] as const
type Period = (typeof PERIODS)[number]['value']
const DETAIL_PAGE_SIZE = 6
const twoColumns = 'mb-4 grid min-w-0 gap-4 xl:mb-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] xl:gap-6'
const detailTable = 'w-full text-left [&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3 [&_th]:py-2.5 [&_tr>*:first-child]:pl-5 [&_tr>*:last-child]:pr-5'

/** The period ends now and starts that many days earlier; fixed when chosen, so the query key does not move every render. */
function range(days: Period, now = Date.now()) {
  return { from: new Date(now - Number(days) * 86_400_000).toISOString(), to: new Date(now).toISOString() }
}

/** ADR-0071: how viewers took part in ended Tours, per POI, with what to improve first. */
export default function EngagementPage() {
  const [params, setParams] = useSearchParams()
  const period: Period = PERIODS.find(item => item.value === params.get('period'))?.value ?? '30'
  const detail = params.get('view') === 'tours' ? 'tours' : 'pois'
  const tableSearch = params.get('q') ?? ''
  const detailPage = Math.max(1, Math.floor(Number(params.get('page')) || 1))
  const { from, to } = useMemo(() => range(period), [period])
  const update = (values: Record<string, string>, replace = false) => {
    const next = new URLSearchParams(params)
    Object.entries(values).forEach(([key, value]) => { if (value) next.set(key, value); else next.delete(key) })
    setParams(next, { replace })
  }
  const report = useEngagementOverview(from, to)
  const term = tableSearch.trim().toLocaleLowerCase('vi')
  const pois = (report.data?.pois ?? []).filter(poi => poi.name.toLocaleLowerCase('vi').includes(term))
  const tours = (report.data?.tours ?? []).filter(tour => `${tour.name} ${tour.routeName ?? ''}`.toLocaleLowerCase('vi').includes(term))
  const detailCount = detail === 'pois' ? pois.length : tours.length
  const detailPageCount = Math.max(1, Math.ceil(detailCount / DETAIL_PAGE_SIZE))
  const visiblePage = Math.min(detailPage, detailPageCount)
  const offset = (visiblePage - 1) * DETAIL_PAGE_SIZE

  return (
    <StaffPage>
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

function Suggestions({ pois }: { pois: Parameters<typeof suggestions>[0] }) {
  const [expanded, setExpanded] = useState(false)
  const items = suggestions(pois)
  const visible = expanded ? items : items.slice(0, 4)
  return (
    <section className={`${panelClass} min-w-0`} aria-label="Gợi ý cải thiện tuyến">
      <PanelHead title="Gợi ý cải thiện tuyến" description="Ưu tiên xem lại trước Tour tiếp theo." />
      {items.length === 0 ? <p className="px-5 py-4 text-sm text-muted">Chưa có điểm nào nổi bật. Cần thêm buổi để so sánh.</p>
        : <ul className="grid max-h-80 content-start overflow-y-auto px-5 py-4" tabIndex={0} aria-label="Danh sách gợi ý">{visible.map(item => (
          <li key={`${item.poi}-${item.signal}`} className="relative border-l border-[var(--eg-rule)] pb-3 pl-4 text-sm text-[var(--eg-body)] last:border-transparent last:pb-0">
            <span aria-hidden="true" className="absolute top-2 -left-[5px] size-[9px] rounded-full border-2 border-white bg-[var(--eg-accent)]" />
            <details><summary className="cursor-pointer rounded py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--eg-focus)]"><b className="mr-2 font-semibold text-[var(--eg-ink)]">{item.poi}</b><span className={`inline rounded-md border px-1.5 py-0.5 text-[11.5px] font-semibold ${SIGNAL_TONE_CLASS[SIGNAL[item.signal].tone]}`}>{SIGNAL[item.signal].label}</span></summary><p className="mt-2 pb-1 leading-6">{item.advice}</p></details>
          </li>
        ))}</ul>}
      {items.length > 4 && <div className="border-t border-[var(--eg-rule-soft)] px-5 py-2"><button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="w-full rounded-lg px-3 py-2 text-xs font-semibold text-[var(--eg-accent)] hover:bg-[var(--eg-accent-soft)] active:opacity-80 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eg-focus)]">{expanded ? 'Thu gọn gợi ý' : `Xem tất cả ${items.length} gợi ý`}</button></div>}
    </section>
  )
}
