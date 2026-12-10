import { X } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router'
import { FilterChips, LoadErrorPanel, PageHeader, Pagination, SearchField, panelClass } from '../../../components/ui/ConsolePrimitives'
import { DateInput } from '../../../components/ui/DateInput'
import { EmptyState } from '../../../components/ui/EmptyState'
import { buttonClass, inputClass, rowClass, tdClass, thClass } from '../../../components/ui/ui-classes'
import { AdminPage, SkeletonRows } from '../../../features/administration/AdminUi'
import { usePendingReviewCount, useRegistrationReviews } from '../../../features/administration/registrations/hooks'
import { ReviewDrawer } from '../../../features/administration/registrations/components/ReviewDrawer'
import { dateBoundary, endedTourLabel, expiryLabel, pendingExpiresAt, reviewTime } from '../../../features/administration/registrations/presentation'
import { ReviewStateBadge } from '../../../features/administration/registrations/components/ReviewStateBadge'
import { isRegistrationState, REGISTRATION_STATE_LABEL, REGISTRATION_STATES, type RegistrationState } from '../../../features/registrations/registration-state'
import type { ReviewSummary } from '../../../features/administration/registrations/types'
import { useReviewParam } from '../../../features/administration/use-review-param'
import { Waited } from '../../../features/administration/registrations/components/Waited'
import { useNow } from '../../../features/staff/use-now'
import { Notice } from '../../../components/ui/Notice'
import { EmailChangeQueueRow, WorkKind } from '../../../features/administration/registrations/components/EmailChangeQueue'
import { useEmailChangeQueue } from '../../../features/administration/registrations/use-email-change-queue'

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
  const stateSearch = (value: string | null) => {
    const next = new URLSearchParams(sharedParams)
    if (value) next.set('state', value)
    return next.size ? `?${next}` : ''
  }
  return <AdminPage>
    <PageHeader eyebrow="Tour & đăng ký" title="Đăng ký đoàn"
      description="Mở một đăng ký để xét duyệt từng dòng lời mời." />
    <section className={panelClass} aria-label="Danh sách đăng ký">
      <div className="flex flex-col gap-3 border-b border-[#eef1f4] p-3.5">
        <div className="flex flex-wrap items-end gap-2.5">
          <SearchField value={search} onChange={q => update({ q: q || null })} label="Tìm theo trường, đoàn, đại diện hoặc Tour" placeholder="Tìm trường, đoàn, đại diện, Tour…" className="w-full sm:min-w-60 sm:flex-1" />
          <label className={`${fieldLabel} shrink-0`}><span className="mb-1 block">Tour từ ngày</span><DateInput className={`${inputClass} sm:w-40`} value={from} onChange={value => update({ from: value || null })} /></label>
          <label className={`${fieldLabel} shrink-0`}><span className="mb-1 block">Tour đến ngày</span><DateInput className={`${inputClass} sm:w-40`} value={to} onChange={value => update({ to: value || null })} /></label>
          <label className={`${fieldLabel} shrink-0`}><span className="mb-1 block">Sắp xếp</span><select className={`${inputClass} font-normal sm:w-auto`} value={sort} onChange={e => update({ sort: e.target.value })}>
            <option value="submittedAt">Gửi trước duyệt trước</option><option value="-submittedAt">Mới gửi trước</option><option value="-updatedAt">Mới cập nhật trước</option><option value="groupName">Tên đoàn</option>
          </select></label>
        </div>
        {tourId && <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex min-h-7 items-center gap-1 rounded-full border border-[#cfe0ee] bg-[#edf5fb] py-0.5 pr-1 pl-2.5 text-xs font-semibold text-[#2d719e]">
            Tour: {tourName ?? 'đã chọn'}
            <button type="button" aria-label="Bỏ lọc theo Tour" onClick={() => update({ tourId: null })}
              className="grid size-5 place-items-center rounded-full hover:bg-[#d9e9f5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]"><X size={12} aria-hidden="true" /></button>
          </span>
        </div>}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {/* One row: "Chờ duyệt" keeps its own address, the other states filter the full list. The API has no per-state totals; only "Chờ duyệt" repeats the sidebar's waiting count. */}
          <FilterChips<RegistrationState | 'all'> label="Lọc trạng thái đăng ký" value={state ?? 'all'} onChange={value => value === 'SUBMITTED'
            ? navigate(`/staff/manage/registrations/pending${sharedSearch}`)
            : navigate(`/staff/manage/registrations${stateSearch(value === 'all' ? null : value)}`)}
            options={[...REGISTRATION_STATES.map(key => ({ value: key, label: REGISTRATION_STATE_LABEL[key].label, count: key === 'SUBMITTED' && pendingCount !== null ? pendingCount + emailQueue.total : undefined })), { value: 'all', label: 'Tất cả' }]} />
          {/* Every time in the table is campus time; said once here instead of on its own line above the rows. */}
          <p className="text-[12.5px] text-[#64748b]">Giờ Việt Nam (UTC+7)</p>
        </div>
      </div>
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
  </AdminPage>
}
