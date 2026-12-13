import { Box, Video } from 'lucide-react'
import type { BallotLockedStop, TourBallot } from '../../tour-vote/vote'
import type { PoiDetail, StudentTourSnapshot } from '../student-types'
import type { ViewerRobotPositionState } from './use-viewer-robot-position'
import { ViewerMap } from './ViewerMap'
import { robotOnRouteMap } from './scan-map'
import type { TwinViewInset } from '../../digital-twin/view-inset'
import { ViewerTwin, type RobotScreenPoint } from './ViewerTwin'
import { TWIN_TOO_SLOW_TEXT, type ViewerTwinMode } from './viewer-twin-mode'

type Props = {
  /**
   * `stage`: the Twin as the page's main view. `map`: the 2D map tab. `notice`: under the video, why 3D went away, with
   * "Thử lại 3D". `switch`: "Xem 3D" / "Xem nhẹ", where the device and the map allow the Twin.
   */
  slot: 'stage' | 'map' | 'notice' | 'switch'
  mode: ViewerTwinMode
  tourId: string
  snapshot: StudentTourSnapshot
  robot: ViewerRobotPositionState
  ballot: TourBallot | null
  locked: BallotLockedStop[]
  shared: boolean
  onAskAi?: (poi: PoiDetail) => void
  /** Stage only: where the robot is drawn on screen, for the line from the camera view to it. */
  onRobotScreen?: (point: RobotScreenPoint | null) => void
  /** Stage only: how far the page's floating parts cover the Twin. */
  viewInset?: TwinViewInset | null
}

/**
 * ADR-0091: the places the running Tour's map can be. With the Twin open it is the page's stage; otherwise the 2D map
 * sits in its tab, with "Xem 3D" where the device and the map allow the Twin. Once the slow-device guard took the Twin
 * away, the map and the slot under the video say so, and the viewer may try 3D again. The page never changes mode by
 * itself for a ballot: the viewer votes in the mode they are in.
 */
export function ViewerTwinPanel({ slot, mode, tourId, snapshot, robot, ballot, locked, shared, onAskAi, onRobotScreen, viewInset }: Props) {
  if (slot === 'stage') {
    return <ViewerTwin variant="stage" tourId={tourId} pois={snapshot.pois} mapKey={snapshot.mapKey} model={snapshot.model} ballot={ballot} locked={locked}
      shared={shared} onAskAi={onAskAi} robot={robot} currentPoiId={snapshot.currentPoi?.id} nextPoiId={snapshot.nextPoi?.id}
      leadPoiId={snapshot.step === 'navigating' ? snapshot.nextPoi?.id : null}
      onFrameDelta={mode.onFrameDelta} onRobotScreen={onRobotScreen} viewInset={viewInset} collapsed={false} onToggle={() => mode.setOpen(false)} closeLabel="Tắt bản đồ 3D" />
  }
  if (slot === 'notice') {
    return mode.tooSlow && mode.capability !== 'none' ? <div className="st-vt st-vt__notice" role="status">
      <span>{TWIN_TOO_SLOW_TEXT}</span>
      <button type="button" className="st-vt__retry" onClick={mode.retry}><Box size={16} aria-hidden="true" />Thử lại 3D</button>
    </div> : null
  }
  if (slot === 'switch') {
    if (mode.placement !== 'stage') return null
    return <div className="st-mode" role="group" aria-label="Chế độ xem">
      <button type="button" aria-pressed={mode.open} onClick={() => mode.setOpen(true)}><Box size={16} aria-hidden="true" /><span>Xem 3D</span></button>
      <button type="button" aria-pressed={!mode.open} onClick={() => mode.setOpen(false)}><Video size={16} aria-hidden="true" /><span>Xem nhẹ</span></button>
    </div>
  }
  return <ViewerMap tourId={tourId} pois={snapshot.pois} currentPoi={snapshot.currentPoi} nextPoi={snapshot.nextPoi}
    scanMap={snapshot.scanMap ?? null} robot={robotOnRouteMap(robot.position, snapshot.mapKey)} ballot={ballot} locked={locked} shared={shared} onAskAi={onAskAi}
    onOpen3d={mode.placement === 'stage' && !mode.open ? () => mode.setOpen(true) : undefined}
    notice={mode.tooSlow && mode.capability !== 'none' ? TWIN_TOO_SLOW_TEXT : undefined} />
}
