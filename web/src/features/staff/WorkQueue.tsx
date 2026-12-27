import { useState, type ReactNode } from 'react'
import { CalendarClock, ChevronDown, ClipboardCheck, KeyRound, Mail, MapPin, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { LoadingPanel, PanelHead, panelClass } from '../../components/ui/ConsolePrimitives'
import { buttonClass } from '../../components/ui/ui-classes'
import { useHeightTween } from '../../components/ui/console-motion'
import { formatSlot } from '../administration/admin-format'
import { needsStaffWork, poiStatus } from '../administration/pois/poi-status'
import { Waited } from '../administration/registrations/components/Waited'
import { useRegistrationReviews, useStaffEmailChanges } from '../administration/registrations/hooks'
import { expiryLabel, reviewTime } from '../administration/registrations/presentation'
import { useTours } from '../administration/tours/hooks'
import type { TourBlocker } from '../administration/tours/types'
import { useReviewParam } from '../administration/use-review-param'
import { REQUEST_REASONS } from '../registrations/invitations/reissue-request'
import { useStaffReissueRequests } from '../registrations/invitations/use-reissue-requests'
import { usePoiProposals } from '../technical/technical-hooks'
import { ErrorPanel } from './StaffUi'
import { useNow } from '../../components/ui/use-now'

const PREVIEW = 5

/**
 * The preparation work waiting on Staff, oldest deadline first: registrations to
 * decide, Tours not READY yet, POIs to finish. Every total is the API's own
 * (pagination metadata or the full list), never the preview's row count, and a
 * section that failed to load says so instead of showing zero.
 *
 * While something needs a person now (`urgent`), the queue folds to one line so
 * the incident stays the first thing on the page; it can still be opened.
 */
export function WorkQueue({ urgent }: { urgent: boolean }) {
  const registrations = useRegistrationReviews({ state: 'SUBMITTED', page: 1, size: PREVIEW, sort: 'submittedAt' })
  // `readyBlockers`: the server says why each previewed Tour cannot be marked READY yet (same checks as its detail).
  const scheduled = useTours({ state: 'SCHEDULED', page: 1, size: PREVIEW, sort: 'scheduledStartAt', readyBlockers: true })
  const pois = usePoiProposals()
  const emailChanges = useStaffEmailChanges()
  const reissueRequests = useStaffReissueRequests()
  const now = useNow(30_000)
  const { open: openReview } = useReviewParam()
  const [toggled, setToggled] = useState<boolean | null>(null)
  const open = toggled ?? !urgent
  const bodyRef = useHeightTween<HTMLDivElement>(open)

  const pending = registrations.isSuccess ? registrations.data.pagination.totalItems : null
  const notReady = scheduled.isSuccess ? scheduled.data.pagination.totalItems : null
  const poiWork = pois.isSuccess ? pois.data.filter(needsStaffWork).length : null
  const poiWaiting = pois.isSuccess ? pois.data.filter(p => !p.retiredAt && poiStatus(p) === 'WAIT').length : null
  // `canReview`: a request left PENDING on a Tour that has moved on is no longer anyone's work. Nearest deadline first.
  const reviewableEmails = emailChanges.isSuccess ? emailChanges.data.filter(item => item.canReview).sort((a, b) => a.expiresAt.localeCompare(b.expiresAt)) : null
  // ADR-0086: oldest request first; one the Tour no longer allows reissuing is not Staff work.
  const reviewableReissues = reissueRequests.isSuccess ? reissueRequests.data.filter(item => item.canReview).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)) : null
  const figure = (value: number | null) => value ?? '-'
  // Every section read and empty: one line, not four "0" headings.
  const nothing = [pending, notReady, poiWork, reviewableEmails?.length ?? null, reviewableReissues?.length ?? null].every(value => value === 0)

  if (nothing) return (
    <section className={panelClass} aria-label="Hàng chờ chuẩn bị">
      <PanelHead title="Hàng chờ chuẩn bị" />
      <p role="status" className="px-3.5 py-3 text-[13px] text-[#475569]">Không có việc chờ.</p>
    </section>
  )

  return (
    <section className={panelClass} aria-label="Hàng chờ chuẩn bị">
      <PanelHead title="Hàng chờ chuẩn bị"
        action={<button type="button" aria-expanded={open} onClick={() => setToggled(!open)} className={buttonClass('ghost', 'sm')}>
          {open ? 'Ẩn hàng chờ' : 'Hiện hàng chờ'}<ChevronDown size={14} aria-hidden="true" className={`transition-transform duration-200 motion-reduce:transition-none ${open ? '' : '-rotate-90'}`} />
        </button>} />
      <div ref={bodyRef}>
      {!open ? <p key="folded" className="ui-fade-in px-3.5 py-3 text-[13px] text-[#475569]">
        {urgent && <span className="block font-semibold text-[#9d3428]">Đang có việc cần xử lý ngay ở trên. Hàng chờ tạm ẩn.</span>}
        {figure(pending)} đăng ký chờ duyệt · {figure(notReady)} Tour chưa chốt · {figure(poiWork)} POI cần hoàn thiện · {figure(reviewableEmails?.length ?? null)} yêu cầu đổi email · {figure(reviewableReissues?.length ?? null)} yêu cầu cấp mã mới
      </p> : <div key="open" className="ui-fade-in px-3.5 pt-1.5 pb-4">
        <QueueSection icon={ClipboardCheck} tone="amber" title="Đăng ký chờ duyệt" total={pending} error={registrations.isError ? registrations.error : null} loading={registrations.isPending} onRetry={() => void registrations.refetch()}
          note="Gửi trước hiện trước. Mục tiêu xử lý trong 2 ngày làm việc; thời gian chờ tính theo ngày lịch."
          more={<Link to="/staff/manage/registrations/pending" className={buttonClass('ghost', 'sm')}>Mở hàng chờ</Link>}>
          {registrations.data?.data.map(reg => <li key={reg.id} className={queueItem}>
            <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold text-[#1e293b]">{reg.groupName}</span><span className="block truncate text-xs text-[#64748b]">{reg.schoolName} · {reg.tourName}</span><span className="mt-1 block"><Waited since={reg.submittedAt} /></span></span>
            <button type="button" onClick={() => openReview(reg.id)} className={buttonClass('secondary', 'sm')}>Xem đăng ký<span className="sr-only"> {reg.groupName}</span></button>
          </li>)}
        </QueueSection>

        <QueueSection icon={Mail} tone="sky" title="Yêu cầu đổi email chờ duyệt" total={reviewableEmails?.length ?? null} error={emailChanges.isError ? emailChanges.error : null} loading={emailChanges.isPending} onRetry={() => void emailChanges.refetch()}
          note="Đại diện xin đổi email của dòng đã chấp nhận. Yêu cầu hết hạn 24 giờ trước giờ Tour." more={null}>
          {reviewableEmails?.map(item => <li key={item.id} className={queueItem}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-semibold text-[#1e293b]">Dòng {item.rowNumber}: {item.currentEmail} sang {item.proposedEmail}</span>
              <span className="block truncate text-xs text-[#64748b]">Gửi lúc {reviewTime(item.createdAt)}{expiryLabel(item.expiresAt, now) ? ` · ${expiryLabel(item.expiresAt, now)}` : ''}</span>
            </span>
            <button type="button" onClick={() => openReview(item.registrationId)} className={buttonClass('secondary', 'sm')}>Xem yêu cầu <span className="sr-only">đổi email dòng {item.rowNumber}</span></button>
          </li>)}
        </QueueSection>

        <QueueSection icon={KeyRound} tone="indigo" title="Yêu cầu cấp mã mới chờ duyệt" total={reviewableReissues?.length ?? null} error={reissueRequests.isError ? reissueRequests.error : null} loading={reissueRequests.isPending} onRetry={() => void reissueRequests.refetch()}
          note="Đại diện xin cấp mã mới cho một người nhận. Duyệt bằng cấp mã mới, hoặc từ chối kèm lý do, trong danh sách lời mời của đăng ký." more={null}>
          {reviewableReissues?.map(item => <li key={item.requestId} className={queueItem}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-semibold text-[#1e293b]">Dòng {item.rowNumber}: {item.displayName} · {REQUEST_REASONS[item.reason] ?? item.reason}</span>
              <span className="block truncate text-xs text-[#64748b]">{item.tourName} · {formatSlot(item.tourStartAt)} · Gửi lúc {reviewTime(item.requestedAt)}</span>
            </span>
            <button type="button" onClick={() => openReview(item.registrationId)} className={buttonClass('secondary', 'sm')}>Xem yêu cầu <span className="sr-only">cấp mã mới dòng {item.rowNumber}</span></button>
          </li>)}
        </QueueSection>

        <QueueSection icon={CalendarClock} tone="emerald" title="Tour chưa chốt" total={notReady} error={scheduled.isError ? scheduled.error : null} loading={scheduled.isPending} onRetry={() => void scheduled.refetch()}
          note="Tour chưa chốt, cần chốt trước giờ bắt đầu."
          more={<Link to="/staff/schedule?view=list&state=SCHEDULED" className={buttonClass('ghost', 'sm')}>Tất cả</Link>}>
          {scheduled.data?.data.map(tour => <li key={tour.id} className={queueItem}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-semibold text-[#1e293b]">{tour.name}</span>
              <span className="block truncate text-xs text-[#64748b]">{formatSlot(tour.scheduledStartAt)} · {tour.registrationCount} đoàn</span>
              <ReadyVerdict blockers={tour.readyBlockers} />
            </span>
            <Link to={`/staff/manage/tours/${tour.id}`} className={buttonClass('secondary', 'sm')}>Chuẩn bị và chốt<span className="sr-only"> {tour.name}</span></Link>
          </li>)}
        </QueueSection>

        <QueueSection icon={MapPin} tone="amber" last title="POI cần hoàn thiện" total={poiWork} error={pois.isError ? pois.error : null} loading={pois.isPending} onRetry={() => void pois.refetch()}
          note={poiWaiting ? `Chưa gửi kiểm và cần sửa, mọi bản đồ. ${poiWaiting} POI khác đang chờ kỹ thuật kiểm tra, Staff không cần làm gì.` : 'Chưa gửi kiểm và cần sửa, mọi bản đồ.'}
          more={<Link to="/staff/manage/pois" className={buttonClass('ghost', 'sm')}>Mở POI</Link>} />
      </div>}
      </div>
    </section>
  )
}

/**
 * Why a Tour cannot be marked READY yet, in the server's words: the first blocker and how many more. Nothing when
 * the server did not say (an older server, or a row that is not SCHEDULED); "can be marked" only on an empty list.
 */
function ReadyVerdict({ blockers }: { blockers?: TourBlocker[] | null }) {
  if (!blockers) return null
  if (blockers.length === 0) return <span className="mt-0.5 block text-xs font-semibold text-[#15803d]">Đủ điều kiện chốt.</span>
  return <span className="mt-0.5 block text-xs font-semibold text-[#8a5a06]" title={blockers.map(b => b.message).join('\n')}>
    {blockers[0].message}{blockers.length > 1 ? ` (và ${blockers.length - 1} điều kiện khác)` : ''}
  </span>
}

const queueItem = 'mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-xl border border-[#f1f5f9] bg-white px-2.5 py-[9px] transition-colors duration-150 hover:border-[#e2e8f0] motion-reduce:transition-none'
const DOT_TONE = {
  amber: 'bg-amber-100 text-amber-700',
  sky: 'bg-sky-100 text-sky-700',
  indigo: 'bg-indigo-100 text-indigo-700',
  emerald: 'bg-emerald-100 text-emerald-700',
} as const

/** One kind of work, as a step of the queue's timeline: an icon that tells the kinds apart, then its items.
 * `error` is the failed read, `null` when the section loaded: it shows the feature's error panel with its retry.
 */
function QueueSection({ icon: Icon, tone, last = false, title, total, error, loading, onRetry, note, more, children }: {
  icon: LucideIcon; tone: keyof typeof DOT_TONE; last?: boolean
  title: string; total: number | null; error: unknown; loading: boolean; onRetry: () => void; note: string; more: ReactNode; children?: ReactNode
}) {
  return (
    <div className={`relative grid grid-cols-[36px_minmax(0,1fr)] gap-2.5 pt-2.5 ${last ? '' : 'pb-3'}`} role="group" aria-label={title}>
      {!last && <span aria-hidden="true" className="absolute top-[54px] bottom-0 left-[17px] w-0.5 bg-[#eef2f6]" />}
      <span aria-hidden="true" className={`grid size-9 place-items-center rounded-[11px] ${DOT_TONE[tone]}`}><Icon size={17} /></span>
      <div className="min-w-0">
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-[#1e293b]">{title} <span className="inline-grid h-5 min-w-[22px] place-items-center rounded-full bg-[#f1f5f9] px-1.5 text-[11.5px] font-bold tabular-nums text-[#475569]">{total ?? '-'}</span></h3>
          {more}
        </div>
        <p className="mt-0.5 text-xs text-[#64748b]">{note}</p>
        {error != null ? <div className="mt-2"><ErrorPanel error={error} onRetry={onRetry} /></div>
          : loading ? <div className="mt-2"><LoadingPanel /></div>
          : children && total ? <ul className="mt-1">{children}</ul>
          : children ? <p className="mt-2 text-xs text-[#64748b]">Không có mục nào.</p> : null}
      </div>
    </div>
  )
}
