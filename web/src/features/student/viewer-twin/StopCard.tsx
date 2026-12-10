import { useEffect, useId, useRef } from 'react'
import { MessageCircleQuestion, Vote, X } from 'lucide-react'
import { STOP_STATE_LOOK } from '../../digital-twin/stop-markers'
import { VOTE_PAUSED_TEXT, voteRefusal, votesText, type BallotPhase, type StopTwinView } from '../../tour-vote/vote'
import type { PoiDetail } from '../student-types'

/**
 * ADR-0091: one route stop opened from the Viewer Twin or the 2D map. It shows what the server says about the stop
 * and lets the viewer vote for it while the ballot takes votes; it moves nothing and asks the robot nothing.
 * Not modal: the video keeps playing beside it. It takes focus when it opens and gives it back when it closes (Esc).
 */
export function StopCard({ poi, view, phase, mine, pending, error, onVote, shared, onAskAi, onClose, preview = false }: {
  poi: PoiDetail
  view: StopTwinView
  phase: BallotPhase
  /** This stop holds the row's vote (or the vote on its way). */
  mine: boolean
  pending: boolean
  /** The last refused vote, shown in the viewer's words. */
  error: unknown
  onVote: () => void
  /** A projector room's row: one vote speaks for the whole room. */
  shared: boolean
  /** Individual invitations only: opens the AI tab with a question about this stop. */
  onAskAi?: () => void
  onClose: () => void
  /** Before the Tour (the waiting room): the stop's description only, no vote. */
  preview?: boolean
}) {
  const titleId = useId()
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    card.current?.focus()
    return () => { if (opener?.isConnected) opener.focus() }
  }, [])
  const note = view.state === 'REMAINING' ? 'Chưa tham quan' : STOP_STATE_LOOK[view.state].note
  const votable = !preview && view.state === 'VOTABLE'
  const canVote = votable && phase === 'OPEN'
  return <div ref={card} role="dialog" aria-labelledby={titleId} tabIndex={-1} className="st-vt-card"
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}>
    <div className="st-vt-card__head">
      <div>
        <h3 id={titleId}>{poi.title}</h3>
        {!preview && <p className="st-vt-card__state" data-state={view.state}>{note}</p>}
      </div>
      <button type="button" className="st-icon-btn" aria-label="Đóng thông tin điểm" onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </div>
    {poi.description && <p className="st-vt-card__desc">{poi.description}</p>}
    {!preview && view.lockReason && <p className="st-vt-card__lock">Tạm khóa: {view.lockReason}</p>}
    {votable && <p className="st-vt-card__votes">
      {view.votes !== null && votesText(view.votes)}
      {mine && <span>{shared ? ' · Phòng đã bầu điểm này' : ' · Bạn đã bầu điểm này'}</span>}
    </p>}
    {votable && phase === 'PAUSED' && <p className="st-vt-card__note" role="status">{VOTE_PAUSED_TEXT}</p>}
    {canVote && <>
      <button type="button" className="st-btn st-btn--block" disabled={pending || mine} onClick={onVote}>
        <Vote size={16} aria-hidden="true" />{mine ? 'Đã bầu điểm này' : pending ? 'Đang gửi phiếu…' : 'Bầu điểm này'}
      </button>
      {shared && <p className="st-vt-card__note">Một phiếu cho cả phòng</p>}
    </>}
    {!preview && error != null && <p className="st-session-error" role="alert">{voteRefusal(error)}</p>}
    {onAskAi && <button type="button" className="st-chip-btn" onClick={onAskAi}><MessageCircleQuestion size={16} aria-hidden="true" />Hỏi AI về điểm này</button>}
  </div>
}
