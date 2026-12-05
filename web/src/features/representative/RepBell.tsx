import { useState } from 'react'
import { useAuthStore } from '../../stores/auth-store'
import { BellBody, BellFooter, BellList, BellMarkRead, BellMessage, BellNote, BellRow, BellSection, NotificationBell, type BellTone } from '../../components/ui/NotificationBell'
import { useNow } from '../staff/use-now'
import { useRepRegistrations } from './representative-hooks'
import { buildRepNotices, type RepNotice, type RepNoticeTone } from './rep-notices'
import { formatRelative } from './rep-format'

const READ_KEY = 'rep-notices-read:'
const READ_CAP = 300

const TONE: Record<RepNoticeTone, BellTone> = { ok: 'ok', bad: 'danger', warn: 'warn', info: 'info', mute: 'muted' }

function loadRead(owner: string): string[] {
  try {
    const raw = localStorage.getItem(READ_KEY + owner)
    const list: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}
function saveRead(owner: string, ids: string[]) {
  try { localStorage.setItem(READ_KEY + owner, JSON.stringify(ids.slice(-READ_CAP))) } catch { /* private mode: reads stay for this visit */ }
}

/**
 * The representative's bell: review results and Tour news for their own
 * registrations, with "đã đọc" remembered per account on this browser. Drawn
 * by the same bell as Staff and Technical.
 */
export function RepBell() {
  const owner = useAuthStore((s) => s.user?.userId) ?? ''
  const registrations = useRepRegistrations({ size: 50 })
  const now = useNow(60_000)
  const notices = registrations.data ? buildRepNotices(registrations.data.data, now) : []
  const [read, setRead] = useState<{ owner: string; ids: string[] }>(() => ({ owner, ids: loadRead(owner) }))
  if (read.owner !== owner) setRead({ owner, ids: loadRead(owner) })
  const readSet = new Set(read.ids)
  const unread = notices.filter((n) => !readSet.has(n.id))
  const urgent = unread.some((n) => n.tone === 'bad')

  const markRead = (ids: string[]) => {
    const next = [...read.ids.filter((id) => !ids.includes(id)), ...ids]
    setRead({ owner, ids: next })
    saveRead(owner, next)
  }

  const label = unread.length ? `Thông báo, ${unread.length} chưa đọc` : 'Thông báo'
  return (
    <NotificationBell count={unread.length} urgent={urgent} label={label}>
      <BellBody>
        <BellSection title="Thông báo" action={unread.length > 0 ? <BellMarkRead count={unread.length} onClick={() => markRead(notices.map((n) => n.id))} /> : undefined}>
          {registrations.isPending ? (
            <BellMessage kind="loading">Đang tải...</BellMessage>
          ) : registrations.isError ? (
            <BellMessage kind="error">Chưa tải được thông báo. Thử lại sau ít phút.</BellMessage>
          ) : notices.length === 0 ? (
            <BellMessage kind="empty">Chưa có thông báo nào. Kết quả duyệt đơn và tin về buổi tham quan sẽ hiện ở đây.</BellMessage>
          ) : (
            <BellList>
              {notices.map((n) => (
                <BellRow key={n.id} tone={TONE[n.tone]} title={n.title} subject={n.subject} detail={n.detail} time={when(n, now)}
                  to={n.to} linkLabel={n.toLabel} unread={!readSet.has(n.id)} onOpen={() => markRead([n.id])} />
              ))}
            </BellList>
          )}
        </BellSection>
        {registrations.data && registrations.data.pagination.totalItems > registrations.data.data.length && <BellNote>Thông báo từ các đăng ký tải về gần đây. Mở danh sách để xem đầy đủ hồ sơ.</BellNote>}
      </BellBody>
      <BellFooter to="/dai-dien/dang-ky">Xem tất cả đơn đăng ký</BellFooter>
    </NotificationBell>
  )
}

function when(notice: RepNotice, now: number) {
  return notice.pinned && notice.tone === 'warn' ? 'Nhắc trước 24 giờ' : notice.at > new Date(now).toISOString() ? 'Sắp tới' : formatRelative(notice.at, now)
}
