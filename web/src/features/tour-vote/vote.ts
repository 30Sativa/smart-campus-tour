/**
 * ADR-0065 (Workflow C): the Viewers' vote for the next POI, as the Student view and the Staff Tour detail return it.
 * One wire shape for both screens, read tolerantly: the backend is new and an older one omits every field, which
 * leaves a Tour looking exactly as before.
 */
import { ApiError } from '../../api/client'

/** Where a route POI stands in a voting Tour; never inferred from `StopOrder` (ADR-0065 Runtime). */
export type StopProgress = 'VISITED' | 'SKIPPED' | 'CURRENT' | 'NEXT' | 'REMAINING'
export type VoteDecisionReason = 'VOTE' | 'TIE_DEFAULT' | 'NO_VOTES' | 'LOCKED_FALLBACK' | 'SINGLE_CANDIDATE'

export type BallotCandidate = { stopId: string; poiId: string; name: string; votes: number }
export type BallotLockedStop = { stopId: string; name: string; reason: string }
export type BallotDecision = { stopId: string; name: string; reason: string; votes: number }
export type TourBallot = {
  stopVisitId: string
  open: boolean
  /** The dwell deadline; votes are accepted until then by server time. */
  closesAt: string | null
  candidates: BallotCandidate[]
  /** The stop this roster row voted for, kept across reloads (the vote belongs to the row, not the browser). */
  myVote: string | null
  locked: BallotLockedStop[]
  decision: BallotDecision | null
  /**
   * Student view only (ADR-0075 update 2026-12-02): the ballot is open, but Viewers may not vote while the Tour plays the
   * fallback video. Votes cast before still count.
   */
  paused: boolean
}
/** What the Operator's Next leads to: a POI, or the end. */
export type NextTarget = { kind: 'POI' | 'END'; stopId: string | null; name: string }

const PROGRESS = new Set<string>(['VISITED', 'SKIPPED', 'CURRENT', 'NEXT', 'REMAINING'])
const text = (value: unknown) => typeof value === 'string' ? value : ''
const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
const record = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' ? value as Record<string, unknown> : null

export function readProgress(value: unknown): StopProgress | null {
  return typeof value === 'string' && PROGRESS.has(value) ? value as StopProgress : null
}

/** The ballot as the screens use it, or null for none (a route that does not vote, or no current POI). */
export function readBallot(raw: unknown): TourBallot | null {
  const value = record(raw)
  if (!value || !text(value.stopVisitId)) return null
  const list = (items: unknown) => Array.isArray(items) ? items.map(record).filter((item): item is Record<string, unknown> => item !== null) : []
  // `myVote` is the stop id; an object `{ stopId }` is read the same way.
  const mine = typeof value.myVote === 'string' ? value.myVote : text(record(value.myVote)?.stopId)
  const decision = record(value.decision)
  return {
    stopVisitId: text(value.stopVisitId),
    open: value.open === true,
    closesAt: text(value.closesAt) || null,
    candidates: list(value.candidates).filter(item => text(item.stopId))
      .map(item => ({ stopId: text(item.stopId), poiId: text(item.poiId), name: text(item.name) || 'POI', votes: count(item.votes) })),
    myVote: mine || null,
    locked: list(value.locked).filter(item => text(item.stopId))
      .map(item => ({ stopId: text(item.stopId), name: text(item.name) || 'POI', reason: text(item.reason) })),
    decision: decision && text(decision.stopId)
      ? { stopId: text(decision.stopId), name: text(decision.name) || 'POI', reason: text(decision.reason), votes: count(decision.votes) }
      : null,
    paused: value.paused === true,
  }
}

export function readNextTarget(raw: unknown): NextTarget | null {
  const value = record(raw)
  if (!value || (value.kind !== 'POI' && value.kind !== 'END')) return null
  return { kind: value.kind, stopId: text(value.stopId) || null, name: text(value.name) }
}

export const votesText = (votes: number) => `${votes} phiếu`

/**
 * The server's decision in plain words: the next POI, then why when the vote did not decide it.
 * "Điểm tiếp theo: C (2 phiếu)", "Hòa phiếu, đi theo thứ tự đã đặt", "Không ai bầu, đi theo thứ tự đã đặt".
 */
export function decisionText(decision: BallotDecision): { title: string; note: string | null } {
  switch (decision.reason) {
    case 'TIE_DEFAULT': return { title: `Điểm tiếp theo: ${decision.name}`, note: 'Hòa phiếu, đi theo thứ tự đã đặt' }
    case 'NO_VOTES': return { title: `Điểm tiếp theo: ${decision.name}`, note: 'Không ai bầu, đi theo thứ tự đã đặt' }
    case 'LOCKED_FALLBACK': return { title: `Điểm tiếp theo: ${decision.name}`, note: 'Điểm được bầu vừa tạm khóa, chọn lại theo số phiếu' }
    case 'SINGLE_CANDIDATE': return { title: `Điểm tiếp theo: ${decision.name}`, note: 'Chỉ còn một điểm chưa tham quan' }
    default: return { title: `Điểm tiếp theo: ${decision.name} (${votesText(decision.votes)})`, note: null }
  }
}

