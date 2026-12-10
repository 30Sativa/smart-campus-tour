import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'
import { CalendarDays, CircleAlert, CircleCheck, Clock, Hourglass, Users } from 'lucide-react'
import type { RegistrationSummary, RepresentativeTour } from '../api/types'
import { repButton } from '../rep-classes'
import { closedNote, dayMonth, formatDate, formatDateTime, formatTime, groupLabel, groupLine, isClosedRegistration } from '../rep-format'
import { Callout, EmptyState, ErrorState, RegistrationStatusBadge, RepPageHeader, Skeleton, TourStateBadge } from './RepUi'
import { tourImage, type TourImage } from '../tour-image'
import { TourCoverFigure, TourCoverImg } from './TourCover'
import { RegistrationTrack } from './RegistrationTrack'
import { nearTime, openTourDeadline, visitCountdown, type OverviewTodo } from '../overview'
import type { RecentActivityItem } from '../recent-activity'

export function RepOverviewHeader() {
  return <RepPageHeader title="Tổng quan" description="Theo dõi đăng ký và chuẩn bị lời mời cho buổi tham quan."
    action={<Link to="/dai-dien/buoi" className={repButton('primary')}>Xem buổi tham quan</Link>} />
}

/** One overview card: heading, an optional server count beside it, and one quiet link on the right. */
function HomeCard({ title, count, action, className = '', children }: { title: string; count?: number; action?: ReactNode; className?: string; children: ReactNode }) {
  const headingId = useId()
  return <section className={`rep-section rep-card rep-home-card${className ? ` ${className}` : ''}`} aria-labelledby={headingId}>
    <div className="rep-section-head"><div className="rep-home-title"><h2 id={headingId}>{title}</h2>{count != null && count > 0 && <span className="rep-head-count num">{count}</span>}</div>{action}</div>
    {children}
  </section>
}

function HomeSkeleton() {
  return <div className="rep-home-skeleton" aria-hidden="true"><Skeleton /><Skeleton /></div>
}

const who = (r: RegistrationSummary) => groupLine(r) ?? r.schoolName

function TodoItem({ todo: { kind, registration: r } }: { todo: OverviewTodo }) {
  const to = `/dai-dien/dang-ky/${r.id}`
  const reason = r.rejectionReason?.trim()
  return kind === 'fix'
    ? <li className="rep-todo rep-todo--bad">
      <span className="rep-todo-mark" aria-hidden="true"><CircleAlert size={18} /></span>
      <div className="rep-todo-copy">
        <h3>Sửa đăng ký {who(r)} cho buổi {r.tourName}</h3>
        <p>{reason ? `Đại học FPT từ chối: ${reason}` : 'Đại học FPT đã từ chối đăng ký này. Mở hồ sơ để xem lý do và các thao tác còn cho phép.'}</p>
        <p className="rep-todo-when"><CalendarDays size={14} aria-hidden="true" />Giờ tham quan <span className="num">{formatDateTime(r.tourScheduledStartAt)}</span></p>
      </div>
      <Link to={to} className={repButton('secondary', 'sm')}>Xem lý do và sửa</Link>
    </li>
    : <li className="rep-todo rep-todo--warn">
      <span className="rep-todo-mark" aria-hidden="true"><Clock size={18} /></span>
      <div className="rep-todo-copy">
        <h3>{r.tourName} bắt đầu lúc {nearTime(r.tourScheduledStartAt)}</h3>
        <p>Nhắc học sinh kiểm tra máy và vào phòng chờ sớm vài phút.</p>
        <p className="rep-todo-when"><Users size={14} aria-hidden="true" />{who(r)}, {r.rowCount} dòng đăng ký</p>
      </div>
      <Link to={`${to}?tab=invitations`} className={repButton('secondary', 'sm')}>Xem lời mời</Link>
    </li>
}

/** "Cần bạn xử lý": only what the Representative can act on; waiting for review is reassurance, not a task. */
export function RepTodoCard({ todos, pendingCount, loading = false, error }: {
  todos: OverviewTodo[] | null; pendingCount: number; loading?: boolean; error?: string
}) {
  return <HomeCard title="Cần bạn xử lý" count={todos?.length} className="rep-todo-card">
    {loading ? <HomeSkeleton />
      : error || !todos ? <p className="rep-hint">Chưa kiểm tra được đăng ký cần sửa vì lịch tham quan chưa tải đủ.</p>
      : todos.length ? <ul className="rep-todo-list">{todos.map(todo => <TodoItem key={`${todo.kind}:${todo.registration.id}`} todo={todo} />)}</ul>
      : <p className="rep-todo-clear"><CircleCheck size={18} aria-hidden="true" />Không có việc nào đang chờ bạn.</p>}
    {pendingCount > 0 && <p className="rep-todo-quiet"><Hourglass size={16} aria-hidden="true" /><span><b className="num">{pendingCount}</b> đăng ký đang chờ Đại học FPT xét duyệt. Bạn không cần làm gì thêm.</span></p>}
  </HomeCard>
}

