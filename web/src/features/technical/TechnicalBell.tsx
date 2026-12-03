import { BellBody, BellList, BellMessage, BellRow, BellSection, NotificationBell, type BellTone } from '../../components/ui/NotificationBell'
import { usePhysicalRobots, useTechnicalDashboard } from './technical-hooks'
import { actionItemDescription, hasMapMismatch } from './robot-readiness'
import { technicalInternalLink } from './technical-nav'
import { formatTime } from '../../components/ui/date-time'

/** The bell re-reads the Dashboard on its own; the Dashboard page polls faster while it is open. */
const POLL_MS = 60_000

const RANK: Record<string, number> = { DANGER: 0, WARNING: 1 }
const TONE: Record<string, BellTone> = { DANGER: 'danger', WARNING: 'warn' }

/**
 * The Technical bell: the work items the Dashboard already lists (held robots,
 * map mismatches, POI and route queues), from the same `/api/technical/dashboard`
 * read and the same cache. They are open work, not notices, so nothing is marked
 * read: an item leaves the bell when the work is done.
 */
export function TechnicalBell() {
  const dashboard = useTechnicalDashboard(POLL_MS)
  const items = [...(dashboard.data?.actionItems ?? [])].sort((a, b) => (RANK[a.severity] ?? 2) - (RANK[b.severity] ?? 2))
  const robots = usePhysicalRobots(hasMapMismatch(items))
  const urgent = items.filter((item) => item.severity === 'DANGER').length

  const parts = [items.length ? `${items.length} việc đang chờ` : '', urgent ? `${urgent} nghiêm trọng` : ''].filter(Boolean)
  const label = parts.length ? `Thông báo, ${parts.join(', ')}` : 'Thông báo'
  return (
    <NotificationBell count={items.length} urgent={urgent > 0} label={label}>
      <BellBody>
        <BellSection title="Việc đang chờ" count={items.length} urgent={urgent > 0}>
          {/* A failed re-read keeps the last list; say how old it is so it is not taken as current. */}
          {dashboard.isError && dashboard.data && <p role="status" className="border-b border-[#f1f5f9] bg-[#fffbeb] px-4 py-2 text-xs font-semibold text-[#8a5a06]">Không cập nhật được từ {formatTime(dashboard.dataUpdatedAt)}</p>}
          {items.length > 0 ? (
            <BellList>
              {items.map((item, index) => (
                <BellRow key={`${item.type}-${item.targetId ?? index}`} tone={TONE[item.severity] ?? 'info'} title={item.title}
                  detail={actionItemDescription(item, robots.data)} to={technicalInternalLink(item.linkUrl)} linkLabel="Mở" />
              ))}
            </BellList>
          ) : dashboard.isError ? (
            <BellMessage kind="error">Không đọc được việc đang chờ. Bảng này sẽ tự thử lại; mở Tổng quan để kiểm tra.</BellMessage>
          ) : dashboard.isPending ? (
            <BellMessage kind="loading">Đang tải...</BellMessage>
          ) : (
            <BellMessage kind="clear">Không có việc đang chờ.</BellMessage>
          )}
        </BellSection>
      </BellBody>
    </NotificationBell>
  )
}