/** Whole seconds left until `closesAt` by this browser's clock; 0 once it passed, null without a deadline. */
export function secondsLeft(closesAt: string | null | undefined, now: number): number | null {
  if (!closesAt) return null
  const at = Date.parse(closesAt)
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - now) / 1000)) : null
}

/** "1:05". */
export const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** The candidate with the most votes, by the server's tie rule only when the server sent its own leader. */
export function leadingCandidate(ballot: TourBallot, leadingStopId?: string | null): BallotCandidate | null {
  return ballot.candidates.find(candidate => candidate.stopId === leadingStopId) ?? null
}

/**
 * One line about a candidate: the first sentence of its stop's description, so two choices can be told apart at a
 * glance (ADR-0091 update 2026-12-10). The stop is matched by revision stop id, else by POI id; '' when none says more.
 */
export function candidateSummary(candidate: BallotCandidate, stops: { id: string; stopId?: string | null; description: string }[]): string {
  const stop = stops.find(item => (item.stopId && item.stopId === candidate.stopId) || item.id === candidate.poiId)
  const text = stop?.description.trim() ?? ''
  return text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text
}

/** Why a Viewer cannot vote while the fallback video plays (ADR-0075). */
export const VOTE_PAUSED_TEXT = 'Đang phát bản ghi hành trình nên tạm dừng bầu chọn. Bạn bầu lại được khi hình trực tiếp trở lại.'

/** A refused vote in the Viewer's words (409 VOTE_CLOSED / VOTE_PAUSED / VOTE_CANDIDATE_INVALID). */
export function voteRefusal(error: unknown): string {
  if (error instanceof ApiError) {
    let code: unknown
    try { code = (JSON.parse(error.body) as { errors?: { code?: unknown } }).errors?.code } catch { code = undefined }
    if (code === 'VOTE_CLOSED') return 'Đã hết giờ bầu chọn ở điểm này, phiếu vừa gửi không được tính.'
    if (code === 'VOTE_PAUSED') return VOTE_PAUSED_TEXT
    if (code === 'VOTE_CANDIDATE_INVALID') return 'Điểm này không còn trong danh sách bầu, có thể vừa tạm khóa. Hãy chọn điểm khác.'
    if (error.status === 401) return 'Phiên xem đã kết thúc nên chưa bầu được.'
  }
  return 'Chưa gửi được phiếu. Kiểm tra kết nối rồi thử lại.'
}

/**
 * ADR-0091: how one route stop looks in the Viewer Twin and its stop card, by priority
 * CURRENT > LOCKED > VOTABLE > NEXT > VISITED > SKIPPED > REMAINING. Taken from the server's progress, lock list and
 * ballot only, never from `StopOrder`. A stop no ballot can reach (ADR-0065 covers every leg) is simply REMAINING.
 */
export type StopTwinState = 'CURRENT' | 'LOCKED' | 'VOTABLE' | 'NEXT' | 'VISITED' | 'SKIPPED' | 'REMAINING'
export type StopTwinView = { state: StopTwinState; votes: number | null; mine: boolean; lockReason: string | null }
/** The stop as the snapshot carries it (`PoiDetail` fits): `id` is the POI, `stopId` the revision stop on voting Tours. */
export type TwinStopInput = { id: string; stopId?: string | null; progress?: StopProgress | null; lockReason?: string | null }

export function stopTwinState(stop: TwinStopInput, ballot: TourBallot | null, locked: BallotLockedStop[]): StopTwinView {
  const key = stop.stopId || stop.id
  const done = stop.progress === 'VISITED' || stop.progress === 'SKIPPED'
  const lock = locked.find(item => item.stopId === key)
  const lockReason = lock ? lock.reason || null : !done && stop.lockReason ? stop.lockReason : null
  const candidate = ballot?.candidates.find(item => item.stopId === key || (!stop.stopId && item.poiId === stop.id)) ?? null
  const mine = Boolean(candidate && ballot?.myVote === candidate.stopId)
  const view = (state: StopTwinState): StopTwinView => ({ state, votes: candidate ? candidate.votes : null, mine, lockReason })
  if (stop.progress === 'CURRENT') return view('CURRENT')
  if (lock || lockReason) return view('LOCKED')
  if (candidate && !ballot?.decision) return view('VOTABLE')
  if (stop.progress === 'NEXT' || (ballot?.decision && ballot.decision.stopId === key)) return view('NEXT')
  if (stop.progress === 'VISITED') return view('VISITED')
  if (stop.progress === 'SKIPPED') return view('SKIPPED')
  return view('REMAINING')
}

/** Where the ballot stands at `now`: none, taking votes, paused by the fallback video, past its deadline, or decided. */
export type BallotPhase = 'NONE' | 'OPEN' | 'PAUSED' | 'CLOSING' | 'DECIDED'

export function ballotPhase(ballot: TourBallot | null, now: number): BallotPhase {
  if (!ballot) return 'NONE'
  if (ballot.decision) return 'DECIDED'
  if (ballot.paused) return 'PAUSED'
  const left = secondsLeft(ballot.closesAt, now)
  return ballot.open && (left === null || left > 0) ? 'OPEN' : 'CLOSING'
}