function AgendaDate({ iso }: { iso: string }) {
  const { day, month } = dayMonth(iso)
  return <time className="rep-agenda-date" dateTime={iso}><b className="num">{day}</b><small>{month}</small></time>
}

function AgendaRow({ registration: r }: { registration: RegistrationSummary }) {
  return <li className="rep-agenda-row">
    <AgendaDate iso={r.tourScheduledStartAt} />
    <div className="rep-agenda-copy">
      <h3><Link to={`/dai-dien/dang-ky/${r.id}`}>{r.tourName}</Link></h3>
      <p className="rep-agenda-meta"><span><Clock size={14} aria-hidden="true" /><span className="num">{dayMonth(r.tourScheduledStartAt).weekday}, {formatTime(r.tourScheduledStartAt)}</span></span><span><Users size={14} aria-hidden="true" />{who(r)}, {r.rowCount} dòng đăng ký</span></p>
    </div>
    {r.tourState === 'RUNNING' ? <TourStateBadge state="RUNNING" /> : <RegistrationStatusBadge state={r.state} rejectionReason={r.rejectionReason} tourState={r.tourState} />}
  </li>
}

function EndedRow({ item }: { item: RecentActivityItem }) {
  if (item.kind === 'group') return <li className="rep-agenda-row rep-agenda-row--ended rep-agenda-group">
    <div className="rep-agenda-copy"><h3>{item.label}</h3><p className="rep-agenda-meta">{item.registrations.map(r => r.tourName).join(', ')}</p></div>
    <Link to={item.to} className="rep-text-link">Xem các đăng ký đã hủy</Link>
  </li>
  const r = item.registration
  const why = isClosedRegistration(r) ? closedNote(r) : null
  return <li className="rep-agenda-row rep-agenda-row--ended">
    <AgendaDate iso={r.tourScheduledStartAt} />
    <div className="rep-agenda-copy">
      <h3><Link to={`/dai-dien/dang-ky/${r.id}`}>{r.tourName}</Link></h3>
      <p className="rep-agenda-meta">{why ? why.reason : <span>{who(r)}, {r.rowCount} dòng đăng ký</span>}</p>
    </div>
    {why ? <span className={`rep-badge rep-badge--${why.tone}`}>{why.badge}</span> : <TourStateBadge state={r.tourState} />}
  </li>
}

/**
 * "Lịch tham quan của trường": every active registration still ahead, earliest first, from the complete active list;
 * below it, recently ended ones from the recent list, same-kind endings gathered into one line.
 */
export function RepAgendaCard({ upcoming, ended, hasRegistrations, loading = false, error, onRetry, limit = 5 }: {
  upcoming: RegistrationSummary[] | null; ended: RecentActivityItem[]; hasRegistrations: boolean
  loading?: boolean; error?: string; onRetry?: () => void; limit?: number
}) {
  return <HomeCard title="Lịch tham quan của trường" action={<Link to="/dai-dien/dang-ky" className="rep-text-link">Đăng ký của tôi</Link>}>
    {!hasRegistrations ? <EmptyState variant="empty" title="Bạn chưa có đăng ký nào." /> : <>
      {loading ? <HomeSkeleton />
        : error || !upcoming ? <ErrorState title="Không tải được lịch tham quan" message={error ?? 'Lịch tham quan chưa tải đủ.'} onRetry={onRetry} />
        : upcoming.length ? <ol className="rep-agenda">{upcoming.slice(0, limit).map(r => <AgendaRow key={r.id} registration={r} />)}</ol>
        : <p className="rep-hint rep-agenda-none">Chưa có buổi tham quan sắp tới.</p>}
      {!loading && upcoming && upcoming.length > limit && <p className="rep-hint">Còn {upcoming.length - limit} buổi sắp tới khác trong Đăng ký của tôi.</p>}
      {ended.length > 0 && <div className="rep-agenda-ended"><h3>Đã kết thúc gần đây</h3><ol className="rep-agenda">{ended.map(item => <EndedRow key={item.kind === 'group' ? item.key : item.registration.id} item={item} />)}</ol></div>}
    </>}
  </HomeCard>
}

