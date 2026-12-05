import { useState } from 'react'
import { ChartColumn } from 'lucide-react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { FilterChips, LoadingPanel, PageHeader, Pagination, SearchField, panelClass } from '../../components/ui/ConsolePrimitives'
import { KpiRow, KpiTile } from '../../components/ui/Charts'
import { formatDateTime } from '../../components/ui/date-time'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass, rowClass, tdClass, thClass } from '../../components/ui/ui-classes'
import { toursApi } from '../../features/administration/tours/api/tours'
import { tourKeys, useTours } from '../../features/administration/tours/hooks'
import { TOUR_STATE_LABEL, tourError } from '../../features/administration/tours/tour-messages'
import { useDebouncedValue } from '../../features/administration/use-debounced-value'
import { OutcomeBadge } from '../../features/staff/engagement/EngagementParts'
import { deriveTourOutcome } from '../../features/staff/engagement/engagement-labels'
import { ErrorPanel, StaffPage } from '../../features/staff/StaffUi'

const PAGE_SIZE = 20
type HistoryFilter = 'ALL' | 'COMPLETED' | 'CANCELLED'

/** Tours that have finished or were cancelled, from the live Tour list. Entry point into Workflow E reports. */
export default function TourHistoryPage() {
  // Null until a tab is clicked: then the first tab that has Tours opens, so a page with history never opens empty.
  const [picked, setPicked] = useState<HistoryFilter | null>(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const term = useDebouncedValue(search, 300)
  const total = (finished: 'COMPLETED' | 'CANCELLED') => ({
    queryKey: [...tourKeys.all, 'history-total', finished],
    queryFn: () => toursApi.list({ state: finished, page: 1, size: 1 }),
  })
  const completedTotal = useQuery(total('COMPLETED'))
  const cancelledTotal = useQuery(total('CANCELLED'))
  const completed = completedTotal.data?.pagination.totalItems
  const cancelled = cancelledTotal.data?.pagination.totalItems
  const filter: HistoryFilter = picked ?? (completed === 0 && cancelled ? 'CANCELLED' : 'COMPLETED')
  const choosing = picked === null && (completedTotal.isPending || cancelledTotal.isPending)
  const tours = useTours({
    search: term,
    state: filter === 'ALL' ? undefined : filter,
    phase: filter === 'ALL' ? 'FINISHED' : undefined,
    sort: '-scheduledStartAt',
    page,
    size: PAGE_SIZE,
  })

  return (
    <StaffPage>
      <PageHeader
        eyebrow="Lịch sử"
        title="Lịch sử Tour"
        description="Tìm và chọn một buổi đã kết thúc hoặc đã hủy để mở báo cáo hiệu quả và phân tích tương tác."
        action={
          <Link to="/staff/engagement" className={buttonClass('secondary', 'sm')}>
            <ChartColumn size={15} aria-hidden="true" />Phân tích theo kỳ
          </Link>
        }
      />

      <KpiRow label="Tổng hợp lịch sử">
        <KpiTile label="Đã kết thúc" value={completed ?? '-'} />
        {/* A cancelled Tour is history, not an alarm: the count is not tinted. */}
        <KpiTile label="Đã hủy" value={cancelled ?? '-'} />

        <KpiTile label="Đã hủy / kết thúc sớm" value={cancelled ?? '-'} />
      </KpiRow>

      <section className={`${panelClass} mt-4`} aria-label="Lịch sử Tour">
        <div className="flex flex-col gap-3 border-b border-[#f1f5f9] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <FilterChips
            label="Kết quả buổi"
            value={filter}
            onChange={value => { setPicked(value as HistoryFilter); setPage(1) }}
            options={[
              { value: 'COMPLETED', label: TOUR_STATE_LABEL.COMPLETED },
              { value: 'CANCELLED', label: TOUR_STATE_LABEL.CANCELLED },
              { value: 'ALL', label: 'Tất cả' },
            ]}
          />
          <SearchField value={search} onChange={value => { setSearch(value); setPage(1) }} label="Tìm kiếm lịch sử" placeholder="Tìm theo tên buổi hoặc tuyến" className="w-full sm:w-72" />
        </div>
        {tours.isPending || choosing ? <div className="p-4"><LoadingPanel /></div>
          : tours.isError ? <div className="p-4"><ErrorPanel error={new Error(tourError(tours.error))} onRetry={() => void tours.refetch()} /></div>
          : tours.data.data.length === 0 ? (term.trim() ? <EmptyState variant="noMatch" title="Không tìm thấy Tour nào phù hợp với từ khóa." onClear={() => { setSearch(''); setPage(1) }} />
            : <EmptyState variant="empty" title="Chưa có tour nào trong lịch sử." />)
          : <>
            <div className="overflow-x-auto"><table className="w-full text-left" aria-label="Lịch sử Tour">
              <thead className="border-b border-[#e2e8f0]"><tr>{['Tour', 'Thời gian', 'Tuyến', 'Đoàn đăng ký', 'Tương tác'].map(label => <th key={label} scope="col" className={thClass}>{label}</th>)}</tr></thead>
              <tbody className="divide-y divide-[#eef1f4]">{tours.data.data.map(tour => <tr key={tour.id} className={rowClass}>
                <td className={tdClass}><Link to={`/staff/manage/tours/${tour.id}`} className="font-semibold text-[#0f172a] hover:text-[#2d719e] hover:underline">{tour.name}</Link></td>
                <td className={`${tdClass} whitespace-nowrap`}>{formatDateTime(tour.scheduledStartAt)}</td>
                <td className={tdClass}>{tour.routeName}</td>
                <td className={`${tdClass} tabular-nums`}>{tour.registrationCount} đoàn</td>
                <td className={tdClass}><Link to={`/staff/engagement/${tour.id}`} className="text-sm font-semibold text-[#2d719e] hover:underline" aria-label={`Xem tương tác của ${tour.name}`}>Xem tương tác</Link></td>
              </tr>)}</tbody>
              <thead className="border-b border-[#e2e8f0]"><tr>{['Tour', 'Kết quả', 'Thời gian', 'Tuyến', 'Đoàn đăng ký', 'Báo cáo'].map(label => <th key={label} scope="col" className={thClass}>{label}</th>)}</tr></thead>
              <tbody className="divide-y divide-[#eef1f4]">{tours.data.data.map(tour => {
                const outcome = deriveTourOutcome(tour.state, tour.startedAt)
                return (
                  <tr key={tour.id} className={rowClass}>
                    <td className={tdClass}>
                      <Link to={`/staff/manage/tours/${tour.id}`} className="font-semibold text-[#0f172a] hover:text-[#2d719e] hover:underline">{tour.name}</Link>
                      {tour.endReason && <span className="block max-w-xs truncate text-xs text-muted" title={tour.endReason}>{tour.endReason}</span>}
                    </td>
                    <td className={tdClass}><OutcomeBadge outcome={outcome} /></td>
                    <td className={`${tdClass} whitespace-nowrap`}>{formatDateTime(tour.startedAt ?? tour.scheduledStartAt)}</td>
                    <td className={tdClass}>{tour.routeName}</td>
                    <td className={`${tdClass} tabular-nums`}>{tour.registrationCount} đoàn</td>
                    <td className={`${tdClass} whitespace-nowrap`}>
                      <Link to={`/staff/engagement/${tour.id}`} className="text-sm font-semibold text-[#2d719e] hover:underline" aria-label={`Xem báo cáo của ${tour.name}`}>
                        Xem báo cáo
                      </Link>
                    </td>
                  </tr>
                )
              })}</tbody>
            </table></div>
            <Pagination page={page} pageCount={Math.max(1, tours.data.pagination.totalPages)} total={tours.data.pagination.totalItems} pageSize={PAGE_SIZE} onPage={setPage} label="Phân trang lịch sử" />
          </>}
      </section>
    </StaffPage>
  )
}
