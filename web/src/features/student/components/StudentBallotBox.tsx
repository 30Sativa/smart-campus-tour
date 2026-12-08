import { Check, Lock, Timer, Vote } from 'lucide-react'
import { clockText, decisionText, voteRefusal, votesText, VOTE_PAUSED_TEXT, type BallotLockedStop, type TourBallot } from '../../tour-vote/vote'
import { useBallot } from '../../tour-vote/use-ballot'

/**
 * ADR-0065: the ballot at the current POI. Each invitation row has one vote and may change it until the ballot closes;
 * the server decides and counts, this only shows its answer. Locked POIs are listed with the Operator's reason. While the
 * Tour plays the fallback video the server marks the ballot paused (ADR-0075): the options stay visible but take no vote.
 */
export function StudentBallotBox({ tourId, ballot, locked, shared, onMap = false }: {
  tourId: string
  ballot: TourBallot | null
  /** Locked POIs not yet visited; the ballot's own list while one is open, else the route's stops. */
  locked: BallotLockedStop[]
  shared: boolean
  /** ADR-0088 Twin-first: the candidates also carry a "Bầu" button on the 3D map beside this box. */
  onMap?: boolean
}) {
  const { phase, left, open, mine, pending, error, cast } = useBallot(tourId, ballot)
  if (!ballot && !locked.length) return null

  const paused = phase === 'PAUSED'
  const mineName = ballot?.candidates.find(candidate => candidate.stopId === mine)?.name
  const decision = ballot?.decision ? decisionText(ballot.decision) : null

  // Pinned above the guide chat; counts move every few seconds, so only its status lines speak.
  return <section className="st-vote" aria-label="Bầu chọn điểm tiếp theo" aria-live="off">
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
            return <li key={candidate.stopId}>
              <button type="button" className={`st-vote__option${chosen ? ' is-mine' : ''}`} aria-pressed={chosen} disabled={!open || pending}
                onClick={() => cast(candidate.stopId)}>
                <span className="st-vote__name">{chosen && <Check size={15} aria-hidden="true" />}{candidate.name}</span>
                <span className="st-vote__count">{votesText(candidate.votes)}</span>
                {chosen && <small>Phiếu của bạn</small>}
              </button>
            </li>
          })}
        </ul>
        {mineName && !error && <p className="st-vote__mine" role="status">{pending ? `Đang gửi phiếu cho ${mineName}…` : `Bạn đã bầu ${mineName}.`}</p>}
        {error != null && <p className="st-session-error" role="alert">{voteRefusal(error)}</p>}
      </>)}
    {locked.length > 0 && <ul className="st-vote__locked" aria-label="Điểm tạm khóa">
      {locked.map(stop => <li key={stop.stopId}><Lock size={14} aria-hidden="true" /><span>Tạm khóa {stop.name}{stop.reason ? `. Lý do: ${stop.reason}` : ''}</span></li>)}
    </ul>}
  </section>
}
