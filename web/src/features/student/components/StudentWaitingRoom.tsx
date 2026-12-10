import { useEffect, useId, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  Flag,
  Headset,
  ListChecks,
  ListOrdered,
  MessageSquare,
  Mic,
  Route,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { StudentSession, StudentTourSnapshot } from '../student-types'
import { useStudentStore, type StudentWaitTab } from '../student-store'
import { StudentPanelTabs, type StudentPanelTab } from './StudentPanelTabs'
import { studentPanel } from './student-panel'
import { TwinRoomLayout, type TwinRoomStage } from './TwinRoomLayout'
import '../student.css'
import '../student-live.css'

interface StudentWaitingRoomProps {
  /** Demo session; the invited page has no student identity and passes the texts below instead. */
  session?: StudentSession
  snapshot: StudentTourSnapshot
  heading?: string
  intro?: string
  meta?: string
  /** The microphone check only matters where voice questions exist (the demo). */
  showMicCheck?: boolean
  /** Extra content in the "Chuẩn bị" tab, under the introduction. */
  children?: ReactNode
  /** The "Hỏi AI" tab: the AI chat of the invited page, open from 15 minutes before the start. */
  assistant?: ReactNode
  /** ADR-0070: the "Hướng dẫn viên" tab, talk with the guide. Without it the tab is not shown. */
  talk?: ReactNode
  /** Guide messages not yet looked at, shown on the tab. */
  talkUnread?: number
  /** The guide's live voice status, shown over the picture as on the live page. */
  guideVoice?: ReactNode
  /** ADR-0091: the 3D preview of the route, under the welcome, while folded. */
  routePreview?: ReactNode
  /**
   * ADR-0091 full-screen Twin (owner update 09/12/2026): the opened route preview fills the window, the countdown floats
   * in the camera lens and the tabs in a panel on the right.
   */
  stage?: TwinRoomStage
}

/**
 * Layout "Sân khấu", the same frame as the live Tour: where the picture will play, a waiting screen with the
 * countdown; under it the welcome and the stops ahead; beside it one panel whose tabs hold the speaker check, the
 * guide, the AI and the route. On a phone the countdown stays at the top and the tabs sit along the bottom.
 */
export function StudentWaitingRoom({ session, snapshot, heading, intro, meta, showMicCheck = true, children, assistant, talk, talkUnread = 0, guideVoice, routePreview, stage }: StudentWaitingRoomProps) {
  const [isPlayingTestAudio, setIsPlayingTestAudio] = useState(false)
  const [audioTested, setAudioTested] = useState(false)
  const [micStatus, setMicStatus] = useState<'idle' | 'testing' | 'granted' | 'denied'>('idle')
  const stops = [...snapshot.pois].sort((a, b) => a.order - b.order)
  const storedTab = useStudentStore((s) => s.waitTab)
  const setTab = useStudentStore((s) => s.setWaitTab)
  const baseId = useId()
  const tabs: StudentPanelTab<StudentWaitTab>[] = [
    { key: 'prep', label: 'Chuẩn bị', Icon: ListChecks },
    ...(talk !== undefined ? [{ key: 'talk' as const, label: 'Hướng dẫn viên', Icon: Headset }] : []),
    ...(assistant !== undefined ? [{ key: 'ai' as const, label: 'Hỏi AI', Icon: MessageSquare }] : []),
    ...(stops.length > 0 ? [{ key: 'route' as const, label: 'Lộ trình', Icon: ListOrdered }] : []),
  ]
  const tab = tabs.some((t) => t.key === storedTab) ? storedTab : tabs[0].key
  const panel = (key: StudentWaitTab) => studentPanel(baseId, key, tab)
  const shownTabs = tabs.map((t) => t.key === 'talk' && talkUnread > 0 && tab !== 'talk'
    ? { ...t, badge: <span className="st-talk__dot">{talkUnread > 9 ? '9+' : talkUnread}<span className="sr-only"> tin mới</span></span> }
    : t)

  // Thử nghiệm âm thanh (kích hoạt tương tác người dùng để vượt qua rào cản chặn autoplay)
  const handleTestAudio = () => {
    setIsPlayingTestAudio(true)
    try {
      const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime) // D5 note
      gain.gain.setValueAtTime(0.1, audioCtx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 1.2)
      osc.connect(gain)
      gain.connect(audioCtx.destination)
      osc.start()
      osc.stop(audioCtx.currentTime + 1.2)
      setTimeout(() => {
        setIsPlayingTestAudio(false)
        setAudioTested(true)
      }, 1200)
    } catch {
      setIsPlayingTestAudio(false)
      setAudioTested(true)
    }
  }

  // Thử nghiệm quyền micro
  const handleTestMic = async () => {
    setMicStatus('testing')
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        stream.getTracks().forEach((track) => track.stop())
        setMicStatus('granted')
      } else {
        setMicStatus('granted') // Fallback if browser doesn't expose mediaDevices in test
      }
    } catch {
      setMicStatus('denied')
    }
  }

  const isRosterUpdating = snapshot.step === 'roster_updating'

  const rosterAlert = isRosterUpdating && (
    <div className="st-alert st-alert--warn">
      <AlertTriangle size={18} />
      <div>
        <b>Danh sách đang được cập nhật; giữ phòng chờ</b>
        <span>
          Đại diện trường đang điều chỉnh danh sách đoàn. Trình duyệt của bạn sẽ tiếp tục giữ phòng chờ và tự động cập nhật khi ban quản trị hoàn tất duyệt lại.
        </span>
      </div>
    </div>
  )

  const caption = <div className="st-x-caption">
    <small><Clock size={14} aria-hidden="true" />Phòng chờ</small>
    <h2>{heading ?? `Xin chào, ${session?.studentName ?? 'bạn'}!`}</h2>
    <p>{meta ?? `${snapshot.schoolName}, Giờ dự kiến ${snapshot.scheduledAt}`}</p>
  </div>

  const rail = stops.length > 0 && <section className="st-x-rail" aria-label="Lộ trình sắp tới">
    <div className="st-x-rail__row">
      <span className="st-x-rail__count"><Route size={16} aria-hidden="true" /><b>{stops.length}</b> điểm dừng</span>
      <span className="st-x-rail__meta">Chưa xuất phát</span>
    </div>
    <ol className="st-x-rail__stops">
      {stops.map((poi) => (
        <li key={poi.id} className="is-later" title={poi.title}><span className="sr-only">{poi.order}. {poi.title}</span></li>
      ))}
      <li className="is-later" title="Về điểm cuối"><span className="sr-only">Về điểm cuối</span><Flag size={10} aria-hidden="true" /></li>
    </ol>
    <p className="st-x-rail__then"><ArrowRight size={14} aria-hidden="true" /><small>Điểm đầu</small><b>{stops[0].title}</b></p>
  </section>

  const panelTabs = (onPick?: (key: StudentWaitTab) => void) => <StudentPanelTabs idBase={baseId} label="Nội dung phòng chờ" tabs={shownTabs} selected={tab}
    onSelect={(key) => { setTab(key); onPick?.(key) }} />

  const panels = <>
    <div {...panel('prep')}>
      <p className="st-x-wait__intro">
        {intro ?? `Bạn đã được xác nhận vào phòng chờ của đoàn ${session?.groupCode ?? ''}. Khi người điều hành nhấn bắt đầu, màn hình sẽ tự chuyển sang hình trực tiếp từ robot.`}
      </p>
      {children}
      <div className="st-x-checks">
        <div className={audioTested ? 'st-x-check is-ok' : 'st-x-check'}>
          <span className="st-x-check__ic">{audioTested ? <CheckCircle2 size={20} /> : <Volume2 size={20} />}</span>
          <span className="st-x-check__tx">
            <b>Kiểm tra Loa / Âm thanh</b>
            <span>Để nghe rõ thuyết minh tại các điểm dừng</span>
          </span>
          <span className={isPlayingTestAudio ? 'st-x-wave' : 'st-x-wave is-idle'} aria-hidden="true"><i /><i /><i /><i /><i /></span>
          <button type="button" onClick={handleTestAudio} disabled={isPlayingTestAudio} className="st-chip-btn">
            {isPlayingTestAudio ? 'Đang phát...' : audioTested ? (
              <><CheckCircle2 size={14} className="st-ok" /><span>Âm thanh sẵn sàng</span></>
            ) : (
              <><VolumeX size={14} /><span>Nghe thử âm thanh</span></>
            )}
          </button>
        </div>

        {showMicCheck && <div className={micStatus === 'granted' ? 'st-x-check is-ok' : 'st-x-check'}>
          <span className="st-x-check__ic">{micStatus === 'granted' ? <CheckCircle2 size={20} /> : <Mic size={20} />}</span>
          <span className="st-x-check__tx">
            <b>Kiểm tra Micro (Tùy chọn)</b>
            <span>{micStatus === 'denied' ? 'Chưa cấp quyền mic, vẫn có thể gõ chữ' : 'Dùng nếu bạn muốn hỏi Trợ lý AI bằng giọng nói'}</span>
          </span>
          <button type="button" onClick={handleTestMic} disabled={micStatus === 'testing'} className="st-chip-btn">
            {micStatus === 'testing' ? 'Đang kiểm tra...' : micStatus === 'granted' ? 'Micro sẵn sàng' : 'Kiểm tra'}
          </button>
        </div>}
      </div>
      <p className="st-foot-note">
        <Bot size={16} />
        <span>
          Hãy giữ mở trang này. Khi buổi tham quan bắt đầu, hệ thống sẽ tự động đưa bạn vào chuyến tham quan trực tiếp.
        </span>
      </p>
    </div>

    {talk !== undefined && <div {...panel('talk')}>{talk}</div>}

    {assistant !== undefined && <div {...panel('ai')}>{assistant}</div>}

    {stops.length > 0 && <div {...panel('route')}>
      <h4 className="st-x-sec">Xem trước {String(stops.length).padStart(2, '0')} điểm dừng</h4>
      <ol className="st-x-preview">
        {stops.map((poi) => (
          <li key={poi.id}>
            {poi.imageUrl ? <img src={poi.imageUrl} alt="" loading="lazy" /> : <span className="st-x-preview__n" aria-hidden="true">{poi.order}</span>}
            <span className="st-x-preview__cap"><b>{String(poi.order).padStart(2, '0')}</b>{poi.title}</span>
          </li>
        ))}
      </ol>
    </div>}
  </>

  if (stage) {
    // The welcome and the stops ahead head the panel with "Chuẩn bị"; another tab gets the whole panel.
    return <TwinRoomLayout stage={stage} label="Phòng chờ" className="st-x-wait" tab={tab}
      tabs={onPick => panelTabs(key => onPick(key === tabs[0].key))}
      lens={<div className="st-x-poster">
        {guideVoice}
        <div className="st-x-poster__in">
          <Countdown scheduledAt={snapshot.scheduledAt} />
          <p>Hình trực tiếp từ robot sẽ hiện ở đây.</p>
        </div>
      </div>}
      now={<div className="st-tw__now">{rosterAlert}{caption}{rail}</div>}>
      {panels}
    </TwinRoomLayout>
  }

  return (
    <div className="st-ctn st-live-view st-e st-x-live st-x-wait">
      {/* Banner nếu Admin/Đại diện đang cập nhật danh sách (UC-06) */}
      {rosterAlert}

      <div className="st-e-grid">
        <div className="st-e-main">
          {/* Where the robot's picture will play: a still of the campus with the countdown until then. */}
          <div className="st-x-stage st-x-poster">
            {guideVoice}
            <div className="st-x-poster__in">
              <span className="st-pill-status"><Clock size={14} aria-hidden="true" />Đang chờ bắt đầu</span>
              <Countdown scheduledAt={snapshot.scheduledAt} />
              <p>Hình trực tiếp từ robot sẽ hiện tại khung này khi buổi tham quan bắt đầu.</p>
            </div>
          </div>
          <div className="st-x-now">
            {caption}
            {rail}
          </div>
          {routePreview}
        </div>

        <section className="st-e-panel" aria-label="Phòng chờ">
          {panelTabs()}
          {panels}
        </section>
      </div>
    </div>
  )
}

