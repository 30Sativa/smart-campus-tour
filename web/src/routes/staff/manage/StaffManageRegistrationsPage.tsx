import { useNavigate, useSearchParams } from 'react-router'
import { FilterBar, FilterChips, LoadErrorPanel, PageHeader, Pagination, SearchField, panelClass } from '../../../components/ui/ConsolePrimitives'
import { ActiveFilters, FilterPopover, type FilterCondition } from '../../../components/ui/FilterPopover'
import { DateInput } from '../../../components/ui/DateInput'
import { isoToDisplay } from '../../../components/ui/date-time'
import { EmptyState } from '../../../components/ui/EmptyState'
import { buttonClass, inputClass, rowClass, tdClass, thClass } from '../../../components/ui/ui-classes'
import { usePendingReviewCount, useRegistrationReviews } from '../../../features/administration/registrations/hooks'
import { ReviewDrawer } from '../../../features/administration/registrations/components/ReviewDrawer'
import { dateBoundary, endedTourLabel, expiryLabel, pendingExpiresAt, reviewTime } from '../../../features/administration/registrations/presentation'
import { ReviewStateBadge } from '../../../features/administration/registrations/components/ReviewStateBadge'
import { isRegistrationState, REGISTRATION_STATE_LABEL, REGISTRATION_STATES, type RegistrationState } from '../../../features/registrations/registration-state'
import type { ReviewSummary } from '../../../features/administration/registrations/types'
import { useReviewParam } from '../../../features/administration/use-review-param'
import { Waited } from '../../../features/administration/registrations/components/Waited'
import { useNow } from '../../../components/ui/use-now'
import { Notice } from '../../../components/ui/Notice'
import { EmailChangeQueueRow, WorkKind } from '../../../features/administration/registrations/components/EmailChangeQueue'
import { useEmailChangeQueue } from '../../../features/administration/registrations/use-email-change-queue'
import { ConsolePage } from '../../../components/ui/ConsolePage'
import { SkeletonRows } from '../../../components/ui/ConsoleTable'

/** The demo's field label: 12px semibold above its input. */
const fieldLabel = 'block text-xs font-semibold text-[#475569]'

/** Only a submitted registration of a Tour not yet ended or cancelled still has a decision to make. */
// A decision is left on a submitted registration, or on an approved one with rows added since (the same rows the "Chờ duyệt" queue keeps).
const awaitsReview = (reg: Pick<ReviewSummary, 'state' | 'tourState' | 'pendingRowCount'>) =>
  (reg.state === 'SUBMITTED' || (reg.state === 'APPROVED' && (reg.pendingRowCount ?? 0) > 0)) && endedTourLabel(reg.tourState) === null

