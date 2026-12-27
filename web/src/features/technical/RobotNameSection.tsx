import { useState, type FormEvent } from 'react'
import { Pencil } from 'lucide-react'
import { RefreshButton } from '../../components/ui/ConsolePrimitives'
import { Notice } from '../../components/ui/Notice'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { robotNameHint, robotRenameErrorText } from './robot-text'
import { apiErrorCode } from '../../api/error-text'
import type { PhysicalRobotOption } from '../robots/api/robots'
import { useRenamePhysicalRobot } from './robot-hooks'

/**
 * ADR-0085: the name is display only and changes in any state, out of use or in a Tour included; the code under the
 * title never changes. The form stays inside the setup dialog, and a stale version keeps what was typed for the retry.
 */
export function RobotNameSection({ robot, refreshing, onRefresh }: { robot: PhysicalRobotOption; refreshing: boolean; onRefresh: () => void }) {
  const rename = useRenamePhysicalRobot()
  const [draft, setDraft] = useState<string | null>(null)
  const current = robot.displayName ?? ''
  const stop = () => { setDraft(null); rename.reset() }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const displayName = draft?.trim() ?? ''
    if (!displayName || rename.isPending) return
    rename.mutate({ id: robot.id, requestId: crypto.randomUUID(), expectedConfigVersion: robot.configVersion, displayName }, { onSuccess: () => setDraft(null) })
  }
  const stale = rename.isError && apiErrorCode(rename.error) === 'ROBOT_CONCURRENCY_CONFLICT'
  if (draft === null) return (
    <section aria-label="Tên robot" className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
      <p className="min-w-0 text-[#334155]"><span className="text-[#64748b]">Tên robot: </span><span className="font-semibold text-[#0f172a]">{current || '-'}</span></p>
      <button type="button" aria-label="Đổi tên" title="Đổi tên" onClick={() => setDraft(current)}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-[#475569] transition-colors duration-150 hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2d719e] motion-reduce:transition-none"><Pencil size={15} aria-hidden="true" /></button>
    </section>
  )
  return (
    <form aria-label="Đổi tên robot" className="space-y-2 rounded-lg border border-[#e2e8f0] p-3" onSubmit={submit}>
      <label className={labelClass} htmlFor={`robot-rename-${robot.id}`}>Tên robot</label>
      <input id={`robot-rename-${robot.id}`} className={inputClass} required maxLength={150} autoFocus disabled={rename.isPending} value={draft} placeholder="Ví dụ: Robot hướng dẫn 1"
        aria-describedby={`robot-rename-hint-${robot.id}`} onChange={event => { setDraft(event.target.value); if (!rename.isPending && !stale) rename.reset() }} />
      <p id={`robot-rename-hint-${robot.id}`} className="text-xs text-[#64748b]">{robotNameHint}</p>
      {rename.isError && <Notice tone="danger" action={stale && <RefreshButton refreshing={refreshing} onClick={() => { rename.reset(); onRefresh() }} label="Tải lại" busyLabel="Đang tải…" />}>
        {robotRenameErrorText(rename.error)}
      </Notice>}
      <div className="flex justify-end gap-2">
        <button type="button" className={buttonClass('secondary', 'sm')} disabled={rename.isPending} onClick={stop}>Hủy</button>
        <button type="submit" className={buttonClass('primary', 'sm')} disabled={rename.isPending || !draft.trim() || draft.trim() === current.trim()}>{rename.isPending ? 'Đang lưu…' : 'Lưu'}</button>
      </div>
    </form>
  )
}
