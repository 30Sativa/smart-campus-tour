import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { ShieldAlert } from 'lucide-react'
import { FilterBar, PageHeader, Pagination, panelClass } from '../../components/ui/ConsolePrimitives'
import { ActiveFilters, FilterPopover, type FilterCondition } from '../../components/ui/FilterPopover'
import { isoToDisplay } from '../../components/ui/date-time'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass, inputClass, labelClass, tdClass, thClass } from '../../components/ui/ui-classes'
import { apiClient } from '../../api/client'
import type { ApiResponse } from '../../api/contracts/shared'
import type { RobotCredentialAudit, RobotCredentialView } from '../../features/technical/api/technical'
import { Notice } from '../../components/ui/Notice'
import { EmptyState } from '../../components/ui/EmptyState'
import { errorText } from '../../api/error-text'
import { stamp } from '../../components/ui/campus-time'
import { ConsolePage } from '../../components/ui/ConsolePage'
import { SkeletonRows } from '../../components/ui/ConsoleTable'

type AuditPage = { items: RobotCredentialAudit[]; page: number; pageSize: number; totalItems: number }
type Filters = { action: string; robotCode: string; actorUserId: string; from: string; to: string }
const blankFilters: Filters = { action: '', robotCode: '', actorUserId: '', from: '', to: '' }
const FILTER_LABEL: Record<keyof Filters, string> = {
  action: 'Thao tác', robotCode: 'Mã robot', actorUserId: 'Người thực hiện (ID)', from: 'Từ thời điểm', to: 'Đến thời điểm',
}
const ACTION_LABEL: Record<string, string> = {
  ROBOT_CREDENTIAL_ISSUED: 'Cấp khóa', ROBOT_CREDENTIAL_ROTATED: 'Cấp lại', ROBOT_CREDENTIAL_REVOKED: 'Thu hồi',
}

/** A `datetime-local` value is yyyy-mm-ddThh:mm; a chip reads it back as dd/mm/yyyy hh:mm. */
function stampLabel(value: string) {
  return `${isoToDisplay(value.slice(0, 10))}${value.length > 10 ? ` ${value.slice(11, 16)}` : ''}`
}

