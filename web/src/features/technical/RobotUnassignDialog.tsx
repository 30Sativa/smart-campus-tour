import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { AffectedTours } from './RobotMapAssignmentModal'
import { useClearRobotMap, useRobotAffectedTours } from './technical-hooks'
import { errorText } from '../../api/error-text'
import type { PhysicalRobotOption } from '../robots/api/robots'

/**
 * Shared confirmation dialog for unassigning a robot's map, reused by RobotSetupModal and MapVersionTable
 * so both screens execute the exact same flow without duplicating component logic.
 */
export function RobotUnassignDialog({
  robot,
  onDone,
  onCancel,
}: {
  robot: Pick<PhysicalRobotOption, 'id' | 'robotCode' | 'configVersion' | 'isDispatchEnabled'>
  onDone: () => void
  onCancel: () => void
}) {
  const clearMap = useClearRobotMap()
  const unassignTours = useRobotAffectedTours(robot.id, undefined, true)
  return (
    <ConfirmationDialog
      open
      tone="danger"
      withReason={false}
      title={`Gỡ bản đồ khỏi ${robot.robotCode}?`}
      description={`Robot sẽ dừng điều hướng bản đồ hiện tại và Fleet Sync sẽ từ chối báo cáo cho đến khi được gán lại bản đồ.${robot.isDispatchEnabled ? ' Điều phối Tour của robot sẽ tự tắt.' : ''}`}
      confirmLabel="Gỡ gán"
      busy={clearMap.isPending}
      busyLabel="Đang gỡ…"
      error={clearMap.isError ? errorText(clearMap.error) : undefined}
      onConfirm={() =>
        clearMap.mutate(
          { id: robot.id, requestId: crypto.randomUUID(), expectedConfigVersion: robot.configVersion },
          { onSuccess: onDone },
        )
      }
      onCancel={() => {
        clearMap.reset()
        onCancel()
      }}
    >
      <AffectedTours title="Các Tour sau sẽ không chạy được khi robot không có bản đồ:" tours={unassignTours} />
    </ConfirmationDialog>
  )
}
