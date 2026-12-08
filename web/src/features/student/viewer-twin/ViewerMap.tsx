import { useState } from 'react'
import { Box } from 'lucide-react'
import { useBallot } from '../../tour-vote/use-ballot'
import type { BallotLockedStop, TourBallot } from '../../tour-vote/vote'
import { Student2DMap } from '../components/Student2DMap'
import type { PoiDetail, StudentRobotPose } from '../student-types'
import { StopCard } from './StopCard'
import { ballotStopId, viewerStopViews } from './viewer-twin-model'

type Props = {
  tourId: string
  pois: PoiDetail[]
  currentPoi?: PoiDetail
  nextPoi?: PoiDetail
  robotPose: StudentRobotPose | null
  ballot: TourBallot | null
  locked: BallotLockedStop[]
  shared: boolean
  onAskAi?: (poi: PoiDetail) => void
  /** A capable phone on a calibrated map: switch this tab to the 3D Twin. */
  onOpen3d?: () => void
  notice?: string
}

/**
 * ADR-0088: the 2D map of the running Tour, where a stop opens the same card as in the 3D Twin, with the same vote.
 * Nothing 3D is loaded here: "Xem 3D" only asks the page to mount the Twin.
 */
export function ViewerMap({ tourId, pois, currentPoi, nextPoi, robotPose, ballot, locked, shared, onAskAi, onOpen3d, notice }: Props) {
  const vote = useBallot(tourId, ballot)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const views = viewerStopViews(pois, ballot, locked, currentPoi?.id ?? null, nextPoi?.id ?? null)
  const selected = pois.find(poi => poi.id === selectedId) ?? null
  const selectedStopId = selected ? ballotStopId(selected, ballot) : null
  const drawable = robotPose !== null || pois.some(poi => poi.x !== undefined && poi.y !== undefined)
  return <div className="st-vm">
    {notice && <p className="st-vt__notice" role="status">{notice}</p>}
    {onOpen3d && <div className="st-vm__bar">
      <button type="button" className="st-vm__open" onClick={onOpen3d}><Box size={16} aria-hidden="true" />Xem 3D</button>
    </div>}
    {/* The campus drawing with nothing on it would read as a robot that is nowhere, so it is not shown. */}
    {!drawable && <p className="st-vt__caption">Bản đồ 2D của tuyến này chưa được đo khớp nên chưa vẽ được điểm dừng và robot.</p>}
    {drawable && <div className="st-vm__map">
      <Student2DMap pois={pois} currentPoi={currentPoi} nextPoi={nextPoi} robotPose={robotPose} onSelectPoi={poi => setSelectedId(poi.id)} />
      {selected && <StopCard poi={selected} view={views[selected.id]} phase={vote.phase}
        mine={Boolean(vote.mine && vote.mine === selectedStopId)} pending={vote.pending} error={vote.error} shared={shared}
        onVote={() => { if (selectedStopId) vote.cast(selectedStopId) }}
        onAskAi={onAskAi ? () => onAskAi(selected) : undefined} onClose={() => setSelectedId(null)} />}
    </div>}
  </div>
}