export default function AdminRobotCredentialsPage() {
  const client = useQueryClient()
  const [filters, setFilters] = useState(blankFilters)
  const [page, setPage] = useState(1)
  const [robotCode, setRobotCode] = useState('')
  const [reason, setReason] = useState('')
  const [selectedRobot, setSelectedRobot] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmingRevoke, setConfirmingRevoke] = useState(false)
  // Emergency revoke is rare, so it waits behind one header button and the history comes first.
  const [revokeOpen, setRevokeOpen] = useState(false)
  const audit = useQuery({
    queryKey: ['admin', 'robot-credential-audit', filters, page],
    queryFn: () => {
      const query = new URLSearchParams({ page: String(page) })
      if (filters.action) query.set('action', filters.action)
      if (filters.robotCode.trim()) query.set('robotCode', filters.robotCode.trim())
      if (filters.actorUserId.trim()) query.set('actorUserId', filters.actorUserId.trim())
      if (filters.from) query.set('from', new Date(filters.from).toISOString())
      if (filters.to) query.set('to', new Date(filters.to).toISOString())
      return apiClient<ApiResponse<AuditPage>>(`/api/admin/audit-logs?${query}`).then(response => response.data!)
    },
  })
  const credential = useQuery({
    queryKey: ['admin', 'robot-credential-status', selectedRobot],
    queryFn: () => apiClient<ApiResponse<RobotCredentialView>>(`/api/robots/${encodeURIComponent(selectedRobot)}/credential`).then(response => response.data!),
    enabled: Boolean(selectedRobot), retry: false,
  })
  const revoke = useMutation({
    mutationFn: () => apiClient<ApiResponse<unknown>>(`/api/robots/${encodeURIComponent(selectedRobot)}/credential/revoke`, {
      method: 'POST', json: { requestId: crypto.randomUUID(), expectedConfigVersion: credential.data!.configVersion, reason: reason.trim() },
    }),
    onSuccess: async () => {
      setReason(''); setActionError(null)
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'robot-credential-status', selectedRobot] }),
        client.invalidateQueries({ queryKey: ['admin', 'robot-credential-audit'] }),
      ])
    },
    onError: error => setActionError(errorText(error)),
  })
  const selectRobot = () => { if (robotCode.trim()) setSelectedRobot(robotCode.trim()) }
  const totalPages = Math.max(1, Math.ceil((audit.data?.totalItems ?? 0) / (audit.data?.pageSize ?? 50)))
  const change = (patch: Partial<Filters>) => { setFilters(value => ({ ...value, ...patch })); setPage(1) }
  const field = (name: keyof Filters) => <div>
    <label className={labelClass} htmlFor={`audit-${name}`}>{FILTER_LABEL[name]}</label>
    <input id={`audit-${name}`} type={name === 'from' || name === 'to' ? 'datetime-local' : 'text'} className={`${inputClass} mt-1`}
      value={filters[name]} onChange={event => change({ [name]: event.target.value })} />
  </div>
  // The log is filtered on the server, so each condition only knows how to drop itself.
  const conditions: FilterCondition[] = [
    ...(filters.action ? [{ id: 'action', label: ACTION_LABEL[filters.action] ?? filters.action, onRemove: () => change({ action: '' }) }] : []),
    ...(filters.actorUserId.trim() ? [{ id: 'actor', label: `Người thực hiện: ${filters.actorUserId.trim()}`, onRemove: () => change({ actorUserId: '' }) }] : []),
    ...(filters.from ? [{ id: 'from', label: `Từ ${stampLabel(filters.from)}`, onRemove: () => change({ from: '' }) }] : []),
    ...(filters.to ? [{ id: 'to', label: `Đến ${stampLabel(filters.to)}`, onRemove: () => change({ to: '' }) }] : []),
  ]

  return <ConsolePage>
    <PageHeader eyebrow="Quản trị" title="Lịch sử khóa robot" description="Xem lịch sử cấp, cấp lại và thu hồi khóa. Admin chỉ có quyền thu hồi khẩn cấp; không thể cấp hoặc xem bí mật khóa."
      action={<button type="button" className={buttonClass('danger')} onClick={() => setRevokeOpen(true)}><ShieldAlert size={15} aria-hidden="true" />Thu hồi khẩn cấp</button>} />
    <Modal open={revokeOpen} title="Thu hồi khẩn cấp" description="MiniPC sẽ mất kết nối sau khi thu hồi. Technical Staff cần cấp khóa mới riêng." onClose={() => { if (!confirmingRevoke) setRevokeOpen(false) }}
      footer={<div className="flex justify-end"><button type="button" className={buttonClass('secondary')} onClick={() => setRevokeOpen(false)}>Đóng</button></div>}>
      <section className="space-y-3" aria-label="Thu hồi khẩn cấp khóa robot">
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={labelClass} htmlFor="admin-credential-robot">Mã robot vật lý</label><input id="admin-credential-robot" className={`${inputClass} mt-1`} value={robotCode} onChange={event => setRobotCode(event.target.value)} /></div>
          <button type="button" className={buttonClass('secondary')} onClick={selectRobot}>Tải trạng thái khóa</button>
        </div>
        {selectedRobot && credential.data && <p className="text-sm" role="status">{selectedRobot}: {credential.data.status === 'ACTIVE' ? `Đang hoạt động · …${credential.data.hint ?? '????'}` : credential.data.status === 'REVOKED' ? 'Đã thu hồi' : 'Chưa cấp'}</p>}
        {credential.isError && <p role="alert" className="text-sm text-[#b23e31]">{errorText(credential.error)}</p>}
        {credential.data?.status === 'ACTIVE' && <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1"><label className={labelClass} htmlFor="admin-revoke-reason">Lý do thu hồi (bắt buộc)</label><input id="admin-revoke-reason" className={`${inputClass} mt-1`} maxLength={500} placeholder="Ví dụ: Thay MiniPC mới" value={reason} onChange={event => setReason(event.target.value)} /></div>
          <button type="button" className={buttonClass('danger')} disabled={revoke.isPending || !reason.trim()} onClick={() => setConfirmingRevoke(true)}>Thu hồi khóa</button>
        </div>}
        {revoke.isPending && <p role="status" className="text-sm">Đang thu hồi…</p>}
        {actionError && <p role="alert" className="text-sm text-[#b23e31]">{actionError}</p>}
      </section>
    </Modal>
    {confirmingRevoke && <ConfirmationDialog open withReason={false} tone="danger" title={`Thu hồi khóa của ${selectedRobot}?`} description="MiniPC sẽ mất kết nối ngay. Technical Staff cần cấp khóa mới riêng." confirmLabel="Thu hồi khóa" onConfirm={() => { setConfirmingRevoke(false); revoke.mutate() }} onCancel={() => setConfirmingRevoke(false)} />}
    <section className={panelClass} aria-label="Bộ lọc nhật ký khóa robot">
      {/* One toolbar row: a robot code is typed straight in, while the kind of change, who made it and
          the time window sit behind "Lọc" so five controls no longer share the head of the table. */}
      <FilterBar
        search={field('robotCode')}
        trailing={<FilterPopover
          title="Lọc lịch sử khóa"
          description="Thao tác, người thực hiện và khoảng thời điểm"
          activeCount={conditions.length}
          resultCount={audit.data?.totalItems}
          resultNoun="bản ghi"
          onReset={() => change({ action: '', actorUserId: '', from: '', to: '' })}
        >
          <div>
            <label className={labelClass} htmlFor="audit-action">Thao tác</label>
            <select id="audit-action" className={`${inputClass} mt-1`} value={filters.action} onChange={event => change({ action: event.target.value })}>
              <option value="">Tất cả</option>
              {Object.entries(ACTION_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </div>
          {field('actorUserId')}
          {field('from')}
          {field('to')}
        </FilterPopover>}
        conditions={<ActiveFilters conditions={conditions} onClearAll={() => change(blankFilters)} />}
      />
      {audit.isPending ? <SkeletonRows rows={5} label="Đang tải nhật ký khóa robot" /> : audit.isError ? <div className="p-4"><Notice tone="danger">{errorText(audit.error)}</Notice></div> : audit.data?.items.length === 0 ? (conditions.length || filters.robotCode.trim()
        ? <EmptyState variant="noMatch" title="Không có nhật ký nào phù hợp" conditions={[
          ...(filters.robotCode.trim() ? [{ id: 'robot', label: `Mã robot "${filters.robotCode.trim()}"`, onRemove: () => change({ robotCode: '' }) }] : []),
          ...conditions,
        ]} onClear={() => change(blankFilters)} />
        : <EmptyState variant="empty" title="Chưa có nhật ký khóa robot" description="Lịch sử xuất hiện sau lần cấp, cấp lại hoặc thu hồi khóa đầu tiên." />) : <>
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left"><thead className="border-b border-[#e2e8f0]"><tr>{['Thời điểm', 'Mã robot', 'Thao tác', 'Người thực hiện', 'Nguồn', 'Hint', 'Lý do'].map(value => <th key={value} className={thClass}>{value}</th>)}</tr></thead><tbody className="divide-y divide-[#eef1f4]">{audit.data?.items.map(row => <tr key={row.id}><td className={tdClass}>{stamp(row.occurredAt)}</td><td className={`${tdClass} font-mono`}>{row.robotCode}</td><td className={tdClass}>{row.action.replace('ROBOT_CREDENTIAL_', '')}</td><td className={tdClass}>{row.actorName ?? 'CLI'}</td><td className={tdClass}>{row.source}</td><td className={`${tdClass} font-mono`}>{row.hint ? `…${row.hint}` : '—'}</td><td className={tdClass}>{row.reason ?? '—'}</td></tr>)}</tbody></table></div>
        {totalPages <= 1 && <p className="border-t border-[#eef1f4] px-4 py-2 text-xs text-[#64748b] tabular-nums">{audit.data?.totalItems ?? 0} bản ghi</p>}
        <Pagination page={page} pageCount={totalPages} total={audit.data?.totalItems ?? 0} pageSize={audit.data?.pageSize ?? 50} onPage={setPage} label="Phân trang lịch sử khóa robot" />
      </>}
    </section>
  </ConsolePage>
}
