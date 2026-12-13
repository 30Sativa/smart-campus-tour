import { useEffect, useRef, useState } from 'react'
import { hashKey, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Captions, LifeBuoy, Mail, MessageSquare } from 'lucide-react'
import { apiClient, ApiError } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'
import { StudentHeader } from '../components/StudentHeader'
import { StudentWaitingRoom } from '../components/StudentWaitingRoom'
import { StudentLiveView } from '../components/StudentLiveView'
import { StudentEndScreen } from '../components/StudentEndScreen'
import { useTourRouteTwin } from '../viewer-twin/TourRouteTwin'
import { LiveStudentAiAssistant } from '../components/LiveStudentAiAssistant'
import { WaitingRoomAssistant } from '../components/WaitingRoomAssistant'
import { StudentTalkPanel } from '../components/StudentTalkPanel'
import { useStudentTalk } from '../talk/student-talk'
import { useStudentStore } from '../student-store'
import { useLiveStudentAiChat } from '../ai/use-live-student-ai-chat'
import { StudentBallotBox } from '../components/StudentBallotBox'
import { StudentGuideVoice } from '../components/StudentGuideVoice'
import { useGuideVoice } from '../../tour-talk/guide-voice'
import { readBallot } from '../../tour-vote/vote'
import { useVotingTabTitle } from '../../tour-vote/use-voting-tab-title'
import { useStudentFallbackAccess, useStudentStreamAccess } from '../../quest-stream/stream-access'
import { formatDateTime } from '../../../components/ui/date-time'
import { ConfirmationDialog } from '../../../components/ui/ConfirmationDialog'
import { ENTER_TOUR_LABEL } from './invitation-labels'
import { buildLiveSnapshot, getStudentTourView, studentTourViewKey, type StudentTourInfo } from './student-tour-view'
import { useViewerRobotPosition } from '../viewer-twin/use-viewer-robot-position'
import { useViewerTwinMode } from '../viewer-twin/viewer-twin-mode'
import { ViewerTwinPanel } from '../viewer-twin/ViewerTwinPanel'
import type { AiPrefill } from '../components/StudentAiAssistant'
import type { PoiDetail } from '../student-types'
import '../student.css'
import '../student-expedition.css'
import './invitation.css'
import { AccessCodeField } from './AccessCodeField'

const path = (id: string) => `/api/student/tours/${encodeURIComponent(id)}`
async function access(tourId: string, action: string, code?: string, signal?: AbortSignal) {
  return (await apiClient<ApiResponse<StudentTourInfo | null>>(`${path(tourId)}/${action}`, {
    method: 'POST', credentials: 'include', auth: false, signal, ...(code ? { json: { accessCode: code } } : {}),
  })).data
}
const RECONNECT_WINDOW_EXPIRED = 'RECONNECT_WINDOW_EXPIRED'
// Also said when the session simply expired (a tab asleep past its lease), so it names revocation only as a possibility.
const SESSION_ENDED = 'Bạn đã bị thoát khỏi buổi xem. Có thể mã cũ đã được thay bằng mã mới: mở email mời mới nhất rồi nhập lại mã, hoặc hỏi thầy cô phụ trách đoàn.'
const TOUR_ENDED = 'TOUR_ENDED'
const IN_USE_FALLBACK = 'Mã này đang được dùng trên một máy hoặc trình duyệt khác. Nếu đó không phải bạn, nhờ thầy cô phụ trách đoàn cấp mã mới.'
/** A 409's (or 429's) code, message and `errors.fields` (retryAfterSeconds, tourState; docs/architecture.md §3.2.3). */
function conflict(error: ApiError): { code?: string; message?: string; retryAfterSeconds?: number; tourState?: string } {
  try {
    const body = JSON.parse(error.body) as { message?: unknown; errors?: { code?: unknown; fields?: { retryAfterSeconds?: unknown; tourState?: unknown } } }
    const fields = body.errors?.fields
    const seconds = Number(Array.isArray(fields?.retryAfterSeconds) ? fields.retryAfterSeconds[0] : undefined)
    const tourState = Array.isArray(fields?.tourState) ? fields.tourState[0] : undefined
    return {
      code: typeof body.errors?.code === 'string' ? body.errors.code : undefined,
      message: typeof body.message === 'string' && body.message.trim() ? body.message : undefined,
      retryAfterSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : undefined,
      tourState: typeof tourState === 'string' ? tourState : undefined,
    }
  } catch { return {} }
}
const isReconnectWindowExpired = (error: unknown) =>
  error instanceof ApiError && error.status === 409 && conflict(error).code === RECONNECT_WINDOW_EXPIRED
