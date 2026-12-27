import { useState } from 'react'
import { Check } from 'lucide-react'
import { buttonClass } from '../../../components/ui/ui-classes'
import { ConfirmationDialog } from '../../../components/ui/ConfirmationDialog'
import type { PoiProposal } from '../../technical/api/technical'
import { useApprovePoiNarration, usePoiNarrations } from '../../technical/technical-hooks'
import { narrationErrorText } from '../../technical/technical-format'
import { narrationDiff } from './narration-diff'
import { errorText } from '../../../api/error-text'

/**
 * Approves a POI's saved narration draft from the POI card, without opening the POI page (ADR-0060). The dialog loads
 * the versions when it opens and shows the draft against the version in use, the same reading the POI page gives the
 * approver. The card gives the draft's last editor no button; the server stays the gate for that rule and for a
 * draft that changed meanwhile.
 */
export function QuickApproveNarration({ proposal, primary = false }: { proposal: PoiProposal; primary?: boolean }) {
  const [open, setOpen] = useState(false)
  const versions = usePoiNarrations(open ? proposal.id : undefined)
  const approve = useApprovePoiNarration()
  const list = versions.data ?? []
  const draft = list.find(item => item.state === 'DRAFT') ?? null
  const approved = list.find(item => item.state === 'APPROVED') ?? null
  const close = () => { setOpen(false); approve.reset() }
  const confirm = () => {
    if (!draft) return
    approve.mutate({ proposalId: proposal.id, revisionNumber: draft.revisionNumber, expectedRowVersion: draft.rowVersion }, { onSuccess: () => setOpen(false) })
  }
  return <>
    <button type="button" onClick={() => setOpen(true)} className={buttonClass(primary ? 'primary' : 'secondary', 'sm')}><Check size={14} aria-hidden="true" />Xem và duyệt</button>
    <ConfirmationDialog open={open} withReason={false} title={draft ? `Duyệt thuyết minh phiên bản ${draft.revisionNumber}` : 'Duyệt thuyết minh'}
      confirmLabel="Duyệt" busyLabel="Đang duyệt…" busy={approve.isPending} confirmDisabled={!draft}
      error={approve.error ? narrationErrorText(approve.error).text : null}
      description={`${proposal.revision.name}. Tuyến lưu từ bây giờ sẽ dùng nội dung này. Tuyến và Tour đã có vẫn giữ nội dung cũ.`}
      onConfirm={confirm} onCancel={close}>
      {versions.isPending ? <p aria-busy="true" className="text-sm text-[#64748b]">Đang tải thuyết minh…</p>
        : versions.isError ? <p role="alert" className="text-sm text-[#b23e31]">Không tải được thuyết minh. {errorText(versions.error)}</p>
        : !draft ? <p className="text-sm text-[#64748b]">Không còn bản đang soạn để duyệt.</p>
        : <div>
          <p className="text-xs text-[#718096]">{approved ? `So với bản đang dùng (phiên bản ${approved.revisionNumber}): phần thêm tô xanh, phần bỏ gạch đỏ.` : 'Chưa có bản đang dùng; toàn bộ nội dung là phần thêm.'}</p>
          <p aria-label="Nội dung chờ duyệt" className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3 text-sm whitespace-pre-wrap text-[#2d3748]">
            {narrationDiff(approved?.narrationText ?? '', draft.narrationText).map((part, index) => part.kind === 'added'
              ? <ins key={index} className="rounded bg-[#dcfce7] text-[#166534] no-underline">{part.text}</ins>
              : part.kind === 'removed' ? <del key={index} className="rounded bg-[#fde2e1] text-[#a4473d]">{part.text}</del>
              : <span key={index}>{part.text}</span>)}
          </p>
          <p className="mt-1 text-xs text-[#718096]">Sửa lần cuối bởi {draft.lastEditedByName}.</p>
        </div>}
    </ConfirmationDialog>
  </>
}
