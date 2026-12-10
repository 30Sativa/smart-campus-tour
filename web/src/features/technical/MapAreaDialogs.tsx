import { useId, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/client'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { inputClass } from '../../components/ui/ui-classes'
import type { MapAreaOption } from './api/technical'
import { errorText } from './technical-format'
import { useDeleteMapArea, useRetireMapArea } from './technical-hooks'

type Blocker = { code: string; message: string }

/** `errors.blockers` of a refused area action: robots and Tours (AREA_IN_USE) or kinds of data (AREA_HAS_DATA). */
function refusalBlockers(error: unknown): Blocker[] {
  if (!(error instanceof ApiError) || !error.body) return []
  try {
    const blockers = (JSON.parse(error.body) as { errors?: { blockers?: unknown } }).errors?.blockers
    if (!Array.isArray(blockers)) return []
    return (blockers as unknown[]).filter((item): item is Blocker =>
      typeof item === 'object' && item !== null && typeof (item as Blocker).code === 'string' && typeof (item as Blocker).message === 'string')
  } catch { return [] }
}

const BLOCKER_LABEL: Record<string, string> = { ROBOT: 'Robot', TOUR: 'Tour' }

function Refusal({ error }: { error: unknown }) {
  const blockers = refusalBlockers(error)
  if (!blockers.length) return null
  return (
    <ul aria-label="Lý do chưa thực hiện được" className="list-inside list-disc rounded-lg border border-[#f5c8c2] bg-[#fff6f4] p-3 text-sm text-[#7a2a20]">
      {blockers.map(blocker => <li key={`${blocker.code}-${blocker.message}`}>{BLOCKER_LABEL[blocker.code] ? `${BLOCKER_LABEL[blocker.code]} ${blocker.message}` : blocker.message}</li>)}
    </ul>
  )
}

export type AreaAssignedRobot = { robotId: string; robotCode: string; displayName?: string | null }

/**
 * "Ngừng sử dụng khu vực" (ADR-0097): one confirmation, then every version still in use stops. When a robot holds a
 * version or a Tour runs on one, the server refuses with AREA_IN_USE and the dialog shows who.
 */
export function RetireMapAreaDialog({ area, title, assignedRobots = [], onClose }: {
  area: MapAreaOption
  title: string
  assignedRobots?: AreaAssignedRobot[]
  onClose: () => void
}) {
  const retire = useRetireMapArea()
  const blockedByRobot = assignedRobots.length > 0
  const close = () => { retire.reset(); onClose() }
  return (
    <ConfirmationDialog open tone="danger" withReason={false} title={`Ngừng sử dụng khu vực ${title}?`} confirmLabel="Ngừng sử dụng khu vực"
      busy={retire.isPending} confirmDisabled={blockedByRobot} error={retire.error ? errorText(retire.error) : null}
      description="Mọi phiên bản đang dùng của khu vực sẽ ngừng sử dụng và khu vực rời tab Đang dùng. POI, tuyến, kết quả kiểm tra và Tour cũ vẫn giữ nguyên; khôi phục được ở tab Ngừng sử dụng."
      onConfirm={() => retire.mutate(area, { onSuccess: onClose })} onCancel={close}>
      {blockedByRobot && (
        <section role="alert" aria-label="Chưa ngừng được" className="rounded-lg border border-[#f5c8c2] bg-[#fff6f4] p-3 text-sm text-[#7a2a20]">
          <p className="font-semibold">Chưa ngừng được vì:</p>
          <p className="mt-1">Hiện có robot đang gán phiên bản của khu vực này, nên không thể ngừng sử dụng hoặc xóa khu vực. Bỏ gán hoặc đổi bản đồ cho robot trước:</p>
          <ul className="mt-1 list-inside list-disc">
            {assignedRobots.map(robot => (
              <li key={robot.robotId}>
                <Link className="font-semibold text-[#1d4ed8] underline" to={`/technical/robots?robot=${robot.robotId}`}>
                  {robot.displayName ? `${robot.displayName} (${robot.robotCode})` : robot.robotCode}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {retire.error ? <Refusal error={retire.error} /> : null}
    </ConfirmationDialog>
  )
}

/**
 * "Xóa khu vực" (ADR-0097): only offered when the server says nothing refers to the area (`canDelete`). The delete is
 * confirmed by typing the area key exactly; the server counts the references again and may still refuse (AREA_HAS_DATA).
 */
export function DeleteMapAreaDialog({ area, title, onClose }: { area: MapAreaOption; title: string; onClose: () => void }) {
  const remove = useDeleteMapArea()
  const [typed, setTyped] = useState('')
  const inputId = useId()
  const matches = typed.trim() === area.areaKey
  const close = () => { remove.reset(); onClose() }
  return (
    <ConfirmationDialog open tone="danger" withReason={false} title={`Xóa khu vực ${title}?`} confirmLabel="Xóa khu vực"
      busy={remove.isPending} confirmDisabled={!matches} error={remove.error ? errorText(remove.error) : null}
      description="Khu vực, mọi phiên bản cùng tệp bản đồ và các phiên quét đã kết thúc của nó sẽ bị xóa hẳn, không khôi phục được."
      onConfirm={() => { if (matches) remove.mutate(area, { onSuccess: onClose }) }} onCancel={close}>
      <label htmlFor={inputId} className="block text-[13px] font-medium text-[#334155]">
        Gõ mã khu vực <span className="font-mono font-semibold text-[#0f172a]">{area.areaKey}</span> để xác nhận
      </label>
      <input id={inputId} value={typed} onChange={event => setTyped(event.target.value)} autoComplete="off" spellCheck={false}
        aria-invalid={typed.length > 0 && !matches} className={`${inputClass} mt-2 font-mono`} />
      {typed.length > 0 && !matches && <p className="mt-1 text-xs text-[#b23e31]">Mã chưa khớp.</p>}
      {remove.error ? <div className="mt-3"><Refusal error={remove.error} /></div> : null}
    </ConfirmationDialog>
  )
}
