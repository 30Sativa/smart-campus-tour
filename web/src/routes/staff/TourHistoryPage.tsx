import { useState } from 'react'
import { ChartColumn, FileCheck2, Flag, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { FilterChips, LoadingPanel, PageHeader, Pagination, SearchField, panelClass } from '../../components/ui/ConsolePrimitives'
import { useCountUp } from '../../components/ui/console-motion'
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

/** One history total: label, the API count in sessions, and a quiet icon tile. */
function HistoryStat({ label, value, icon: Icon, tile }: { label: string; value: number | undefined; icon: LucideIcon; tile: string }) {
  const shown = useCountUp(value ?? 0)
  return (
    <div className={`${panelClass} flex justify-between gap-3 px-5 py-4`}>
      <div className="min-w-0">
        <p className="text-[12.5px] font-semibold text-[#475569]">{label}</p>
        <p className="mt-1 flex items-baseline gap-1.5">
          <b className="text-[28px] leading-[1.1] font-bold tracking-[-0.02em] text-[#0f172a] tabular-nums">{value === undefined ? '-' : shown}</b>
          <span className="text-[13px] font-medium text-[#64748b]">buổi</span>
        </p>
      </div>
      <span aria-hidden="true" className={`grid size-[45px] flex-none place-items-center rounded-xl ${tile}`}><Icon size={20} /></span>
    </div>
  )
}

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
          <Link to="/staff/engagement" className={buttonClass('secondary', 'md')}>
            <ChartColumn size={15} aria-hidden="true" />Phân tích theo kỳ
          </Link>
        }
      />

      <section aria-label="Tổng hợp lịch sử" className="grid max-w-[640px] grid-cols-2 gap-4">
        <HistoryStat label="Đã kết thúc" value={completed} icon={FileCheck2} tile="bg-[#d1fae5] text-[#047857]" />
        {/* A cancelled Tour is history, not an alarm: a quiet amber tile, the number itself stays untinted. */}
        <HistoryStat label="Đã hủy / kết thúc sớm" value={cancelled} icon={Flag} tile="bg-[#fef3c7] text-[#b45309]" />
      </section>

      <section className={`${panelClass} mt-4`} aria-label="Lịch sử Tour">
        <div className="flex min-h-[50px] flex-col gap-3 border-b border-[#eef1f4] px-3.5 py-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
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
          <SearchField value={search} onChange={value => { setSearch(value); setPage(1) }} label="Tìm kiếm lịch sử" placeholder="Tìm theo tên buổi hoặc tuyến" className="w-full sm:max-w-[340px] sm:min-w-[220px] sm:flex-1" />
        </div>
        {tours.isPending || choosing ? <div className="p-4"><LoadingPanel /></div>
          : tours.isError ? <div className="p-4"><ErrorPanel error={new Error(tourError(tours.error))} onRetry={() => void tours.refetch()} /></div>
          : tours.data.data.length === 0 ? (term.trim() ? <EmptyState variant="noMatch" title="Không tìm thấy Tour nào phù hợp với từ khóa." onClear={() => { setSearch(''); setPage(1) }} />
            : <EmptyState variant="empty" title="Chưa có tour nào trong lịch sử." />)
          : <>
            <div className="overflow-x-auto"><table className="w-full text-left" aria-label="Lịch sử Tour">
              <thead><tr>{['Tour', 'Kết quả', 'Thời gian', 'Tuyến', 'Đoàn đăng ký', 'Báo cáo'].map(label => <th key={label} scope="col" className={thClass}>{label}</th>)}</tr></thead>
              <tbody>{tours.data.data.map(tour => {
                const outcome = deriveTourOutcome(tour.state, tour.startedAt)
                return (
                  <tr key={tour.id} className={`${rowClass} border-t border-[#f1f5f9]`}>
                    <td className={tdClass}>
                      <Link to={`/staff/manage/tours/${tour.id}`} className="font-semibold text-[#1e293b] hover:text-[#2d719e] hover:underline">{tour.name}</Link>
                      {tour.endReason && <span className="mt-0.5 block max-w-xs truncate text-[12.5px] text-[#64748b]" title={tour.endReason}>{tour.endReason}</span>}
                    </td>
                    <td className={tdClass}><OutcomeBadge outcome={outcome} /></td>
                    <td className={`${tdClass} whitespace-nowrap text-[#334155] tabular-nums`}>{formatDateTime(tour.startedAt ?? tour.scheduledStartAt)}</td>
                    <td className={`${tdClass} text-[#334155]`}>{tour.routeName}</td>
                    <td className={`${tdClass} text-[#334155] tabular-nums`}>{tour.registrationCount} đoàn</td>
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