/** 409 TOUR_ENDED: the invitation is still proven but its Tour is COMPLETED or was CANCELLED before it ran. */
function tourEnded(error: unknown): { tourState: 'COMPLETED' | 'CANCELLED' } | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null
  const { code, tourState } = conflict(error)
  return code === TOUR_ENDED ? { tourState: tourState === 'CANCELLED' ? 'CANCELLED' : 'COMPLETED' } : null
}
function conflictMessage(error: ApiError) {
  const { code, message, retryAfterSeconds, tourState } = conflict(error)
  if (code === TOUR_ENDED) return message ?? (tourState === 'CANCELLED' ? 'Buổi tham quan đã bị hủy.' : 'Buổi tham quan đã kết thúc.')
  if (code === RECONNECT_WINDOW_EXPIRED) {
    const text = message ?? 'Máy này mất kết nối quá lâu nên tạm chưa vào lại được. Nhờ thầy cô phụ trách đoàn cấp mã mới để vào ngay.'
    // The backend sentence may already name the wait; never say it twice.
    if (!retryAfterSeconds || /thử lại sau/i.test(text)) return text
    return `${text} Thử lại sau khoảng ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} phút.`
  }
  return code === 'INVITATION_IN_USE' && message ? message : IN_USE_FALLBACK
}
const CODE_LOCKED = 'INVITATION_CODE_LOCKED'
/**
 * Two 429s share the join endpoint: the per-IP limiter (RATE_LIMITED, one minute) and the wrong-code lock
 * (INVITATION_CODE_LOCKED, about 15 minutes, its sentence names the minutes left). Only the first is "one minute".
 */
function tooManyAttemptsMessage(error: ApiError) {
  const { code, message } = conflict(error)
  if (code === CODE_LOCKED) return message ?? 'Bạn đã nhập sai mã quá nhiều lần. Vui lòng thử lại sau khoảng 15 phút.'
  return 'Bạn đã thử quá nhiều lần. Đợi một phút rồi thử lại.'
}
function accessError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 400) return 'Mã truy cập không hợp lệ. Kiểm tra mã trong email rồi thử lại.'
    if (error.status === 401) return 'Mã đã hết hạn, đã được thay bằng mã mới, hoặc không dùng cho buổi tham quan này. Kiểm tra email mời mới nhất.'
    if (error.status === 403) return 'Nguồn truy cập không được phép. Liên hệ quản trị hệ thống để kiểm tra cấu hình truy cập.'
    if (error.status === 409) return conflictMessage(error)
    if (error.status === 429) return tooManyAttemptsMessage(error)
  }
  return 'Không kết nối được hệ thống. Vui lòng thử lại.'
}
export const SESSION_CHECK_RUNNING_MS = 5000
/** The page never waits silently longer than this for the first session check. */
export const SESSION_CHECK_WATCHDOG_MS = 8000
/** Cancelled, offline or server-side failures say nothing about the invitation itself. */
const uncheckedError = (error: unknown) => !(error instanceof ApiError) || error.status >= 500

/**
 * Invited Student page for a SQL Tour (docs/architecture.md §3.2.3, §7.1): access-code entry, then the same
 * waiting room / live / end screens as the labelled demo, filled with real data only. No student identity is shown:
 * the cookie session carries none. The 2D map is the route's scanned map (ADR-0099), hidden for a Tour without one.
 */
