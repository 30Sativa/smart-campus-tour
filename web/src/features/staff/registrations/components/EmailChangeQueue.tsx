import { buttonClass, rowClass, tdClass } from '../../../../components/ui/ui-classes'
import { useNow } from '../../../../components/ui/use-now'
import { expiryLabel, reviewTime } from '../presentation'
import type { EmailChangeQueueItem } from '../use-email-change-queue'
import { Waited } from './Waited'

/** The kind of work a queue row asks for, so a merged list reads at a glance. */
export function WorkKind({ kind }: { kind: 'registration' | 'rows' | 'email' }) {
  const [label, tone] = kind === 'email' ? ['Đổi email', 'border-[#e3d7f5] bg-[#f6f1fd] text-[#6b46a8]']
    : kind === 'rows' ? ['Dòng mới', 'border-[#cfe0ee] bg-[#edf5fb] text-[#2d719e]']
    : ['Đăng ký mới', 'border-[#cfe0ee] bg-[#edf5fb] text-[#2d719e]']
  return <span className={`mt-1 inline-flex rounded-full border px-2 py-px text-[11px] font-semibold whitespace-nowrap ${tone}`}>{label}</span>
}

export function EmailChangeQueueRow({ item, onOpen }: { item: EmailChangeQueueItem; onOpen: (registrationId: string) => void }) {
  const now = useNow(30_000)
  const { request, summary } = item
  const open = () => onOpen(request.registrationId)
  const expiry = expiryLabel(request.expiresAt, now)
  const name = summary?.groupName ?? 'Đăng ký'
  return <tr onClick={open} className={`${rowClass} cursor-pointer`}>
    <td className={tdClass}><p className="font-semibold text-[#0f172a]">{summary?.groupName ?? 'Đang tải đoàn…'}</p>{summary && <p className="text-[11.5px] text-[#64748b]">{summary.schoolName}</p>}<WorkKind kind="email" /></td>
    <td className={tdClass}>{summary && <><p>{summary.tourName}</p><p className="text-[11.5px] text-[#64748b]">{reviewTime(summary.tourScheduledStartAt)}</p></>}</td>
    <td className={tdClass}>{summary?.representativeName}</td>
    <td className={tdClass}><p>Dòng {request.rowNumber}</p><p className="text-[11.5px] break-all text-[#64748b]">Cũ: {request.currentEmail}</p><p className="text-[11.5px] break-all text-[#0f172a]">Mới: {request.proposedEmail}</p></td>
    <td className={tdClass}><Waited since={request.createdAt} />{expiry && <p className="mt-1 text-[11.5px] text-[#92400e]">{expiry}</p>}</td>
    <td className={`${tdClass} sticky right-0 bg-white text-right`}><button type="button" onClick={event => { event.stopPropagation(); open() }} className={buttonClass('secondary', 'sm')}>Xem & duyệt{' '}<span className="sr-only">đổi email {name} dòng {request.rowNumber}</span></button></td>
  </tr>
}
