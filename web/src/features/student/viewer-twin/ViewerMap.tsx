import { useState } from 'react'
import { Box, RotateCw } from 'lucide-react'
import { useBallot } from '../../tour-vote/use-ballot'
import type { BallotLockedStop, TourBallot } from '../../tour-vote/vote'
import type { ViewerRobotPosition } from '../invitation/student-tour-view'
import type { PoiDetail } from '../student-types'
import { ScanMap2D } from './ScanMap2D'
import { useScanMap, type ScanMapMeta } from './scan-map'
import { StopCard } from './StopCard'
import { ballotStopId, viewerStopViews } from './viewer-twin-model'

type Props = {
  tourId: string
  pois: PoiDetail[]
  currentPoi?: PoiDetail
  nextPoi?: PoiDetail
  /** ADR-0099: the route's scanned map; null for a Tour without one. */
  scanMap: ScanMapMeta | null
  /** The Tour robot, only when it is on the route's map. */
  robot: ViewerRobotPosition | null
  ballot: TourBallot | null
  locked: BallotLockedStop[]
  shared: boolean
  onAskAi?: (poi: PoiDetail) => void
  /** A capable phone on a calibrated map: switch this tab to the 3D Twin. */
  onOpen3d?: () => void
  notice?: string
}

/**
 * ADR-0091/0099: the 2D map of the running Tour, drawn on the robot's own scanned map, where a stop opens the same card
 * as in the 3D Twin, with the same vote. Nothing 3D is loaded here: "Xem 3D" only asks the page to mount the Twin.
 */
export function ViewerMap({ tourId, pois, currentPoi, nextPoi, scanMap, robot, ballot, locked, shared, onAskAi, onOpen3d, notice }: Props) {
  const vote = useBallot(tourId, ballot)
  const map = useScanMap(tourId, scanMap)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const views = viewerStopViews(pois, ballot, locked, currentPoi?.id ?? null, nextPoi?.id ?? null)
  const selected = pois.find(poi => poi.id === selectedId) ?? null
  const selectedStopId = selected ? ballotStopId(selected, ballot) : null
  return <div className="st-vm">
    {notice && <p className="st-vt__notice" role="status">{notice}</p>}
    {onOpen3d && <div className="st-vm__bar">
      <button type="button" className="st-vm__open" onClick={onOpen3d}><Box size={16} aria-hidden="true" />Xem 3D</button>
    </div>}
    {!scanMap && <p className="st-vt__caption">Tour này chưa có bản đồ robot quét nên chưa vẽ được điểm dừng và robot.</p>}
    {scanMap && map.loading && <p className="st-vt__caption" aria-busy="true">Đang tải bản đồ robot quét…</p>}
    {scanMap && map.failed && !map.raster && <p className="st-vt__notice" role="alert">
      Không tải được bản đồ robot quét.{' '}
      <button type="button" className="st-vt__retry" onClick={map.retry}><RotateCw size={14} aria-hidden="true" />Thử lại</button>
    </p>}
    {map.raster && <div className="st-vm__map">
      <ScanMap2D raster={map.raster} pois={pois} currentPoi={currentPoi} nextPoi={nextPoi} robot={robot} live
        title="Bản đồ 2D robot quét" onSelectPoi={poi => setSelectedId(poi.id)} />
      {selected && <StopCard poi={selected} view={views[selected.id]} phase={vote.phase}
        mine={Boolean(vote.mine && vote.mine === selectedStopId)} pending={vote.pending} error={vote.error} shared={shared}
        onVote={() => { if (selectedStopId) vote.cast(selectedStopId) }}
        onAskAi={onAskAi ? () => onAskAi(selected) : undefined} onClose={() => setSelectedId(null)} />}
    </div>}
  </div>
}