export function StudentInvitationPage({ tourId }: { tourId: string }) {
  const client = useQueryClient()
  const key = ['student-invitation', tourId]
  const [code, setCode] = useState('')
  const [left, setLeft] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [hadSession, setHadSession] = useState(false)
  // The last Tour this tab was admitted to; a later TOUR_ENDED reuses it for the end screen.
  const [lastInfo, setLastInfo] = useState<StudentTourInfo | null>(null)
  const join = useMutation({ mutationFn: () => access(tourId, 'join', code),
    onMutate: () => client.cancelQueries({ queryKey: key }),
    onSuccess: info => { setCode(''); setLeft(false); client.setQueryData(key, info) } })
  const exitSession = () => { setLeft(true); setHadSession(false); setLastInfo(null); client.setQueryData(key, null); join.reset() }
  const leave = useMutation({ mutationFn: () => access(tourId, 'leave'),
    onMutate: () => client.cancelQueries({ queryKey: key }),
    onSuccess: exitSession })
  const sessionEnabled = !left && !join.isPending && !leave.isPending
  // A heartbeat begun before join/leave must not overwrite the mutation's committed state.
  const session = useQuery({ queryKey: key, queryFn: ({ signal }) => access(tourId, 'session', undefined, signal),
    retry: false, enabled: sessionEnabled, refetchIntervalInBackground: true,
    // SRS v1.9: a revoked or reissued invitation must stop playback within 10 s,
    // so a running Tour re-checks the session every 5 s.
    // A held old session answers the same 409 until its lease ends: wait for the viewer, never poll it.
    // TOUR_ENDED is final: nothing to poll for either.
    refetchInterval: query => isReconnectWindowExpired(query.state.error) || tourEnded(query.state.error) ? false
      : query.state.data?.tourState === 'RUNNING' ? SESSION_CHECK_RUNNING_MS : 30000 })
  const sessionHash = hashKey(key)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const checkPending = session.isPending && !left
  // Never leave the Student on a silent loading card: after 8 s the code form is shown with a retry.
  useEffect(() => {
    if (!checkPending) return
    const timer = setTimeout(() => setSlow(true), SESSION_CHECK_WATCHDOG_MS)
    return () => clearTimeout(timer)
  }, [checkPending, attempt])
  const recheck = useRef<() => void>(() => {})
  useEffect(() => {
    const refetch = session.refetch
    recheck.current = sessionEnabled ? () => void refetch() : () => {}
    return () => { recheck.current = () => {} }
  }, [sessionEnabled, session.refetch])
  // Root cause of the stuck check: app/providers/query-provider.tsx clears the whole query cache when the account
  // session revision changes, and on a first visit AuthBootstrap's cookie refresh is refused (401 -> logout ->
  // new revision) while this check is in flight. The removed query is cancelled silently and its observer is never
  // told, so the page waited for the 30 s interval. Re-run the check on a fresh query as soon as it is removed.
  useEffect(() => client.getQueryCache().subscribe(event => {
    if (event.type === 'removed' && event.query.queryHash === sessionHash) setTimeout(() => recheck.current(), 0)
  }), [client, sessionHash])
  const retryCheck = () => {
    setSlow(false)
    setAttempt(value => value + 1)
    // A request that is still hanging is dropped first, so Thử lại always sends a new one.
    void client.cancelQueries({ queryKey: key }).then(() => recheck.current())
  }
  const accessDenied = session.isError && session.error instanceof ApiError && [401, 403, 409].includes(session.error.status)
  const sessionInfo = left || accessDenied ? null : session.data
  if (sessionInfo && sessionInfo !== lastInfo) setLastInfo(sessionInfo)
  const refused = !left && session.isError && session.error instanceof ApiError && session.error.status === 401
  // The session check goes from 200 RUNNING straight to 409 TOUR_ENDED when the Tour completes (or was cancelled
  // before it ran): show the end screen from what this tab already knew. With nothing known, the code form says why.
  const endedBy = left ? null : tourEnded(session.error)
  const finished = !!endedBy && !!lastInfo
  const info = finished ? { ...lastInfo!, tourState: endedBy!.tourState } : sessionInfo
  // A first visit has no cookie and gets a silent 401; a later 401 means the code was revoked, reissued or the session expired.
  if (sessionInfo && !hadSession) setHadSession(true)
  const ended = hadSession && refused
  // Route and progress; a failure only hides the stops, the session above stays the access authority.
  // One conversation for the page: what the group asked in the waiting room stays when the Tour starts.
  const aiChat = useLiveStudentAiChat(tourId)
  const view = useQuery({ queryKey: studentTourViewKey(tourId), queryFn: ({ signal }) => getStudentTourView(tourId, signal),
    retry: false, enabled: !!info && !finished && !leave.isPending,
    // While a vote is open the counts move every second or two; between POIs the usual pace is enough.
    refetchInterval: query => info?.tourState !== 'RUNNING' ? 30000 : readBallot(query.state.data?.ballot)?.open ? 2000 : 5000 })

  const unchecked = !left && !info && ((session.isPending && slow) || (session.isError && uncheckedError(session.error)))
  const shared = info?.rowType === 'SHARED_VIEWING'
  const sessionLabel = shared ? 'Màn hình xem chung' : 'Phiên lời mời cá nhân'
  // ADR-0091: the Tour robot's position, polled only while the Tour runs and this tab is visible.
  const robot = useViewerRobotPosition(tourId, info?.tourState === 'RUNNING' && !finished && !leave.isPending)
  const snapshot = info ? buildLiveSnapshot(info, view.data) : null
  // ADR-0065: the vote at the current POI and the POIs the Operator locked; none on a route that does not vote.
  const ballot = readBallot(view.data?.ballot)
  const locked = ballot?.locked.length ? ballot.locked
    : (snapshot?.pois ?? []).filter(poi => poi.lockReason && poi.progress !== 'VISITED' && poi.progress !== 'SKIPPED')
      .map(poi => ({ stopId: poi.stopId ?? poi.id, name: poi.title, reason: poi.lockReason ?? '' }))
  // ADR-0091: the 3D Twin under the video on a wide capable screen, behind "Xem 3D" on a capable phone, else the 2D map.
  const twinMode = useViewerTwinMode(tourId, snapshot?.mapKey, snapshot?.model ?? null)
  // Votes are taken now: the browser tab says so, for a viewer looking at another tab.
  const voting = info?.tourState === 'RUNNING' && !finished && !!ballot?.open && !ballot.paused && !ballot.decision
  useVotingTabTitle(voting, info?.tourName ?? '')
  // "Hỏi AI" on a stop writes a question for the viewer to send; private Q&A is for individual invitations only.
  const [aiPrefill, setAiPrefill] = useState<AiPrefill | null>(null)
  const setLiveTab = useStudentStore(store => store.setActiveTab)
  const askAiAbout = shared ? undefined : (poi: PoiDetail) => {
    setAiPrefill(value => ({ id: (value?.id ?? 0) + 1, text: `Giới thiệu cho mình về ${poi.title}` }))
    setLiveTab('ai')
  }
  // ADR-0055: the relay URL and a short token, renewed while the Tour runs; refused once access ends.
  const quest = useStudentStreamAccess(tourId, snapshot?.tourState === 'Running' && !leave.isPending)
  // ADR-0070: talk with the guide, from the waiting room until the Tour ends; the live page shows it in its own tab.
  // The waiting room and the live page each keep their own panel tab; guide messages count as read on that tab.
  const liveTab = useStudentStore(store => store.activeTab)
  const waitTab = useStudentStore(store => store.waitTab)
  const talking = !!info && !finished && !leave.isPending && (snapshot?.tourState === 'Running' || snapshot?.tourState === 'Ready' || snapshot?.tourState === 'Scheduled')
  const talk = useStudentTalk(tourId, talking, snapshot?.tourState === 'Running' ? liveTab === 'talk' : waitTab === 'talk')
  // ADR-0072: the guide's live voice, heard on every invited page (shared rooms too) while the talk channel is open.
  const muted = useStudentStore(store => store.audioMuted)
  const guideVoice = useGuideVoice(tourId, talking, muted)
  // ADR-0075: the fallback video's token, held only while the Operator has switched the Tour to it; the player
  // never switches by itself when the live picture is lost.
  const fallback = useStudentFallbackAccess(tourId, snapshot?.tourState === 'Running' && snapshot.videoMode === 'FALLBACK'
    && !!info?.hasFallbackVideo && !leave.isPending)
  // ADR-0091 around the Tour: the route preview in the waiting room, the journey on the end screen; opened, it fills the window.
  const routeTwin = useTourRouteTwin({ tourId, pois: snapshot?.pois ?? [], mapKey: snapshot?.mapKey, scanMap: snapshot?.scanMap, model: snapshot?.model,
    kind: snapshot?.tourState === 'Completed' || snapshot?.tourState === 'Cancelled' ? 'journey' : 'preview' })
  const offline = !!info && session.isError && !finished
  const retry = () => void session.refetch()
  // Shown above the page, not under it: on a phone the bottom of a live Tour is far below the video. It rides inside
  // the sticky header; as its own sticky strip it slid under the header (z-index 40) and could not be seen.
  const offlineBanner = offline && <div role="alert" className="st-offline-banner">
    <p><strong>Đang mất kết nối.</strong> Hình và thông tin trên trang có thể chưa cập nhật. Kiểm tra mạng rồi bấm Kết nối lại.</p>
    {!left && !unchecked && !endedBy && <button type="button" className="st-session-retry" disabled={session.isFetching || join.isPending || leave.isPending} onClick={retry}>Kết nối lại</button>}
  </div>
  // The route view failing only hides the stops (the session stays the access authority), so this is a quiet status, not an alert.
  const viewError = view.isError && !offline && <div className="st-ctn"><div className="st-session-unchecked st-view-error" role="status">
    <p>Chưa tải được lộ trình và tiến độ của buổi này.</p>
    <button type="button" className="st-session-retry" disabled={view.isFetching} onClick={() => void view.refetch()}>Thử lại</button>
  </div></div>
  const status = <>
    {leave.isError && <p role="alert" className="st-session-error">{accessError(leave.error)}</p>}
    {session.isError && !offline && !left && !unchecked && !endedBy && <button type="button" className="st-session-retry" disabled={session.isFetching || join.isPending || leave.isPending} onClick={retry}>Kết nối lại</button>}
  </>

  const entryStory = <section className="st-entry-story" aria-labelledby="student-discover-title">
    <div className="st-entry-intro">
      <h2 id="student-discover-title">Khám phá campus{' '}<br />cùng robot.</h2>
      <p>Ghé thăm những không gian mới, nghe thuyết minh và đặt câu hỏi ngay trong chuyến tham quan.</p>
    </div>
    <figure className="st-entry-photo">
      <img src="/images/student-campus.png" width={1672} height={941} alt="Minh họa khuôn viên với robot và sinh viên" fetchPriority="high" />
      <figcaption><Bot size={18} aria-hidden="true" /><span>Một góc nhìn mới về campus</span></figcaption>
    </figure>
    <ul className="st-entry-features" aria-label="Trải nghiệm tham quan">
      <li><Bot size={19} aria-hidden="true" /><span>Đồng hành cùng robot</span></li>
      <li><Captions size={19} aria-hidden="true" /><span>Nghe thuyết minh</span></li>
      <li><MessageSquare size={19} aria-hidden="true" /><span>Hỏi Trợ lý AI</span></li>
    </ul>
  </section>

  let body
  if (session.isPending && !left && !slow) {
    body = <section className="st-invitation-card"><p aria-busy="true">Đang kiểm tra lời mời…</p><div className="st-loading-lines" aria-hidden="true"><span /><span /><span /></div></section>
  } else if (unchecked) {
    // The check failed or hangs: only the reason and one way forward. The code field waits until the check answers,
    // since a code typed now would hit the same failure and this browser may already hold a valid session.
    body = <div className="st-ctn st-entry-layout">
      <section className="st-invitation-card st-entry-form" aria-labelledby="student-unchecked-title">
        <div role="status">
          <h2 id="student-unchecked-title">Chưa kiểm tra được lời mời</h2>
          <p>Hệ thống chưa trả lời khi kiểm tra lời mời trên trình duyệt này. Kiểm tra mạng rồi bấm Thử lại.</p>
        </div>
        <button type="button" className="st-btn st-invitation-submit" disabled={leave.isPending} onClick={retryCheck}>Thử lại</button>
        {status}
      </section>
      {entryStory}
    </div>
  } else if (!info || !snapshot) {
    body = <div className="st-ctn st-entry-layout">
      {/* Code entry comes first in the DOM, so a phone shows it before the photo; wide screens place it right. */}
      <section className="st-invitation-card st-entry-form" aria-labelledby="student-access-title">
        <form onSubmit={event => { event.preventDefault(); join.mutate() }}>
          <div className="st-entry-form-heading"><Mail size={24} aria-hidden="true" /><h2 id="student-access-title">Nhập mã truy cập</h2></div>
          <p>Sao chép mã trong email lời mời. Mỗi lời mời dùng trên một trình duyệt; không cần tài khoản học sinh.</p>
          <label htmlFor="invitation-code">Mã truy cập</label>
          <AccessCodeField id="invitation-code" value={code} onChange={setCode} disabled={join.isPending} busy={join.isPending}
            invalid={join.isError} errorKey={join.submittedAt} describedBy={join.isError ? 'invitation-code-error' : undefined} />
          {join.isError && <p id="invitation-code-error" role="alert" className="st-session-error">{accessError(join.error)}</p>}
          {ended && <p role="alert" className="st-session-error">{SESSION_ENDED}</p>}
          {session.isError && !unchecked && !(session.error instanceof ApiError && session.error.status === 401) && <p role="alert" className="st-session-error">{accessError(session.error)}</p>}
          <button className="st-btn st-invitation-submit" aria-busy={join.isPending} disabled={join.isPending || !code.trim()}>{ENTER_TOUR_LABEL}</button>
          <p className="st-invitation-note"><LifeBuoy size={18} aria-hidden="true" /><span>Mất email hoặc mã đang bị dùng? Liên hệ đại diện đoàn để gửi lại hoặc cấp mã mới.</span></p>
        </form>
        {status}
      </section>
      {entryStory}
    </div>
  } else if (snapshot.tourState === 'Running') {
    const twinPanel = { mode: twinMode, tourId, snapshot, robot, ballot, locked, shared, onAskAi: askAiAbout }
    // ADR-0099: the map tab whenever the route has the robot's scanned map, or 3D the viewer can open.
    const showMap = twinMode.placement === 'stage' || Boolean(snapshot.scanMap)
    // ADR-0091 Twin-first: with the Twin open it is the page's main view and the ballot sits above the tabs. In "Xem nhẹ"
    // the ballot lies over the video and the guide tab keeps only the locked POIs; the page never switches mode for a vote.
    const twinFirst = twinMode.open
    const ballotBox = <StudentBallotBox tourId={tourId} ballot={ballot} locked={locked} shared={shared} onMap={twinFirst} pois={snapshot.pois} />
    const videoBallot = <StudentBallotBox tourId={tourId} ballot={ballot} locked={locked} shared={shared} onVideo pois={snapshot.pois}
      onOpen3d={twinMode.placement === 'stage' ? () => twinMode.setOpen(true) : undefined} />
    body = <>
      {viewError}
      <StudentLiveView
        snapshot={snapshot}
        quest={quest}
        fallback={fallback}
        showMap={showMap}
        map={<ViewerTwinPanel slot="map" {...twinPanel} />}
        twin={<ViewerTwinPanel slot="notice" {...twinPanel} />}
        stage={twinFirst ? (onRobotScreen, inset) => <ViewerTwinPanel slot="stage" {...twinPanel} onRobotScreen={onRobotScreen} viewInset={inset} /> : undefined}
        vote={twinFirst ? ballotBox : undefined}
        stageVote={twinFirst ? undefined : videoBallot}
        modeSwitch={<ViewerTwinPanel slot="switch" {...twinPanel} />}
        ballot={ballot}
        polledAt={view.dataUpdatedAt}
        questions={aiChat.messages.filter(message => message.sender === 'student').length}
        idleTitle="Buổi tham quan đang diễn ra"
        narrationIdleText={snapshot.step === 'in_progress'
          ? 'Thuyết minh sẽ hiện khi robot tới từng điểm dừng. Trong lúc chờ, bạn xem thẻ Lộ trình hoặc hỏi Trợ lý AI nhé.'
          : undefined}
        video={{
          emptyMessage: 'Livestream chưa được kết nối cho buổi này. Bạn vẫn có thể theo dõi lộ trình và hỏi Trợ lý AI.',
        }}
        ai={<LiveStudentAiAssistant tourId={tourId} shared={shared} poiName={snapshot.currentPoi?.title} chat={aiChat} prefill={aiPrefill} />}
        talk={<StudentTalkPanel tourId={tourId} talk={talk} shared={shared}
          vote={twinFirst ? undefined : <StudentBallotBox tourId={tourId} ballot={null} locked={locked} shared={shared} />} />}
        talkUnread={talk.unread}
        guideVoice={<div className="st-video__guide"><StudentGuideVoice voice={guideVoice} /></div>}
        talkVoteOpen={twinFirst && voting}
        onAskAi={askAiAbout}
      />
      <div className="st-ctn st-invitation-status">{status}</div>
    </>
  } else if (snapshot.tourState === 'Completed' || snapshot.tourState === 'Cancelled') {
    body = <>
      {/* The session answers 200 CANCELLED only for a Tour that started (End Early); TOUR_ENDED CANCELLED means it never ran.
          Neither plays anything: after End Early only the result remains (FR-48, ADR-0063). */}
      <StudentEndScreen snapshot={snapshot} name="bạn" meta={`${info.tourName}, ${formatDateTime(info.scheduledStartAt)}`}
        neverStarted={endedBy?.tourState === 'CANCELLED'}
        journey={routeTwin.card} stage={routeTwin.stage}
        onLeave={leave.isPending ? undefined : () => finished ? exitSession() : leave.mutate()} />
      <div className="st-ctn st-invitation-status">{status}</div>
    </>
  } else {
    body = <>
      {viewError}
      <StudentWaitingRoom
        snapshot={snapshot}
        heading="Bạn đã vào phòng chờ"
        intro={`${sessionLabel}. Khi nhân viên vận hành bắt đầu buổi tham quan, trang này sẽ tự chuyển sang buổi tham quan trực tiếp. Mã còn hạn tới ${formatDateTime(info.invitationExpiresAt)}.`}
        meta={`${info.tourName}, Giờ dự kiến ${formatDateTime(info.scheduledStartAt)}`}
        showMicCheck={false}
        routePreview={routeTwin.card}
        stage={routeTwin.stage}
        talk={<StudentTalkPanel tourId={tourId} talk={talk} shared={shared} waiting />}
        talkUnread={talk.unread}
        guideVoice={<div className="st-video__guide"><StudentGuideVoice voice={guideVoice} /></div>}
        assistant={<WaitingRoomAssistant tourId={tourId} scheduledStartAt={info.scheduledStartAt} shared={shared} chat={aiChat} />}
      />
      <div className="st-ctn st-invitation-status">{status}</div>
    </>
  }

  return <div className={info ? 'lp st st-x' : 'lp st st-x st--entry'}>
    <a className="st-skip" href="#student-main">Đến nội dung chính</a>
    <StudentHeader
      session={null}
      tourName={info?.tourName ?? 'Tham gia Tour được mời'}
      isLive={info?.tourState === 'RUNNING'}
      liveLabel="Trực tiếp"
      portalLabel={info ? sessionLabel : undefined}
      onLeave={info ? () => finished ? exitSession() : info.tourState === 'RUNNING' ? setConfirmLeave(true) : leave.mutate() : undefined}
      leaveLabel="Rời buổi xem"
      leaveDisabled={leave.isPending}
      notice={offlineBanner}
    />
    <main id="student-main" tabIndex={-1} className="st-main">{body}</main>
    {/* Leaving a running Tour stops the picture, narration and chat at once, so it is confirmed first. */}
    <ConfirmationDialog open={confirmLeave && !!info && !finished} title="Rời buổi tham quan đang diễn ra?"
      description="Hình, thuyết minh và trò chuyện sẽ dừng trên trình duyệt này, và trang quay về ô nhập mã truy cập."
      confirmLabel="Rời buổi xem" withReason={false} busy={leave.isPending} busyLabel="Đang rời…"
      onConfirm={() => { setConfirmLeave(false); leave.mutate() }} onCancel={() => setConfirmLeave(false)} />
  </div>
}