/** "14:30" (today) or an ISO time; anything else just shows the scheduled time. */
function scheduledTime(value: string): number | null {
  const hm = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (hm) {
    const at = new Date()
    at.setHours(Number(hm[1]), Number(hm[2]), 0, 0)
    return at.getTime()
  }
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** Countdown to the scheduled start, the large figure of the waiting screen. */
function Countdown({ scheduledAt }: { scheduledAt: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const target = scheduledTime(scheduledAt)
  const left = target == null ? null : Math.max(0, target - now)
  const pad = (n: number) => String(n).padStart(2, '0')
  // Four days read better as days and hours than as "105:05:57".
  const days = left != null && left >= 86_400_000
  const label = left == null ? scheduledAt
    : left === 0 ? 'Sắp bắt đầu'
    : days ? `Còn ${Math.floor(left / 86_400_000)} ngày ${Math.floor((left % 86_400_000) / 3_600_000)} giờ`
    : left >= 3_600_000 ? `${Math.floor(left / 3_600_000)}:${pad(Math.floor((left % 3_600_000) / 60_000))}:${pad(Math.floor((left % 60_000) / 1000))}`
    : `${pad(Math.floor(left / 60_000))}:${pad(Math.floor((left % 60_000) / 1000))}`
  return (
    <div className="st-x-ring" role="timer" aria-label={left == null ? `Giờ dự kiến ${scheduledAt}` : days ? `${label} tới giờ bắt đầu` : `Còn ${label} tới giờ bắt đầu`}>
      <span className="st-x-ring__c">
        <b>{label}</b>
        <span>{left == null ? 'Giờ dự kiến' : left === 0 ? 'Sắp bắt đầu' : days ? 'Tới giờ bắt đầu' : 'Bắt đầu sau'}</span>
      </span>
    </div>
  )
}
