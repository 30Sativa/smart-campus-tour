import { Crosshair, History } from 'lucide-react'
import { buttonClass } from '../../components/ui/ui-classes'
import { RobotPoseMiniMap } from './RobotPoseMiniMap'
import { hasPoseSinceNavOn, savedPoseText } from './robot-pose-status'
import type { useInitialPosePlacement } from './use-initial-pose-placement'
import { errorText } from '../../api/error-text'
import type { PhysicalRobotOption } from '../robots/api/robots'
import type { MapVersion } from '../maps/api/maps'

type Placement = ReturnType<typeof useInitialPosePlacement>

/** A1: the same placement as the deployment check, beside "Bật dẫn đường". Bright only while navigation runs. */
export function InitialPoseButton({ robot, placement }: { robot: PhysicalRobotOption; placement: Placement }) {
  const disabled = !robot.navActive || placement.mutation.isPending
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className={buttonClass(placement.picking ? 'primary' : 'secondary', 'sm')} disabled={disabled} onClick={placement.togglePicking}>
        <Crosshair size={13} aria-hidden="true" />
        {placement.mutation.isPending ? 'Đang gửi…' : placement.picking ? 'Thôi đặt vị trí' : 'Đặt vị trí ban đầu'}
      </button>
      {!robot.navActive && <span className="text-xs text-[#64748b]">Bật dẫn đường trước</span>}
    </span>
  )
}

/**
 * B3 and the map of the Map section: after navigation comes on and before the robot has a pose again, offer the pose it
 * saved last time ("Dùng lại") or a new placement ("Đặt lại"). Nothing is sent until someone presses one of them.
 */
export function RobotMapPose({ robot, map, placement }: { robot: PhysicalRobotOption; map: MapVersion; placement: Placement }) {
  const detail = placement.diagnostics.data
  const sameMap = !detail?.assignedMapKey || detail.assignedMapKey === map.mapKey
  const pose = sameMap ? detail?.pose : null
  const posed = hasPoseSinceNavOn(robot, pose, Boolean(detail?.telemetryFresh))
  const saved = robot.lastSavedPose && robot.lastSavedPose.mapVersionId === map.id ? robot.lastSavedPose : null
  const offer = Boolean(robot.navActive) && !posed && !placement.picking && !placement.waiting && Boolean(detail)

  return (
    <div className="space-y-2">
      {offer && (
        <div role="group" aria-label="Vị trí ban đầu sau khi bật dẫn đường" className="space-y-2 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] px-3 py-2 text-[13px]">
          {saved
            ? <p className="flex items-center gap-1.5 font-medium text-[#173b59]"><History size={14} aria-hidden="true" />{savedPoseText(saved.savedAt)}</p>
            : <p className="text-[#334155]">Robot chưa có vị trí đã lưu trên bản đồ này. Đặt vị trí trên bản đồ.</p>}
          <div className="flex flex-wrap gap-2">
            {saved && (
              <button type="button" className={buttonClass('primary', 'sm')} disabled={placement.mutation.isPending}
                onClick={() => placement.send({ x: saved.x, y: saved.y, yawDeg: saved.yawDeg }, 'lastSaved')}>
                {placement.mutation.isPending ? 'Đang gửi…' : 'Dùng lại'}
              </button>
            )}
            <button type="button" className={buttonClass(saved ? 'secondary' : 'primary', 'sm')} disabled={placement.mutation.isPending} onClick={placement.startPicking}>
              Đặt lại
            </button>
          </div>
          {placement.mutation.isError && <p role="alert" className="text-xs text-[#b23e31]">{errorText(placement.mutation.error)}</p>}
        </div>
      )}
      <RobotPoseMiniMap
        robot={robot}
        map={map}
        pickingPose={placement.picking}
        sendingPose={placement.mutation.isPending}
        waitingForPose={placement.waiting}
        draft={placement.picking || placement.waiting ? placement.draft : null}
        onDraft={placement.setDraft}
        onPoseChosen={pose => placement.send(pose)}
        poseError={placement.mutation.isError && !offer ? errorText(placement.mutation.error) : null}
        dotTestId="robot-map-dot"
      />
    </div>
  )
}
