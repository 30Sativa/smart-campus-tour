import { useState } from 'react'
import { Box, Check, ChevronDown, ChevronUp, Lock, Timer, Vote } from 'lucide-react'
import { candidateSummary, clockText, decisionText, voteRefusal, votesText, VOTE_PAUSED_TEXT, type BallotLockedStop, type TourBallot } from '../../tour-vote/vote'
import { useBallot } from '../../tour-vote/use-ballot'
import type { PoiDetail } from '../student-types'

/**
 * ADR-0065: the ballot at the current POI. Each invitation row has one vote and may change it until the ballot closes;
 * the server decides and counts, this only shows its answer. Locked POIs are listed with the Operator's reason. While the
 * Tour plays the fallback video the server marks the ballot paused (ADR-0075): the options stay visible but take no vote.
 *
 * ADR-0091 (update 2026-12-10): the viewer votes in the mode they are in. With the 3D Twin open the box sits beside the
 * map; in "Xem nhẹ" (`onVideo`) it is a small button in the video's corner that opens a short list of the choices and
 * closes again once the vote is taken, leaves the locked list and each choice's description to the guide tab and offers
 * the map only as a link. A shared room gets larger choices for a projected screen.
 */
export function StudentBallotBox({ tourId, ballot, locked, shared, onMap = false, onVideo = false, pois = [], onOpen3d }: {
  tourId: string
  ballot: TourBallot | null
  /** Locked POIs not yet visited; the ballot's own list while one is open, else the route's stops. */
  locked: BallotLockedStop[]
  shared: boolean
  /** ADR-0091 Twin-first: the candidates also carry a "Bầu" button on the 3D map beside this box. */
  onMap?: boolean
  /** "Xem nhẹ": a corner button over the video that opens the choices; nothing without a ballot. */
  onVideo?: boolean
  /** The route's stops, for a line about each candidate. */
  pois?: PoiDetail[]
  /** "Xem trên bản đồ 3D": opens the Twin; the vote already cast stays. Absent where the device or the map cannot. */
  onOpen3d?: () => void
}) {
  const { phase, left, open, mine, pending, error, cast } = useBallot(tourId, ballot)
  // The longest time left seen for this ballot stands in for its length, for the bar that runs down with the clock.
  const [span, setSpan] = useState<{ id: string; seconds: number } | null>(null)
  if (ballot && left !== null && left > 0 && (span?.id !== ballot.stopVisitId || left > span.seconds)) setSpan({ id: ballot.stopVisitId, seconds: left })
  // "Xem nhẹ": the box stays a small button over the video until opened, per ballot, so the next ballot starts closed too.
  const [expanded, setExpanded] = useState<string | null>(null)
  // The choice sent from the open box; once the server takes it the box closes again and the button names the vote.
  // `seen` marks that its request went out, so an earlier refusal still on screen is not taken for this one's answer.
  const [sent, setSent] = useState<{ stopId: string; seen: boolean } | null>(null)
  if (sent && pending && !sent.seen) setSent({ ...sent, seen: true })
  else if (sent && !pending && (sent.seen || mine === sent.stopId)) {
    setSent(null)
    if (error == null || !sent.seen) setExpanded(null)
  }
  if (onVideo ? !ballot : !ballot && !locked.length) return null

  const paused = phase === 'PAUSED'
  const mineName = ballot?.candidates.find(candidate => candidate.stopId === mine)?.name
  const decision = ballot?.decision ? decisionText(ballot.decision) : null
  const share = open && left !== null && span && span.id === ballot?.stopVisitId ? left / span.seconds : null
  const className = `st-vote${onVideo ? ' st-vote--video' : ''}${shared ? ' is-room' : ''}`
  const voter = shared ? 'Phòng' : 'Bạn'

  if (onVideo && ballot) {
    if (decision) return <section className={`${className} is-decided`} aria-label="Bầu chọn điểm tiếp theo" aria-live="off">
      <div className="st-vote__decision" role="status"><b><Vote size={15} aria-hidden="true" />{decision.title}</b>{decision.note && <span>{decision.note}</span>}</div>
    </section>
    const isOpen = expanded === ballot.stopVisitId
    const label = paused ? 'Tạm dừng bầu chọn' : mineName && !pending ? `${voter} đã bầu ${mineName}` : 'Bầu điểm tiếp theo'
    return <section className={`${className}${isOpen ? ' is-open' : ''}`} aria-label="Bầu chọn điểm tiếp theo" aria-live="off">
      <button type="button" className={`st-vote__pill${open && !mine ? ' is-calling' : ''}`} aria-expanded={isOpen} aria-controls={`st-vote-${ballot.stopVisitId}`}
        onClick={() => setExpanded(isOpen ? null : ballot.stopVisitId)}>
        <i className="st-vote__dot" aria-hidden="true" />
        <span className="st-vote__label">{label}</span>
        {open && left !== null && <span className="st-vote__left">{clockText(left)}</span>}
        {!open && !paused && <span className="st-vote__left">Đang chốt</span>}
        {isOpen ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
      </button>
      {isOpen && <div className="st-vote__pop" id={`st-vote-${ballot.stopVisitId}`}>
        <header className="st-vote__head">
          <h3>Chọn điểm tiếp theo</h3>
          <span className="st-vote__clock" role="timer" aria-live="off"><Timer size={13} aria-hidden="true" />
            {paused ? 'Tạm dừng bầu chọn' : open ? left !== null ? `Còn ${clockText(left)} để bầu` : 'Đang mở bầu chọn' : 'Đã hết giờ bầu, đang chốt kết quả'}</span>
        </header>
        {paused && <p className="st-vote__paused" role="status">{VOTE_PAUSED_TEXT}</p>}
        {shared && !paused && <p className="st-vote__hint">Màn hình xem chung có một phiếu cho cả phòng.</p>}
        <ul className="st-vote__list">
          {ballot.candidates.map(candidate => {
            const chosen = mine === candidate.stopId
            return <li key={candidate.stopId}>
              <button type="button" className={`st-vote__option${chosen ? ' is-mine' : ''}`} aria-pressed={chosen} disabled={!open || pending}
                title={candidateSummary(candidate, pois) || undefined} onClick={() => { setSent({ stopId: candidate.stopId, seen: false }); cast(candidate.stopId) }}>
                <span className="st-vote__name">{chosen && <Check size={15} aria-hidden="true" />}{candidate.name}</span>
                <span className="st-vote__count">{votesText(candidate.votes)}</span>
              </button>
            </li>
          })}
        </ul>
        {(share !== null || (onOpen3d && !paused)) && <div className="st-vote__foot">
          {share !== null && <span className="st-vote__time" aria-hidden="true"><span style={{ width: `${Math.round(share * 100)}%` }} /></span>}
          {onOpen3d && !paused && <button type="button" className="st-vote__3d" onClick={onOpen3d}><Box size={15} aria-hidden="true" />Xem trên bản đồ 3D</button>}
        </div>}
        {mineName && !error && <p className="st-vote__mine" role="status">{pending ? `Đang gửi phiếu cho ${mineName}…` : `${voter} đã bầu ${mineName}.`}</p>}
        {error != null && <p className="st-session-error" role="alert">{voteRefusal(error)}</p>}
      </div>}
    </section>
  }

  // Pinned above the guide chat or over the video; counts move every few seconds, so only its status lines speak.
  return <section className={className} aria-label="Bầu chọn điểm tiếp theo" aria-live="off">
    {ballot && (decision
      ? <div className="st-vote__decision" role="status"><b>{decision.title}</b>{decision.note && <span>{decision.note}</span>}</div>
      : <>
        <header className="st-vote__head">
          <h3><Vote size={18} aria-hidden="true" />Chọn điểm tiếp theo</h3>
          <span className="st-vote__clock" role="timer" aria-live="off"><Timer size={14} aria-hidden="true" />
            {paused ? 'Tạm dừng bầu chọn' : open ? left !== null ? `Còn ${clockText(left)} để bầu` : 'Đang mở bầu chọn' : 'Đã hết giờ bầu, đang chốt kết quả'}</span>
        </header>
        {paused
          ? <p className="st-vote__paused" role="status">{VOTE_PAUSED_TEXT}</p>
          : <p className="st-vote__hint">{shared ? 'Màn hình xem chung có một phiếu cho cả phòng.' : 'Mỗi lời mời có một phiếu.'}{onMap ? ' Bấm "Bầu" ngay trên điểm ở bản đồ 3D hoặc chọn dưới đây.' : ''} Bạn đổi được phiếu tới khi hết giờ.</p>}
        <ul className="st-vote__list">
          {ballot.candidates.map(candidate => {
            const chosen = mine === candidate.stopId
            const summary = candidateSummary(candidate, pois)
            return <li key={candidate.stopId}>
              <button type="button" className={`st-vote__option${chosen ? ' is-mine' : ''}`} aria-pressed={chosen} disabled={!open || pending}
                onClick={() => cast(candidate.stopId)}>
                <span className="st-vote__name">{chosen && <Check size={15} aria-hidden="true" />}{candidate.name}</span>
                <span className="st-vote__count">{votesText(candidate.votes)}</span>
                {summary && <span className="st-vote__desc">{summary}</span>}
                {chosen && <small>{shared ? 'Phiếu của phòng' : 'Phiếu của bạn'}</small>}
              </button>
            </li>
          })}
        </ul>
        {(share !== null || (onOpen3d && !paused)) && <div className="st-vote__foot">
          {share !== null && <span className="st-vote__time" aria-hidden="true"><span style={{ width: `${Math.round(share * 100)}%` }} /></span>}
          {onOpen3d && !paused && <button type="button" className="st-vote__3d" onClick={onOpen3d}><Box size={15} aria-hidden="true" />Xem trên bản đồ 3D</button>}
        </div>}
        {mineName && !error && <p className="st-vote__mine" role="status">{pending ? `Đang gửi phiếu cho ${mineName}…` : `${voter} đã bầu ${mineName}.`}</p>}
        {error != null && <p className="st-session-error" role="alert">{voteRefusal(error)}</p>}
      </>)}
    {locked.length > 0 && <ul className="st-vote__locked" aria-label="Điểm tạm khóa">
      {locked.map(stop => <li key={stop.stopId}><Lock size={14} aria-hidden="true" /><span>Tạm khóa {stop.name}{stop.reason ? `. Lý do: ${stop.reason}` : ''}</span></li>)}
    </ul>}
  </section>
}
