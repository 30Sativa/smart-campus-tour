import { useState } from 'react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Notice } from '../../components/ui/Notice'
import { AffectedTours } from './RobotMapAssignmentModal'
import { mapBlockedLine } from './robot-readiness'
import { errorText, isStaleRobotMapAssignment, robotMapReloadedText } from './technical-format'
import { useClearRobotMap, usePhysicalRobots, useRefetchRobotMapData, useRobotAffectedTours } from './technical-hooks'

export type UnassignRobotMapDialogProps = {
  robotId: string
  fallbackRobotCode: string
  onClose: () => void
  onUnassigned?: () => void
}

/**
 * In-place confirmation dialog to unassign a robot's current map directly from `/technical/maps`
 * (row menu, map detail modal, or retirement blocker list) without navigating away to `/technical/robots`.
 */
export function UnassignRobotMapDialog({ robotId, fallbackRobotCode, onClose, onUnassigned }: UnassignRobotMapDialogProps) {
  const robots = usePhysicalRobots(true)
  const activeRobot = robots.data?.find(robot => robot.id === robotId && !robot.deactivatedAt)
  const tours = useRobotAffectedTours(robotId, undefined, Boolean(activeRobot))
  const clear = useClearRobotMap()
  const refetchRobotMapData = useRefetchRobotMapData()

  const [reloaded, setReloaded] = useState(false)
  const [reloading, setReloading] = useState(false)

  const runningLine = activeRobot ? mapBlockedLine(activeRobot) : null
  const dispatchLine = activeRobot?.isDispatchEnabled ? ' Điều phối Tour của robot sẽ tự tắt.' : ''
  const code = activeRobot?.robotCode ?? fallbackRobotCode

  const reloadedLine = !reloaded ? null
    : !activeRobot ? robotMapReloadedText.deactivated
    : robotMapReloadedText.reloaded

  const close = () => {
    if (clear.isPending || reloading) return
    clear.reset()
    onClose()
  }

  const confirm = () => {
    if (!activeRobot || runningLine || reloading) return
    setReloaded(false)
    clear.mutate(
      { id: activeRobot.id, requestId: crypto.randomUUID(), expectedRowVersion: activeRobot.rowVersion },
      {
        onSuccess: () => {
          onUnassigned?.()
          onClose()
        },
        onError: error => {
          if (!isStaleRobotMapAssignment(error)) return
          clear.reset()
          setReloading(true)
          void refetchRobotMapData().finally(() => {
            setReloading(false)
            setReloaded(true)
          })
        },
      },
    )
  }

  const errorMessage = clear.isError ? errorText(clear.error)
    : robots.isError ? errorText(robots.error)
    : null

  return (
    <ConfirmationDialog
      open
      tone="danger"
      withReason={false}
      title={`Gỡ bản đồ khỏi ${code}?`}
      description={`Robot sẽ dừng điều hướng bản đồ hiện tại và Fleet Sync sẽ từ chối báo cáo cho đến khi được gán lại bản đồ.${dispatchLine}`}
      confirmLabel="Gỡ gán"
      busy={clear.isPending}
      busyLabel="Đang gỡ…"
      confirmDisabled={robots.isPending || !activeRobot || Boolean(runningLine) || reloading}
      error={errorMessage}
      onConfirm={confirm}
      onCancel={close}
    >
      <div className="space-y-3">
        {robots.isPending && <p role="status" className="text-[13px] text-[#64748b]">Đang tải thông tin robot…</p>}
        {!robots.isPending && !robots.isError && !activeRobot && (
          <p role="alert" className="text-sm text-[#b23e31]">Không tìm thấy robot trong danh sách đang sử dụng.</p>
        )}
        {runningLine && <p role="alert" className="text-[13px] text-amber-800">{runningLine}</p>}
        {reloadedLine && <Notice tone={reloadedLine === robotMapReloadedText.reloaded ? 'info' : 'warn'}>{reloadedLine}</Notice>}
        {activeRobot && <AffectedTours title="Các Tour sau sẽ không chạy được với bản đồ mới:" tours={tours} />}
      </div>
    </ConfirmationDialog>
  )
}
