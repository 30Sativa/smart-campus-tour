import { useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { repButton } from '../rep-classes'

/**
 * Personal-data rules the Representative reads and accepts before a registration or roster is sent.
 *
 * DRAFT WORDING: the legal references and wording below were written by the development team as a reference text,
 * not legal advice. They must be reviewed by someone with legal expertise and approved by the project owner before
 * release. The agreement lives only in the browser for this send; it is not stored by the backend.
 */
export const PRIVACY_CONSENT_LABEL = 'Tôi đã đọc và đồng ý với các quy định trên, và xác nhận có quyền cung cấp thông tin đăng ký và email lời mời trong danh sách này.'

const sections: { title: string; items: string[] }[] = [
  { title: 'Căn cứ tham chiếu', items: [
    'Pháp luật Việt Nam về bảo vệ dữ liệu cá nhân, trong đó có Luật Bảo vệ dữ liệu cá nhân năm 2025 (có hiệu lực từ ngày 01/01/2026), Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân và các văn bản hướng dẫn liên quan.',
    'Luật Tiếp cận thông tin số 01/2026/QH16 (có hiệu lực từ ngày 01/09/2026): việc tiếp cận thông tin thuộc dữ liệu cá nhân cần có sự đồng ý của người đó và thực hiện theo pháp luật về bảo vệ dữ liệu cá nhân; nghiêm cấm phát tán trái pháp luật hoặc cố ý làm lộ thông tin liên quan đến dữ liệu cá nhân.',

  ] },
  { title: 'Thông tin được thu thập', items: [
    'Tên trường, tên đoàn, họ tên và email của người liên hệ.',
    'Với từng dòng lời mời: tên người nhận hoặc tên phòng xem chung, email nhận lời mời và lớp (nếu có).',
  ] },
  { title: 'Mục đích thu thập', items: [
    'Tổ chức đăng ký, xét duyệt từng dòng, gửi lời mời và mã truy cập riêng, vận hành buổi tham quan trực tuyến và thống kê vận hành.',
    'Không dùng để liên hệ tuyển sinh sau buổi. Không gửi thông tin nhận dạng học sinh cho trợ lý AI.',
  ] },
  { title: 'Cam kết của Đại diện', items: [
    'Đã thông báo mục đích trên và có sự đồng ý của từng học sinh có tên trong danh sách, và của cha mẹ hoặc người giám hộ hợp pháp khi pháp luật yêu cầu (ví dụ với học sinh là trẻ em).',
    'Thông tin cung cấp là chính xác, đầy đủ và được cập nhật khi có thay đổi. Chỉ cung cấp thông tin cần cho buổi tham quan.',
    'Khi học sinh hoặc phụ huynh rút lại sự đồng ý, Đại diện loại dòng tương ứng khỏi danh sách hoặc báo cho đơn vị tổ chức.',
  ] },
  { title: 'Quyền của chủ thể dữ liệu', items: [
    'Học sinh, phụ huynh và người liên hệ có quyền được biết về việc xử lý dữ liệu, đồng ý hoặc không đồng ý, rút lại sự đồng ý, xem và yêu cầu chỉnh sửa, yêu cầu xóa, hạn chế hoặc phản đối việc xử lý, và khiếu nại theo quy định của pháp luật.',
    'Yêu cầu được gửi qua Đại diện của trường để chuyển tới đơn vị tổ chức buổi tham quan.',
  ] },
  { title: 'Thời gian lưu trữ', items: [
    'Tên, email và lớp của các dòng lời mời được xóa sau 30 ngày kể từ khi buổi tham quan kết thúc. Hệ thống chỉ giữ mã dòng, trạng thái và số liệu tổng hợp không nhận dạng được người.',
    'Thông tin trường, đoàn và người liên hệ được lưu cùng hồ sơ đăng ký.',
  ] },
]

type DialogProps = { agreed: boolean; confirmLabel: string; onConfirm: () => void; onClose: () => void }

/** Mounted only while open, so each opening starts from the current agreement. */
export function PrivacyConsentDialog({ open, ...props }: DialogProps & { open: boolean }) {
  return open ? <PrivacyConsentPanel {...props} /> : null
}

function PrivacyConsentPanel({ agreed, confirmLabel, onConfirm, onClose }: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  const [checked, setChecked] = useState(agreed)
  const titleId = useId()
  const introId = useId()
  const hintId = useId()
  useEffect(() => { closeRef.current = onClose }, [onClose])
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    // The long text is a focusable region so a keyboard user can scroll it with the arrow keys from the start.
    bodyRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); return }
      if (event.key !== 'Tab') return
      const targets = panelRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex="0"]')
      if (!targets?.length) return
      const first = targets[0], last = targets[targets.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); if (opener && document.contains(opener)) opener.focus() }
  }, [])
  return <div className="rep-dialog-overlay" onClick={onClose}>
    <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={introId} className="rep-dialog rep-dialog--privacy" onClick={event => event.stopPropagation()}>
      <div className="rep-privacy-head"><h2 id={titleId}>Quy định về cung cấp thông tin cá nhân</h2>
        <button type="button" className="rep-privacy-close" aria-label="Đóng quy định" onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </div>
      <p id={introId} className="rep-privacy-intro">Đăng ký này có thông tin cá nhân của người liên hệ và của học sinh được mời. Vui lòng đọc các quy định dưới đây trước khi gửi.</p>
      <div ref={bodyRef} className="rep-privacy-body" tabIndex={0} role="region" aria-label="Nội dung quy định">
        {sections.map(section => <section key={section.title}><h3>{section.title}</h3><ul>{section.items.map(item => <li key={item}>{item}</li>)}</ul></section>)}
      </div>
      <label className="rep-consent"><input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} /><span>{PRIVACY_CONSENT_LABEL}</span></label>
      {!checked && <p id={hintId} className="rep-hint">Đánh dấu ô xác nhận để tiếp tục.</p>}
      <div className="rep-inline-actions rep-dialog-actions">
        <button type="button" className={repButton('secondary')} onClick={onClose}>Đóng</button>
        <button type="button" className={repButton('primary')} disabled={!checked} aria-describedby={checked ? undefined : hintId} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </div>
  </div>
}