export default function StaffManageRegistrationsPage({ mode }: { mode: 'pending' | 'all' }) {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { reviewId, open, close } = useReviewParam()
  const now = useNow(30_000)
  const search = params.get('q') ?? ''
  const requestedState = (params.get('state') ?? '').toUpperCase()
  const state = mode === 'pending' ? 'SUBMITTED' : isRegistrationState(requestedState) ? requestedState : undefined
  // "Chờ duyệt" is the review queue (`/pending`); `?state=SUBMITTED` asks the server for the same list.
  const pending = state === 'SUBMITTED'
  const requestedPage = Number(params.get('page') ?? 1)
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1
  // Newest submissions lead by default; "Gửi trước duyệt trước" stays one choice away.
  const sort = params.get('sort') ?? '-submittedAt'
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  // ISO calendar dates compare as text; an inverted range is explained here instead of failing as a load error.
  const invalidRange = Boolean(from && to && from > to)
  const tourId = params.get('tourId') ?? ''
  // "No match" only while a search or filter narrows the list; otherwise there is simply nothing yet.
  const filtering = Boolean(search.trim() || from || to || tourId || (!pending && state))
  const query = useRegistrationReviews({ search: search.trim() || undefined, state, page, size: 10, sort,
    tourId: tourId || undefined, from: dateBoundary(from), to: dateBoundary(to, true) }, !invalidRange)
  const update = (changes: Record<string, string | null>) => setParams(current => {
    const next = new URLSearchParams(current)
    next.delete('page')
    for (const [key, value] of Object.entries(changes)) { if (value) next.set(key, value); else next.delete(key) }
    return next
  }, { replace: true })
  const rows = query.data?.data ?? []
  // "Chờ duyệt" is every decision Staff owe: submitted registrations and pending email changes, which belong to
  // approved registrations and would otherwise only show inside each one. They lead page 1 in the chosen order.
  const emailQueue = useEmailChangeQueue({ search, tourId, from: dateBoundary(from), to: dateBoundary(to, true), newestFirst: sort.startsWith('-') })
  const emailRows = pending && page === 1 && !invalidRange ? emailQueue.items : []
  // The shell's badge already reads the waiting count, so the chip repeats it without another request.
  const pendingCount = usePendingReviewCount({ fetch: false })
  // A list opened from one Tour names it once a row shows it; the chip removes the filter.
  const tourName = tourId ? rows.find(reg => reg.tourId === tourId)?.tourName : undefined
  const total = query.data?.pagination.totalItems ?? 0
  const sharedParams = new URLSearchParams(params)
  for (const key of ['page', 'state', 'review']) sharedParams.delete(key)
  const sharedSearch = sharedParams.size ? `?${sharedParams}` : ''
  // What the "Lọc" popup owns, printed under the toolbar so a narrowed list says why.
  // The list is filtered on the server, so no condition can say how many rows it hides.
  const conditions: FilterCondition[] = [
    from ? { id: 'from', label: `Tour từ ${isoToDisplay(from)}`, onRemove: () => update({ from: null }) } : null,
    to ? { id: 'to', label: `Tour đến ${isoToDisplay(to)}`, onRemove: () => update({ to: null }) } : null,
    tourId ? { id: 'tour', label: `Tour: ${tourName ?? 'đã chọn'}`, onRemove: () => update({ tourId: null }) } : null,
  ].filter((condition): condition is FilterCondition => condition !== null)
  const clearPopupFilters = () => update({ from: null, to: null, tourId: null })
  const stateSearch = (value: string | null) => {
    const next = new URLSearchParams(sharedParams)
    if (value) next.set('state', value)
    return next.size ? `?${next}` : ''
  }
  return <ConsolePage>
    <PageHeader eyebrow="Tour & đăng ký" title="Đăng ký đoàn"
      description="Mở một đăng ký để xét duyệt từng dòng lời mời." />
    <section className={panelClass} aria-label="Danh sách đăng ký">
      <FilterBar
        search={<SearchField value={search} onChange={q => update({ q: q || null })} label="Tìm theo trường, đoàn, đại diện hoặc Tour" placeholder="Tìm trường, đoàn, đại diện, Tour…" className="w-full" />}
        /* One row: "Chờ duyệt" keeps its own address, the other states filter the full list. The API has no per-state totals; only "Chờ duyệt" repeats the sidebar's waiting count. */
        primary={<FilterChips<RegistrationState | 'all'> label="Lọc trạng thái đăng ký" value={state ?? 'all'} onChange={value => value === 'SUBMITTED'
          ? navigate(`/staff/manage/registrations/pending${sharedSearch}`)
          : navigate(`/staff/manage/registrations${stateSearch(value === 'all' ? null : value)}`)}
          options={[...REGISTRATION_STATES.map(key => ({ value: key, label: REGISTRATION_STATE_LABEL[key].label, count: key === 'SUBMITTED' && pendingCount !== null ? pendingCount + emailQueue.total : undefined })), { value: 'all', label: 'Tất cả' }]} />}
        trailing={<>
          <FilterPopover title="Lọc đăng ký" description="Theo thời gian Tour" activeCount={conditions.length}
            resultCount={query.data && !invalidRange ? total : undefined} resultNoun="đăng ký" onReset={clearPopupFilters}>
            <label className={fieldLabel}><span className="mb-1 block">Tour từ ngày</span><DateInput className={inputClass} value={from} onChange={value => update({ from: value || null })} /></label>
            <label className={fieldLabel}><span className="mb-1 block">Tour đến ngày</span><DateInput className={inputClass} value={to} onChange={value => update({ to: value || null })} /></label>
            {tourId && <div>
              <p className={fieldLabel}>Tour đang lọc</p>
              <p className="mt-1 truncate text-[13px] font-semibold text-[#334155]">{tourName ?? 'Tour đã chọn'}</p>
              <button type="button" onClick={() => update({ tourId: null })} className={`${buttonClass('ghost', 'sm')} -ml-2 mt-0.5`}>Bỏ lọc theo Tour</button>
            </div>}
          </FilterPopover>
          <label className={fieldLabel}><span className="sr-only">Sắp xếp</span><select className={`${inputClass} min-h-8 py-1 text-[13px] font-normal sm:w-auto`} aria-label="Sắp xếp" value={sort} onChange={e => update({ sort: e.target.value })}>
            <option value="submittedAt">Gửi trước duyệt trước</option><option value="-submittedAt">Mới gửi trước</option><option value="-updatedAt">Mới cập nhật trước</option><option value="groupName">Tên đoàn</option>
          </select></label>
        </>}
        conditions={<ActiveFilters conditions={conditions} onClearAll={clearPopupFilters} />}
        /* Every time in the table is campus time; said once here instead of on its own line above the rows. */
        note="Giờ Việt Nam (UTC+7)"
      />
      {invalidRange ? <div className="p-4"><Notice tone="warn">Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.</Notice></div>
        : query.isError ? <div className="p-4"><LoadErrorPanel title="Không thể tải danh sách đăng ký." onRetry={() => void query.refetch()} /></div>
        : query.isLoading ? <SkeletonRows rows={5} label="Đang tải đăng ký" /> : rows.length === 0 && emailRows.length === 0 ? (page > 1 ? <EmptyState variant="empty" title="Trang này không còn đăng ký nào." action={<button type="button" className={buttonClass('secondary', 'sm')} onClick={() => update({ page: null })}>Về trang đầu</button>} />
          : filtering ? <EmptyState variant="noMatch" onClear={() => update({ q: null, from: null, to: null, tourId: null, state: null })} />
          : <EmptyState variant="empty" title={pending ? 'Chưa có đăng ký nào chờ duyệt.' : 'Chưa có đăng ký nào.'} />)
          : <>{pending && emailQueue.isError && <div className="px-4 pt-2.5"><Notice tone="danger" action={<button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void emailQueue.refetch()}>Thử lại</button>}>Không tải được yêu cầu đổi email.</Notice></div>}
          <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left" aria-label="Đăng ký từ đại diện">
            <thead><tr>{['Đoàn / Trường', 'Tour', 'Đại diện', 'Dòng lời mời', pending ? 'Đã chờ' : 'Trạng thái', ''].map((label, i) => <th key={i} scope="col" className={i === 5 ? `${thClass} sticky right-0` : thClass}>{label ? label : <span className="sr-only">Thao tác</span>}</th>)}</tr></thead>
            <tbody className="[&>tr]:border-t [&>tr]:border-[#f1f5f9]">{emailRows.map(item => <EmailChangeQueueRow key={item.request.id} item={item} onOpen={open} />)}{rows.map(reg => <tr key={reg.id} onClick={() => open(reg.id)} className={`${rowClass} cursor-pointer`}>
              <td className={tdClass}><p className="font-semibold text-[#1e293b]">{reg.groupName}</p><p className="text-[12.5px] text-[#64748b]">{reg.schoolName}</p>{pending && <WorkKind kind={reg.state === 'APPROVED' ? 'rows' : 'registration'} />}</td>
              <td className={`${tdClass} text-[#334155]`}><p>{reg.tourName}</p><p className="text-[12.5px] text-[#64748b]">{reviewTime(reg.tourScheduledStartAt)}</p>{endedTourLabel(reg.tourState) && <span className="mt-1 inline-flex rounded-full border border-[#e2e8f0] bg-[#f1f5f9] px-2 py-px text-[11px] font-semibold whitespace-nowrap text-[#475569]">{endedTourLabel(reg.tourState)}</span>}{reg.state === 'SUBMITTED' && expiryLabel(pendingExpiresAt(reg.tourScheduledStartAt), now) && <p className="text-[12.5px] text-[#92400e]">{expiryLabel(pendingExpiresAt(reg.tourScheduledStartAt), now)}</p>}</td>
              <td className={`${tdClass} text-[#334155]`}>{reg.representativeName}</td><td className={`${tdClass} text-[#334155] tabular-nums`}>{reg.rowCount}</td>
              <td className={tdClass}>{pending ? <Waited since={reg.submittedAt} /> : <ReviewStateBadge state={reg.state} pendingRows={reg.pendingRowCount} />}</td>
              <td className={`${tdClass} sticky right-0 bg-white text-right`}><button type="button" onClick={(event) => { event.stopPropagation(); open(reg.id) }} className={buttonClass(awaitsReview(reg) ? 'secondary' : 'ghost', 'sm')}>{awaitsReview(reg) ? 'Xem & duyệt' : 'Xem'}<span className="sr-only"> {reg.groupName}</span></button></td>
            </tr>)}</tbody>
          </table></div></>}
      {query.data && !query.isError && !invalidRange && <Pagination page={page} pageCount={Math.max(1, query.data.pagination.totalPages)} total={total} pageSize={10}
        onPage={value => update({ page: String(value) })} label="Phân trang đăng ký" />}
    </section>
    {reviewId && <ReviewDrawer key={reviewId} id={reviewId} onClose={close} />}
  </ConsolePage>
}
