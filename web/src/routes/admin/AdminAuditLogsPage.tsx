import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FilterBar, LoadErrorPanel, PageHeader, Pagination, panelClass } from '../../components/ui/ConsolePrimitives'
import { ActiveFilters, FilterPopover, type FilterCondition } from '../../components/ui/FilterPopover'
import { DateInput } from '../../components/ui/DateInput'
import { EmptyState } from '../../components/ui/EmptyState'
import { formatDateTime, isoToDisplay } from '../../components/ui/date-time'
import { buttonClass, inputClass, labelClass, rowClass, thClass } from '../../components/ui/ui-classes'
import { AUDIT_PAGE_SIZE, listAuditLogs, type AuditLogEntry } from '../../features/administration/audit/audit-api'
import { AUDIT_ACTION_GROUPS, auditActionLabel, auditActorLabel, auditEntityLabel, auditResult, auditTargetLabel } from '../../features/administration/audit/audit-labels'
import { useDebouncedValue } from '../../components/ui/use-debounced-value'
import { errorText } from '../../api/error-text'
import { ToneBadge } from '../../components/ui/ToneBadge'
import { ConsolePage } from '../../components/ui/ConsolePage'
import { SkeletonRows } from '../../components/ui/ConsoleTable'

const blankFilters = { action: '', actor: '', from: '', to: '' }
const COLUMNS = ['Thời điểm', 'Thao tác', 'Đối tượng', 'Người thực hiện', 'Kết quả']
// Below md each row is a card: cells stack and name their column, so nothing scrolls sideways.
const cellClass = 'block px-4 py-1 text-sm md:table-cell md:py-3 md:align-middle before:block before:text-[11px] before:font-semibold before:text-muted before:content-[attr(data-label)] md:before:hidden'

/** Read-only view of the append-only audit log: who did what, on what, and when. */
export default function AdminAuditLogsPage() {
  const [filters, setFilters] = useState(blankFilters)
  const [page, setPage] = useState(1)
  const actor = useDebouncedValue(filters.actor, 300)
  const query = { ...filters, actor, page }
  const logs = useQuery({ queryKey: ['admin', 'system-audit-logs', query], queryFn: () => listAuditLogs(query) })
  const change = (patch: Partial<typeof blankFilters>) => { setFilters(value => ({ ...value, ...patch })); setPage(1) }
  const filtered = Object.values(filters).some(Boolean)
  // The log is filtered on the server, so each condition only knows how to drop itself.
  const conditions: FilterCondition[] = [
    ...(filters.action ? [{ id: 'action', label: auditActionLabel(filters.action), onRemove: () => change({ action: '' }) }] : []),
    ...(filters.from ? [{ id: 'from', label: `Từ ${isoToDisplay(filters.from)}`, onRemove: () => change({ from: '' }) }] : []),
    ...(filters.to ? [{ id: 'to', label: `Đến ${isoToDisplay(filters.to)}`, onRemove: () => change({ to: '' }) }] : []),
  ]

  return <ConsolePage>
    <PageHeader eyebrow="Giám sát" title="Nhật ký hệ thống" description="Xem ai đã làm gì, trên đối tượng nào và khi nào." />
    <section className={panelClass} aria-label="Nhật ký hệ thống">
      {/* One toolbar row: the name is typed straight in, while the kind of action and the day range
          sit behind "Lọc" so four controls no longer share the head of the table. */}
      <FilterBar
        search={<div><label className={labelClass} htmlFor="audit-actor">Người thực hiện</label><input id="audit-actor" className={`${inputClass} mt-1`} maxLength={100} placeholder="Tên hoặc tên đăng nhập" value={filters.actor} onChange={event => change({ actor: event.target.value })} /></div>}
        trailing={<FilterPopover
          title="Lọc nhật ký"
          description="Loại thao tác và khoảng ngày"
          activeCount={conditions.length}
          resultCount={logs.data?.pagination.totalItems}
          resultNoun="dòng nhật ký"
          onReset={() => change({ action: '', from: '', to: '' })}
        >
          <div><label className={labelClass} htmlFor="audit-action">Thao tác</label><select id="audit-action" className={`${inputClass} mt-1`} value={filters.action} onChange={event => change({ action: event.target.value })}>
            <option value="">Tất cả thao tác</option>
            {AUDIT_ACTION_GROUPS.map(group => <optgroup key={group.label} label={group.label}>{Object.entries(group.actions).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</optgroup>)}
          </select></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={labelClass} htmlFor="audit-from">Từ ngày</label><DateInput id="audit-from" className={`${inputClass} mt-1`} value={filters.from} max={filters.to || undefined} onChange={from => change({ from })} /></div>
            <div><label className={labelClass} htmlFor="audit-to">Đến ngày</label><DateInput id="audit-to" className={`${inputClass} mt-1`} value={filters.to} min={filters.from || undefined} onChange={to => change({ to })} /></div>
          </div>
        </FilterPopover>}
        conditions={<ActiveFilters conditions={conditions} />}
        note={filtered ? <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => change(blankFilters)}>Xóa lọc</button> : undefined}
      />
      {logs.isPending ? <SkeletonRows rows={6} label="Đang tải nhật ký" />
        : logs.isError ? <div className="p-4"><LoadErrorPanel title={errorText(logs.error)} onRetry={() => void logs.refetch()} /></div>
        : !logs.data.data.length ? (filtered ? <EmptyState variant="noMatch" onClear={() => change(blankFilters)} /> : <EmptyState variant="empty" title="Chưa có nhật ký" />)
        : <>
          <table className="block w-full text-left md:table">
            <thead className="hidden border-b border-[#e2e8f0] md:table-header-group"><tr>{COLUMNS.map(title => <th key={title} className={thClass}>{title}</th>)}</tr></thead>
            <tbody className="block divide-y divide-[#eef1f4] md:table-row-group">{logs.data.data.map(entry => <AuditRow key={entry.id} entry={entry} />)}</tbody>
          </table>
          <Pagination page={page} pageCount={logs.data.pagination.totalPages} total={logs.data.pagination.totalItems} pageSize={AUDIT_PAGE_SIZE} onPage={setPage} label="Phân trang nhật ký" />
        </>}
    </section>
  </ConsolePage>
}

function AuditRow({ entry }: { entry: AuditLogEntry }) {
  const result = auditResult(entry.resultCode)
  const target = auditTargetLabel(entry, formatDateTime)
  return <tr className={`${rowClass} block py-2 md:table-row md:py-0`}>
    <td data-label={COLUMNS[0]} className={`${cellClass} text-xs text-[#64748b] tabular-nums md:whitespace-nowrap`}>{formatDateTime(entry.occurredAt)}</td>
    <td data-label={COLUMNS[1]} className={`${cellClass} font-medium text-[#0f172a]`}>{auditActionLabel(entry.action)}</td>
    <td data-label={COLUMNS[2]} className={cellClass}>{auditEntityLabel(entry.entityType)}{target && <p className="text-[11.5px] break-words text-[#64748b]">{target}</p>}</td>
    <td data-label={COLUMNS[3]} className={cellClass}>{auditActorLabel(entry)}</td>
    <td data-label={COLUMNS[4]} className={cellClass}>{result ? <ToneBadge tone={result.tone}>{result.label}</ToneBadge> : '-'}</td>
  </tr>
}
