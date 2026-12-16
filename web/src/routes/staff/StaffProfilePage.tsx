import { Check, ChevronRight, Minus } from 'lucide-react'
import { Link } from 'react-router'
import { useAuthStore } from '../../stores/auth-store'
import { isStaffRole } from '../../auth/roles'
import { buttonClass } from '../../components/ui/ui-classes'
import { StaffPage } from '../../features/staff/StaffUi'
import { AccountProfile } from '../../features/account/AccountProfile'
import { ProfileSection } from '../../features/account/AccountSettings'
import { campusDay, campusTime } from '../../features/administration/tours/tour-calendar'
import { formatCountdown } from '../../features/staff/formatters'
import { useNow } from '../../features/staff/use-now'
import { useDayTours } from '../../features/staff/operations/hooks'
import { nextStep } from '../../features/staff/operations/next-step'

/** What a Staff account may do, and what belongs to another role (ADR-0020, ADR-0042 §6). */
const CAN = [
  'Chuẩn bị Tour: POI, tuyến, duyệt đăng ký, tạo Tour',
  'Chốt Tour và mở lại khi chưa bắt đầu',
  'Kiểm tra điều kiện và bắt đầu Tour mình được giao vận hành',
  'Đi tiếp tại POI của Tour mình được giao vận hành',
]
const ADMIN_ONLY = ['Tài khoản, vai trò và nhật ký hệ thống (Admin)', 'Bản đồ, robot và kiểm chứng tuyến (Kỹ thuật)']

/**
 * The operator's "Hồ sơ của tôi": the account page every role shares
 * (`AccountProfile`), plus today's shift and what the Staff role may do.
 */
export default function StaffProfilePage() {
  const user = useAuthStore((state) => state.user)
  const tours = useDayTours(campusDay(new Date()))
  const now = useNow(30_000)

  const today = tours.data?.data ?? []
  const running = today.find((tour) => tour.state === 'RUNNING')
  const next = today.find((tour) => (tour.state === 'READY' || tour.state === 'SCHEDULED') && new Date(tour.scheduledStartAt).getTime() >= now)
  const finished = today.filter((tour) => tour.state === 'COMPLETED' || tour.state === 'CANCELLED').length

  return (
    <StaffPage>
      <AccountProfile description="Xem tài khoản vận hành, sửa họ tên, ảnh đại diện, đổi mật khẩu, xem ca hôm nay và quyền của vai trò.">
        <ProfileSection
          title="Ca hôm nay"
          note={`Tour đang chạy và Tour kế tiếp hôm nay của cả đội.${tours.data ? ` Hôm nay ${today.length} Tour, ${finished} đã xong.` : ''}`}
          action={<Link to="/staff" className={buttonClass('secondary', 'sm')}>Tổng quan<ChevronRight size={14} aria-hidden="true" /></Link>}
        >
          {tours.isPending ? (
            <p className="text-sm text-[#94a3b8]">Đang tải…</p>
          ) : tours.isError ? (
            <p className="text-sm text-[#b91c1c]">Không tải được danh sách buổi hôm nay.</p>
          ) : running || next ? (
            <ul className="divide-y divide-[#f1f4f8]">
              {[running && { tour: running, label: 'Đang chạy', hint: '' }, next && { tour: next, label: 'Kế tiếp', hint: formatCountdown(next.scheduledStartAt, now) ?? 'đã tới giờ' }]
                .filter((row): row is { tour: NonNullable<typeof running>; label: string; hint: string } => Boolean(row))
                .map(({ tour, label, hint }) => {
                  const action = nextStep(tour)
                  return (
                    <li key={tour.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                      <span className="w-20 shrink-0">
                        <span className="block text-[11.5px] font-medium text-[#94a3b8]">{label}</span>
                        <span className="block text-[15px] font-bold text-[#0f172a] tabular-nums">{campusTime(tour.scheduledStartAt)}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-[#0f172a]">{tour.name}</span>
                        <span className="flex gap-1 text-xs text-[#64748b]">
                          <span className="min-w-0 truncate">{tour.routeName}</span>
                          {hint && <span className="shrink-0">· {hint}</span>}
                        </span>
                      </span>
                      <Link to={action.to} className={buttonClass(tour.state === 'RUNNING' || tour.state === 'READY' ? 'primary' : 'secondary', 'sm')}>{action.label}</Link>
                    </li>
                  )
                })}
            </ul>
          ) : (
            <p className="flex min-h-20 flex-1 items-center justify-center rounded-xl bg-[#f8fafc] px-4 py-3 text-center text-sm text-[#64748b]">Không còn Tour nào đang chạy hoặc sắp tới hôm nay.</p>
          )}
        </ProfileSection>

        {isStaffRole(user?.role) && (
          <ProfileSection title="Quyền của vai trò Staff" note="Bắt đầu và đi tiếp chỉ dành cho người vận hành được giao cho từng Tour.">
            <div className="grid gap-x-5 gap-y-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
              <div>
                <h3 className="mb-2 text-xs font-semibold text-[#15803d]">Được làm</h3>
                <ul className="grid gap-2 text-[13px] text-[#0f172a]">
                  {CAN.map((item) => (
                    <li key={item} className="flex items-start gap-2 leading-snug"><Check size={15} strokeWidth={3} aria-hidden="true" className="mt-0.5 shrink-0 text-[#16a34a]" />{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="mb-2 text-xs font-semibold text-[#64748b]">Thuộc vai trò khác</h3>
                <ul className="grid gap-2 text-[13px] text-[#64748b]">
                  {ADMIN_ONLY.map((item) => (
                    <li key={item} className="flex items-start gap-2 leading-snug"><Minus size={15} strokeWidth={2.6} aria-hidden="true" className="mt-0.5 shrink-0 text-[#94a3b8]" />{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </ProfileSection>
        )}
      </AccountProfile>
    </StaffPage>
  )
}
