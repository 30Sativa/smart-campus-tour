import { useAuthStore } from '../../stores/auth-store'
import { BellBody, BellFooter, BellNote, BellNoticeSection, NotificationBell, type BellTone } from '../../components/ui/NotificationBell'
import { useBellNotices } from '../../components/ui/read-notices'
import { useNow } from '../../components/ui/use-now'
import { useRepRegistrations } from './representative-hooks'
import { buildRepNotices, type RepNotice, type RepNoticeTone } from './rep-notices'
import { toRepStaffNotices, useRepStaffNotifications } from './rep-staff-notices'
import { formatRelative } from './rep-format'

const READ_KEY = 'rep-notices-read:'
const READ_CAP = 300

const TONE: Record<RepNoticeTone, BellTone> = { ok: 'ok', bad: 'danger', warn: 'warn', info: 'info', mute: 'muted' }

/**
 * The representative's bell: review results and Tour news for their own
 * registrations, and what Staff decided on their requests (a new code, an email
 * change) or did to a code (reissued, revoked). "Đã đọc" and "đã xóa" are
 * remembered per account on this browser, and opening the bell sees what is new,
 * the same rule and the same section as the Staff bell (`useBellNotices`).
 */
export function RepBell() {
  const owner = useAuthStore((s) => s.user?.userId) ?? ''
  const registrations = useRepRegistrations({ size: 50 })
  const decisions = useRepStaffNotifications()
  const now = useNow(60_000)
  const all = [...(registrations.data ? buildRepNotices(registrations.data.data, now) : []), ...toRepStaffNotices(decisions.data ?? [])]
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.at.localeCompare(a.at))
  const bell = useBellNotices(all.map((n) => ({ ...n, tone: TONE[n.tone], time: when(n, now) })), owner, READ_KEY, READ_CAP)
  const unread = bell.unread
  const urgent = unread.some((n) => n.tone === 'danger')

  const label = unread.length ? `Thông báo, ${unread.length} chưa đọc` : 'Thông báo'
  return (
    <NotificationBell count={unread.length} urgent={urgent} label={label} onOpen={bell.onOpen}>
      <BellBody>
        <BellNoticeSection title="Thông báo" bell={bell} loading={registrations.isPending && decisions.isPending} error={registrations.isError && decisions.isError}
          errorText="Chưa tải được thông báo. Thử lại sau ít phút."
          emptyText="Chưa có thông báo nào. Kết quả duyệt đơn, quyết định của Staff về lời mời và tin về buổi tham quan sẽ hiện ở đây." />
        {/* One source failing still shows the other; say which part may be missing. */}
        {bell.notices.length > 0 && registrations.isError && <BellNote>Chưa tải được tin về đơn đăng ký. Bảng này sẽ tự thử lại.</BellNote>}
        {decisions.isError && !(registrations.isError && bell.notices.length === 0) && <BellNote>Chưa tải được quyết định của Staff về lời mời. Bảng này sẽ tự thử lại.</BellNote>}
        {registrations.data && registrations.data.pagination.totalItems > registrations.data.data.length && <BellNote>Thông báo từ các đăng ký tải về gần đây. Mở danh sách để xem đầy đủ hồ sơ.</BellNote>}
      </BellBody>
      <BellFooter to="/dai-dien/dang-ky">Xem tất cả đơn đăng ký</BellFooter>
    </NotificationBell>
  )
}

function when(notice: RepNotice, now: number) {
  return notice.pinned && notice.tone === 'warn' ? 'Nhắc trước 24 giờ' : notice.at > new Date(now).toISOString() ? 'Sắp tới' : formatRelative(notice.at, now)
}
