import { useAuthStore } from '../../stores/auth-store'
import { campusDay } from '../../components/ui/campus-time'
import { formatRelative } from '../../components/ui/date-time'
import { BellBody, BellList, BellMessage, BellNoticeSection, BellRow, BellSection, NotificationBell } from '../../components/ui/NotificationBell'
import { useBellNotices } from '../../components/ui/read-notices'
import { useNow } from '../../components/ui/use-now'
import { useDayTours, useRunningTours, useToursNeedingReconcile } from './operations/hooks'
import { buildAttention } from './operations/attention'
import { useStaffNotifications } from './notifications/notifications-api'
import { toStaffNotices } from './notifications/staff-notices'
import { useRegistrationAttention } from './notifications/registration-attention'

/**
 * The bell at the top right of operations, in two parts: what needs a person
 * now, from real Tours (a Tour that needs assistance first), and what Technical
 * Staff ("Kỹ thuật" on screen, by full name) decided on Staff's POIs, Routes, maps and held robots. Between them, the
 * group-registration work Staff decides: registrations and email changes waiting, and reviews about to close. The
 * count is the open work plus the notices this account has not seen; opening the bell sees them.
 */
export function StaffBell() {
  const running = useRunningTours()
  const today = useDayTours(campusDay(new Date()))
  const ended = useToursNeedingReconcile()
  const items = buildAttention(running.tours, today.data?.data ?? [], ended.tours)
  const urgent = items.filter((item) => item.tone === 'danger').length
  // An empty list only means "nothing to do" once every source answered; otherwise the bell would give a false all-clear.
  const attentionFailed = running.isError || today.isError || ended.list.isError
  const attentionLoading = !attentionFailed && (running.isPending || today.isPending || ended.list.isPending)

  const now = useNow(60_000)
  const owner = useAuthStore((state) => state.user?.userId) ?? ''
  const notifications = useStaffNotifications()
  const bell = useBellNotices(toStaffNotices(notifications.data ?? []).map((notice) => ({ ...notice, time: formatRelative(notice.occurredAt, now) })), owner)
  const unread = bell.unread
  const registrations = useRegistrationAttention(now)
  const regItems = registrations.items
  const regUrgent = regItems.filter((item) => item.tone === 'danger').length

  const count = items.length + regItems.length + unread.length
  const parts = [items.length ? `${items.length} việc cần chú ý` : '', regItems.length ? `${regItems.length} việc về đăng ký đoàn` : '', urgent + regUrgent ? `${urgent + regUrgent} cần xử lý ngay` : '', unread.length ? `${unread.length} thông báo chưa đọc` : ''].filter(Boolean)
  const label = parts.length ? `Thông báo, ${parts.join(', ')}` : 'Thông báo'
  return (
    <NotificationBell count={count} urgent={urgent + regUrgent > 0} label={label} onOpen={bell.onOpen}>
      <BellBody>
        <BellSection title="Cần chú ý" count={items.length} urgent={urgent > 0}>
          {items.length > 0 ? (
            <BellList>
              {items.map((item) => (
                <BellRow key={item.id} tone={item.tone} title={item.subject} headline={item.headline} detail={item.detail} to={item.to} linkLabel={item.toLabel} />
              ))}
            </BellList>
          ) : attentionFailed ? (
            <BellMessage kind="error">Không đọc được danh sách Tour. Bảng này sẽ tự thử lại; mở Tổng quan để kiểm tra.</BellMessage>
          ) : attentionLoading ? (
            <BellMessage kind="loading">Đang tải...</BellMessage>
          ) : (
            <BellMessage kind="clear">Không có việc cần chú ý.</BellMessage>
          )}
        </BellSection>

        <BellSection title="Đăng ký đoàn" count={regItems.length} urgent={regUrgent > 0}>
          {regItems.length > 0 ? (
            <BellList>
              {regItems.map((item) => (
                <BellRow key={item.id} tone={item.tone} title={item.subject} headline={item.headline} detail={item.detail} to={item.to} linkLabel={item.toLabel} />
              ))}
            </BellList>
          ) : registrations.isError ? (
            <BellMessage kind="error">Không đọc được đăng ký đoàn. Bảng này sẽ tự thử lại; mở Đăng ký đoàn để kiểm tra.</BellMessage>
          ) : registrations.isPending ? (
            <BellMessage kind="loading">Đang tải...</BellMessage>
          ) : (
            <BellMessage kind="clear">Không có đăng ký hay yêu cầu nào chờ duyệt.</BellMessage>
          )}
        </BellSection>

        <BellNoticeSection title="Từ Kỹ thuật" bell={bell} loading={notifications.isPending} error={notifications.isError}
          emptyText="Chưa có kết quả duyệt nào từ Kỹ thuật." />
      </BellBody>
    </NotificationBell>
  )
}