/** The next registered visit: countdown, facts and the sent/review/visit progress line. */
export function RepHero({ next, loading = false, error, onRetry, image: providedImage }: {
  next: RegistrationSummary | null; loading?: boolean; error?: string; onRetry?: () => void; image?: TourImage
}) {
  const image = providedImage ?? (next ? tourImage({ id: next.tourId, name: next.tourName, routeName: '', stops: [] }) : null)
  const summary = next && image && !loading && !error
  // Under a cover the heading is a small label above the Tour name; without one it reads like the other cards' titles.
  return <section className={`rep-section rep-card rep-next-card${summary ? ' rep-next-card--summary' : ''}`} aria-labelledby="rep-next-title">
    {summary && <div className="rep-next-media">
      <TourCoverFigure className="rep-next-cover" tourId={next.tourId} tourName={next.tourName} image={image} fetchPriority="high" />
      <span className="rep-next-countdown">{visitCountdown(next.tourScheduledStartAt)}</span>
    </div>}
    <div className="rep-next-content"><div className="rep-section-head"><h2 id="rep-next-title">Buổi sắp tới gần nhất</h2></div>
      {loading ? <p role="status" aria-busy="true" className="rep-hint">Đang kiểm tra lịch tham quan của bạn…</p>
        : error ? <ErrorState title="Chưa xác định được buổi sắp tới" message={error} onRetry={onRetry} />
        : next ? <div className="rep-stack rep-next-summary">
          <h3>{next.tourName}</h3>
          <ul className="rep-next-facts">
            <li><CalendarDays size={16} aria-hidden="true" /><span className="num">{formatDate(next.tourScheduledStartAt)}, {formatTime(next.tourScheduledStartAt)}</span></li>
            <li><Users size={16} aria-hidden="true" /><span>{who(next)}, {next.rowCount} dòng đăng ký</span></li>
          </ul>
          <RegistrationTrack state={next.state} tourState={next.tourState} submittedAt={next.submittedAt} reviewedAt={next.reviewedAt} scheduledStartAt={next.tourScheduledStartAt} />
          <Link to={`/dai-dien/dang-ky/${next.id}`} className={repButton('secondary', 'md', true)}>Xem đăng ký sắp tới</Link>
        </div>
          : <p className="rep-hint">Chưa có đăng ký chờ duyệt hoặc đã duyệt cho một buổi tham quan sắp tới.</p>}
    </div>
  </section>
}

/** Open Tours with their registration deadline; a Tour this account already joined says so instead. */
export function RepOpenTours({ tours, total, images, registeredTourIds }: {
  tours: RepresentativeTour[]; total: number; images: ReadonlyMap<string, TourImage>; registeredTourIds: ReadonlySet<string> | null
}) {
  return <HomeCard title="Buổi đang nhận đăng ký" count={total} action={<Link to="/dai-dien/buoi" className="rep-text-link">Xem tất cả buổi</Link>}>
    {tours.length ? <ul className="rep-open-list">{tours.map(tour => {
      const to = `/dai-dien/buoi/${tour.id}`
      const deadline = openTourDeadline(tour)
      const refusal = !tour.register.allowed ? tour.register.reason?.trim() : null
      return <li key={tour.id} className="rep-open-row">
        <Link to={to} className="rep-open-thumb" tabIndex={-1} aria-hidden="true"><TourCoverImg tourId={tour.id} image={images.get(tour.id) ?? tourImage(tour)} decorative loading="lazy" decoding="async" /></Link>
        <div className="rep-open-copy">
          <h3><Link to={to}>{tour.name}</Link></h3>
          <p className="num">{formatDate(tour.scheduledStartAt)}, {formatTime(tour.scheduledStartAt)}</p>
          {registeredTourIds?.has(tour.id) ? <p><span className="rep-badge rep-badge--info">Đã đăng ký</span></p>
            : refusal ? <p className="rep-hint">{refusal}</p>
            : <p className={`rep-open-deadline${deadline.urgent ? ' rep-open-deadline--urgent' : ''}`}>{deadline.urgent && <Hourglass size={14} aria-hidden="true" />}<span className="num">{deadline.text}</span></p>}
        </div>
      </li>
    })}</ul> : <EmptyState variant="empty" title="Hiện chưa có buổi nhận đăng ký." />}
  </HomeCard>
}

/** Kept for existing consumers; the overview lists fixes in "Cần bạn xử lý". */
export function RepAttention({ registration }: { registration: RegistrationSummary }) {
  return <Callout tone="warn" title={`${groupLabel(registration) ?? registration.schoolName} cần bạn xử lý`} role="status"
    actions={<Link to={`/dai-dien/dang-ky/${registration.id}`} className={repButton('secondary', 'sm')}>Xem lý do và sửa</Link>}>
    <p>{registration.rejectionReason?.trim() || `Đại học FPT đã từ chối đăng ký cho ${registration.tourName}. Mở hồ sơ để xem lý do và các thao tác hiện còn cho phép.`}</p>
  </Callout>
}

/** Kept for existing consumers; useful navigation replaces the promotional band. */
export function RepClosing() {
  return <nav className="rep-inline-actions" aria-label="Tiếp tục quản lý tham quan">
    <Link to="/dai-dien/buoi" className={repButton('secondary')}>Buổi tham quan</Link>
    <Link to="/dai-dien/dang-ky" className={repButton('secondary')}>Đăng ký của tôi</Link>
  </nav>
}
