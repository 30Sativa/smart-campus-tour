import { useAuthStore } from '../../stores/auth-store'
import { BellBody, BellFooter, BellList, BellMessage, BellNote, BellNoticeActions, BellRow, BellSection, NotificationBell, type BellTone } from '../../components/ui/NotificationBell'
import { useNow } from '../staff/use-now'
import { useReadNotices } from '../staff/notifications/read-notices'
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
 * remembered per account on this browser. Drawn by the same bell as Staff and
 * Technical.
 */
export function RepBell() {
  const owner = useAuthStore((s) => s.user?.userId) ?? ''
  const registrations = useRepRegistrations({ size: 50 })
  const decisions = useRepStaffNotifications()
  const now = useNow(60_000)
  const { readIds, clearedIds, markRead, clear } = useReadNotices(owner, READ_KEY, READ_CAP)
  const all = [...(registrations.data ? buildRepNotices(registrations.data.data, now) : []), ...toRepStaffNotices(decisions.data ?? [])]
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.at.localeCompare(a.at))
  const notices = all.filter((n) => !clearedIds.has(n.id))
  const unread = notices.filter((n) => !readIds.has(n.id))
  const read = notices.filter((n) => readIds.has(n.id))
  const urgent = unread.some((n) => n.tone === 'bad')
  const pending = registrations.isPending && decisions.isPending

  const label = unread.length ? `Thông báo, ${unread.length} chưa đọc` : 'Thông báo'
  return (
    <NotificationBell count={unread.length} urgent={urgent} label={label}>
      <BellBody>
        <BellSection title="Thông báo" action={<BellNoticeActions unread={unread.length} read={read.length}
          onMarkRead={() => markRead(unread.map((n) => n.id))} onClearRead={() => clear(read.map((n) => n.id))} />}>
          {notices.length > 0 ? (
            <BellList>
              {notices.map((n) => (
                <BellRow key={n.id} tone={TONE[n.tone]} title={n.title} subject={n.subject} detail={n.detail} time={when(n, now)}
                  to={n.to} linkLabel={n.toLabel} unread={!readIds.has(n.id)} onOpen={() => markRead([n.id])} />
              ))}
            </BellList>
          ) : pending ? (
            <BellMessage kind="loading">Đang tải...</BellMessage>
          ) : registrations.isError && decisions.isError ? (
            <BellMessage kind="error">Chưa tải được thông báo. Thử lại sau ít phút.</BellMessage>
          ) : all.length > 0 ? (
            <BellMessage kind="clear">Đã xóa hết thông báo đã đọc.</BellMessage>
          ) : (
            <BellMessage kind="empty">Chưa có thông báo nào. Kết quả duyệt đơn, quyết định của Staff về lời mời và tin về buổi tham quan sẽ hiện ở đây.</BellMessage>
          )}
        </BellSection>
        {/* One source failing still shows the other; say which part may be missing. */}
        {notices.length > 0 && registrations.isError && <BellNote>Chưa tải được tin về đơn đăng ký. Bảng này sẽ tự thử lại.</BellNote>}
        {decisions.isError && !(registrations.isError && notices.length === 0) && <BellNote>Chưa tải được quyết định của Staff về lời mời. Bảng này sẽ tự thử lại.</BellNote>}
        {registrations.data && registrations.data.pagination.totalItems > registrations.data.data.length && <BellNote>Thông báo từ các đăng ký tải về gần đây. Mở danh sách để xem đầy đủ hồ sơ.</BellNote>}
      </BellBody>
      <BellFooter to="/dai-dien/dang-ky">Xem tất cả đơn đăng ký</BellFooter>
    </NotificationBell>
  )
}

function when(notice: RepNotice, now: number) {
  return notice.pinned && notice.tone === 'warn' ? 'Nhắc trước 24 giờ' : notice.at > new Date(now).toISOString() ? 'Sắp tới' : formatRelative(notice.at, now)
}
