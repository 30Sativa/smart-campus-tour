import { Link } from 'react-router'
import { ApiError } from '../../api/client'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { useDeleteMapArea, useRetireMapArea } from './technical-hooks'
import './technical-dialogs.css'
import { errorText } from '../../api/error-text'
import type { MapAreaOption } from '../maps/api/maps'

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
 * "Ngừng sử dụng khu vực" (ADR-0097): one confirmation with an optional reason, then every version still in use stops.
 * While a robot holds a version the dialog only names it, with a link to the Robot page where the map is unassigned;
 * a Tour running on one is refused by the server (AREA_IN_USE) and the dialog shows who.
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
    <ConfirmationDialog open tone="danger" withReason={!blockedByRobot} reasonLabel="Lý do" reasonPlaceholder="Ví dụ: Khu vực đang sửa chữa"
      title={`Ngừng sử dụng khu vực ${title}?`} confirmLabel="Ngừng sử dụng khu vực"
      busy={retire.isPending} confirmDisabled={blockedByRobot} error={retire.error ? errorText(retire.error) : null}
      description="Mọi phiên bản đang dùng của khu vực sẽ ngừng sử dụng và khu vực rời tab Đang dùng. POI, tuyến, kết quả kiểm tra và Tour cũ vẫn giữ nguyên; khôi phục được ở tab Ngừng sử dụng."
      onConfirm={reason => retire.mutate({ ...area, reason: reason || undefined }, { onSuccess: onClose })} onCancel={close}>
      {blockedByRobot && (
        <section role="alert" aria-label="Chưa ngừng được" className="rounded-lg border border-[#f5c8c2] bg-[#fff6f4] p-3 text-sm text-[#7a2a20]">
          <p className="font-semibold">Chưa ngừng được vì:</p>
          <p className="mt-1">Robot đang giữ bản đồ của khu vực này. Gỡ gán bản đồ cho robot trong trang Robot trước, rồi quay lại đây:</p>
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
 * "Xóa khu vực" (ADR-0097): only offered when the server says nothing refers to the area (`canDelete`). One
 * confirmation, as for the other risky actions; the server counts the references again and may still refuse
 * (AREA_HAS_DATA).
 */
export function DeleteMapAreaDialog({ area, title, onClose }: { area: MapAreaOption; title: string; onClose: () => void }) {
  const remove = useDeleteMapArea()
  const close = () => { remove.reset(); onClose() }
  return (
    <ConfirmationDialog open tone="danger" withReason={false} title={`Xóa khu vực ${title}?`} confirmLabel="Xóa khu vực"
      busy={remove.isPending} error={remove.error ? errorText(remove.error) : null}
      description="Bạn chắc chắn muốn xóa? Khu vực, mọi phiên bản cùng tệp bản đồ và các phiên quét đã kết thúc của nó sẽ bị xóa hẳn, không khôi phục được."
      onConfirm={() => remove.mutate(area, { onSuccess: onClose })} onCancel={close}>
      {remove.error ? <Refusal error={remove.error} /> : null}
    </ConfirmationDialog>
  )
}
