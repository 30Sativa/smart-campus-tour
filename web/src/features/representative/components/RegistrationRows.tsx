import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Search } from 'lucide-react'
import { Pagination } from '../../../components/ui/ConsolePrimitives'
import { usePagination } from '../../../components/ui/use-pagination'
import { foldRosterText } from '../../registrations/roster'
import type { RepresentativeRegistration, RepresentativeRosterRow } from '../api/types'
import { formatDateTime } from '../rep-format'
import { repButton } from '../rep-classes'
import { canRequestRowEmail } from '../row-permissions'

type ParticipationState = NonNullable<RepresentativeRosterRow['participationState']>
const states: Record<ParticipationState, string> = { PENDING: 'Chờ duyệt', ACCEPTED: 'Đã chấp nhận', REJECTED: 'Bị từ chối', REMOVED: 'Đã xóa khỏi danh sách', EXPIRED: 'Đã hết hạn' }
/**
 * What a result means when Staff stored no reason for the row. It is the same sentence on every
 * such row, so it is said once above the table instead of filling a column on each row.
 */
const stateNotes: { state: ParticipationState; label: string; note: string; invitations?: boolean }[] = [
  { state: 'PENDING', label: 'Dòng chờ duyệt', note: 'Chờ Staff xét duyệt; chưa được cấp lời mời.' },
  { state: 'ACCEPTED', label: 'Dòng đã chấp nhận', note: 'Quyền truy cập và kết quả gửi email được theo dõi riêng ở', invitations: true },
  { state: 'EXPIRED', label: 'Dòng hết hạn', note: 'Chưa được duyệt trước giờ tham quan 24 giờ nên đã hết hạn.' },
]
const explainedOnce = new Set<ParticipationState | undefined>(stateNotes.map(item => item.state))
/** Above this many rows the list pages and can be searched, so a large group stays one screen long. */
const PAGE_SIZE = 10

function rowNote(row: RepresentativeRosterRow) {
  if (row.reviewReason) return row.reviewReason
  return explainedOnce.has(row.participationState) ? null : 'Không có lý do được lưu.'
}

export function RegistrationRows({ registration, emailLink, invitationsLink }: { registration: RepresentativeRegistration; emailLink: (id: string) => string; invitationsLink?: string }) {
  const [q, setQ] = useState('')
  const rows = registration.roster
  const searchable = rows.length > PAGE_SIZE
  const needle = foldRosterText(q.trim())
  const matched = useMemo(() => needle ? rows.filter(row => foldRosterText(`${row.displayName} ${row.email} ${row.className ?? ''}`).includes(needle)) : rows, [rows, needle])
  const paging = usePagination(matched, PAGE_SIZE, needle)
  const notes = stateNotes.filter(item => rows.some(row => row.participationState === item.state && !row.reviewReason))

  return <div className="rep-roster">
    {notes.length > 0 && <ul className="rep-roster-notes" aria-label="Ý nghĩa kết quả duyệt">{notes.map(item => <li key={item.state}>
      <b>{item.label}:</b> <span>{item.note}{item.invitations && <> {invitationsLink ? <Link to={invitationsLink} className="rep-text-link">tab Lời mời</Link> : 'tab Lời mời'}.</>}</span>
    </li>)}</ul>}
    {searchable && <label className="rep-search rep-roster-search">
      <Search size={16} aria-hidden="true" />
      <input type="search" aria-label="Tìm dòng trong danh sách" value={q} onChange={event => setQ(event.target.value)} placeholder="Tìm theo họ tên, email hoặc lớp" />
    </label>}
    <div className="rep-table-wrap"><table className="rep-table rep-roster-table" aria-label="Danh sách lời mời">
      <thead><tr>{['Người nhận', 'Email hiện tại', 'Kết quả duyệt', 'Ghi chú'].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{paging.rows.map(row => {
        const note = rowNote(row)
        const canEmail = canRequestRowEmail(registration, row)
        return <tr key={row.id ?? row.rowNumber}>
          <td data-label="Người nhận"><div className="rep-roster-who">
            <strong>{row.displayName}</strong>
            <span className="rep-roster-meta"><span className={`rep-row-type ${row.rowType === 'SHARED_VIEWING' ? 'rep-row-type--shared' : 'rep-row-type--ind'}`}>{row.rowType === 'SHARED_VIEWING' ? 'Điểm xem chung' : 'Cá nhân'}</span>{row.className && <span>Lớp {row.className}</span>}</span>
          </div></td>
          <td data-label="Email hiện tại"><div className="rep-table-cell">{row.email}</div></td>
          <td data-label="Kết quả duyệt"><div className="rep-roster-result">
            <span className={`rep-badge rep-badge--${row.participationState === 'ACCEPTED' ? 'success' : row.participationState === 'REJECTED' ? 'danger' : 'muted'}`}>{row.participationState ? states[row.participationState] : 'Chưa có kết quả theo dòng'}</span>
            {row.reviewedAt && <small className="num">{formatDateTime(row.reviewedAt)}</small>}
          </div></td>
          <td data-label="Ghi chú" data-empty={!note && !canEmail ? '' : undefined}><div className="rep-roster-note">
            {note ? <span>{note}</span> : !canEmail && <span className="rep-muted">-</span>}
            {canEmail && <Link to={emailLink(row.id!)} className={repButton('secondary', 'sm')}>Yêu cầu đổi email</Link>}
          </div></td>
        </tr>
      })}
      {rows.length > 0 && matched.length === 0 && <tr><td colSpan={4} className="rep-muted">Không có dòng khớp "{q}".</td></tr>}
      </tbody>
    </table>{!rows.length && <p className="rep-hint">Đăng ký không có dòng lời mời.</p>}</div>
    <Pagination page={paging.page} pageCount={paging.pageCount} total={paging.total} pageSize={paging.pageSize} label="Trang danh sách lời mời" onPage={paging.setPage} />
  </div>
}
