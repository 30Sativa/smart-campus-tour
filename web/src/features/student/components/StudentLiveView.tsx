import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowRight, Captions, Check, Clock3, Compass, Flag, Headset, ListOrdered, MapPin, MessageSquare, Route, Vote } from 'lucide-react'
import type { PoiDetail, StudentSession, StudentTourSnapshot } from '../student-types'
import { getStudentStatusDisplay } from '../student-status'
import { poiMinutes, poiProgress, poiStatusText, stopPosition } from '../student-route'
import { StudentVideoPlayer } from './StudentVideoPlayer'
import type { QuestSource } from '../../quest-stream/stream-access'
import { Student2DMap } from './Student2DMap'
import { StudentNarrationBar } from './StudentNarrationBar'
import { useStudentStore, type StudentLiveTab } from '../student-store'
import { useNarrationVoice } from '../use-narration-voice'
import '../student.css'
import '../student-live.css'

interface StudentLiveViewProps {
  /** Demo only; the view does not show student identity. */
  session?: StudentSession
  snapshot: StudentTourSnapshot
  /** The "Hỏi AI" panel. Defaults to the demo assistant with simulated answers. */
  ai?: ReactNode
  /** ADR-0070: the "Hướng dẫn viên" panel, talk with the Tour's Operator. Without it the tab is not shown. */
  talk?: ReactNode
  /** Guide messages not yet looked at, shown on the tab. */
  talkUnread?: number
  /** ADR-0065: a ballot is open; it lives in the guide chat, so its tab says so while another tab is shown. */
  talkVoteOpen?: boolean
  /** False hides the 2D map tab, for Tours without a robot pose feed. */
  showMap?: boolean
  /** Caption title while no stop is known (default: the Tour name). */
  idleTitle?: string
  /** Narration tab text while no stop is being presented. */
  narrationIdleText?: string
  /** Badge and empty-state message of the video player. */
  video?: { badge?: string; emptyMessage?: string }
  /** The live relay URL and token (ADR-0055). Omitted = the dev-only LAN URL; null = no live stream. */
  quest?: QuestSource | null
  /** ADR-0075: the Tour's fallback video on the relay, present only while the Operator has switched to it. */
  fallback?: QuestSource | null
  /** The guide's live voice status, shown over the picture. */
  guideVoice?: ReactNode
}

const TABS: { key: StudentLiveTab; label: string; Icon: typeof Compass }[] = [
  { key: 'stream', label: 'Thuyết minh', Icon: Captions },
  { key: 'map', label: 'Bản đồ 2D', Icon: Compass },
  { key: 'ai', label: 'Hỏi AI', Icon: MessageSquare },
  { key: 'talk', label: 'Hướng dẫn viên', Icon: Headset },
  { key: 'route', label: 'Lộ trình', Icon: ListOrdered },
]

/**
 * The robot's camera leads, with the current stop and the journey in one card under it. On desktop a side panel
 * holds the content tabs down its left edge; on phones the picture and that card stay at the top while the tabs sit
 * along the bottom of the screen. Every tab stays mounted so the AI conversation survives a tab switch.
 */
export function StudentLiveView({ snapshot, ai, talk, talkUnread = 0, talkVoteOpen = false, showMap = true, idleTitle, narrationIdleText, video, quest, fallback, guideVoice }: StudentLiveViewProps) {
  const tabs = TABS.filter((t) => (showMap || t.key !== 'map') && (talk !== undefined || t.key !== 'talk'))
  const storedTab = useStudentStore((s) => s.activeTab)
  const tab = tabs.some((t) => t.key === storedTab) ? storedTab : tabs[0].key
  const setTab = useStudentStore((s) => s.setActiveTab)
  const audioMuted = useStudentStore((s) => s.audioMuted)
  // The live stream carries no sound, so the stop's prepared narration is voiced in this browser.
  const voice = useNarrationVoice(snapshot.narration, audioMuted)
  const baseId = useId()
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const statusDisplay = getStudentStatusDisplay(snapshot.step, snapshot.currentPoi?.title, snapshot.tourState)
  const pois = [...snapshot.pois].sort((a, b) => a.order - b.order)
  const nextMinutes = snapshot.nextPoi ? poiMinutes(snapshot.nextPoi) : undefined
  const at = snapshot.currentPoi ?? snapshot.nextPoi
  const stopLabel = snapshot.step === 'returning' ? 'Về đích' : at ? `Điểm ${stopPosition(at, pois)} / ${pois.length}` : 'Robot tham quan'

  // The tabs run down the side panel on desktop and along the bottom on phones, so both arrow pairs move.
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const index = (tabs.findIndex((t) => t.key === tab) + step + tabs.length) % tabs.length
    setTab(tabs[index].key)
    tabRefs.current[index]?.focus()
  }

  const panel = (key: StudentLiveTab) => ({
    role: 'tabpanel' as const,
    id: `${baseId}-panel-${key}`,
    'aria-labelledby': `${baseId}-tab-${key}`,
    hidden: tab !== key,
    className: `st-e-body st-e-body--${key}`,
  })

  return (
    <div className="st-ctn st-live-view st-e st-x-live">
      <div className="st-e-grid">
        <div className="st-e-main">
          <div className={`st-x-stage st-tone-${statusDisplay.tone}${snapshot.step === 'navigating' || snapshot.step === 'returning' ? ' is-moving' : ''}`}>
            <StudentVideoPlayer streamUrl={snapshot.videoStreamUrl || undefined} statusLabel={stopLabel}
              badge={video?.badge} emptyMessage={video?.emptyMessage} {...(quest === undefined ? {} : { quest })} fallback={fallback}
              onReplayNarration={snapshot.narration ? voice.replay : undefined} caption={voice.caption} overlay={guideVoice} />
          </div>
          {/* One card under the picture: the current stop on the left, the journey and the next stop on the right. */}
          <div className={`st-x-now st-tone-${statusDisplay.tone}`}>
            <div className="st-x-caption" aria-live="polite">
              <small><MapPin size={14} aria-hidden="true" />{statusDisplay.label}</small>
              <h2>{snapshot.step === 'returning' ? 'Về điểm kết thúc' : snapshot.currentPoi?.title ?? snapshot.nextPoi?.title ?? idleTitle ?? snapshot.tourName}</h2>
              {statusDisplay.description && <p>{statusDisplay.description}</p>}
            </div>
            {pois.length > 0 && <JourneyRail pois={pois} snapshot={snapshot} />}
          </div>
        </div>

        <section className="st-e-panel" aria-label="Thông tin buổi tham quan">
          <div className="st-e-tabs" role="tablist" aria-label="Nội dung buổi tham quan" onKeyDown={onTabKey}
            style={{ ['--tab' as string]: Math.max(0, tabs.findIndex((t) => t.key === tab)), ['--tabs' as string]: tabs.length }}>
            <span className="st-e-tabs__ind" aria-hidden="true" />
            {tabs.map(({ key, label, Icon }, index) => (
              <button
                key={key}
                ref={(el) => { tabRefs.current[index] = el }}
                type="button"
                role="tab"
                id={`${baseId}-tab-${key}`}
                aria-controls={`${baseId}-panel-${key}`}
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                onClick={() => setTab(key)}
              >
                <Icon size={19} aria-hidden="true" />
                <span>{label}</span>
                {key === 'talk' && talkVoteOpen && tab !== 'talk' && <span className="st-talk__vote">
                  <Vote size={12} aria-hidden="true" /><span className="sr-only">, đang mở bầu chọn</span>
                </span>}
                {key === 'talk' && talkUnread > 0 && tab !== 'talk' && <span className="st-talk__dot">
                  {talkUnread > 9 ? '9+' : talkUnread}<span className="sr-only"> tin mới</span>
                </span>}
              </button>
            ))}
          </div>

          <div {...panel('stream')}>
            <StudentNarrationBar
              title={snapshot.narration?.title || snapshot.currentPoi?.title}
              text={snapshot.narration?.text || snapshot.currentPoi?.description}
              isPlaying={voice.speaking}
              idleText={narrationIdleText}
              blocked={voice.blocked}
              onEnableVoice={voice.enable}
              noVietnameseVoice={voice.noVietnameseVoice}
              onReplay={snapshot.narration ? voice.replay : undefined}
            />
            {snapshot.nextPoi && (
              <div className="st-e-next">
                <StopThumb poi={snapshot.nextPoi} />
                <span>
                  Tiếp theo: <b>{snapshot.nextPoi.title}</b>
                  {nextMinutes && <small>khoảng {nextMinutes} phút</small>}
                </span>
              </div>
            )}
          </div>

          {showMap && (
            <div {...panel('map')}>
              <Student2DMap
                pois={snapshot.pois}
                currentPoi={snapshot.currentPoi}
                nextPoi={snapshot.nextPoi}
                robotPose={snapshot.robotPose}
              />
            </div>
          )}

          <div {...panel('ai')}>
            {ai}
          </div>

          {talk !== undefined && <div {...panel('talk')}>
            {talk}
          </div>}

          <div {...panel('route')}>
            <ol className="st-e-route">
              {pois.map((poi) => {
                const state = poiProgress(poi, snapshot)
                const minutes = poiMinutes(poi)
                return (
                  <li key={poi.id} className={`is-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
                    <span className="st-e-route__n" aria-hidden="true">{state === 'done' ? <Check size={13} /> : poi.order}</span>
                    <span>
                      <b>{poi.title}</b>
                      <small>
                        {state === 'now' ? 'Bạn đang ở đây' : poiStatusText(poi, state)}
                        {state === 'later' && minutes ? `, khoảng ${minutes} phút` : ''}
                      </small>
                    </span>
                  </li>
                )
              })}
              <li className={snapshot.step === 'returning' ? 'is-now' : 'is-later'}>
                <span className="st-e-route__n" aria-hidden="true"><Flag size={13} /></span>
                <span>
                  <b>Về điểm kết thúc</b>
                  <small>{snapshot.step === 'returning' ? 'Robot đang quay về' : 'Cảm ơn và chia tay'}</small>
                </span>
              </li>
            </ol>
          </div>
        </section>
      </div>
    </div>
  )
}

function StopThumb({ poi }: { poi: PoiDetail }) {
  return poi.imageUrl
    ? <img className="st-e-thumb" src={poi.imageUrl} alt="" loading="lazy" />
    : <span className="st-e-thumb st-e-thumb--n" aria-hidden="true">{poi.order}</span>
}

/**
 * The journey beside the current stop: the stop count and progress, one segment per stop plus the finish, then the
 * next stop. The stop being viewed is the caption's title, so the rail does not repeat it. Full stop names and states
 * stay in the segments for assistive technology; the "Lộ trình" tab lists them.
 */
function JourneyRail({ pois, snapshot }: { pois: PoiDetail[]; snapshot: StudentTourSnapshot }) {
  const legs = pois.length + 1
  const states = pois.map((poi) => poiProgress(poi, snapshot))
  const done = states.filter((state) => state === 'done').length
  const returning = snapshot.step === 'returning'
  const share = returning ? (legs - 0.5) / legs : (done + (states.includes('now') ? 0.5 : 0)) / legs
  const percent = Math.round(Math.min(1, share) * 100)
  const minutes = pois.filter((_, index) => states[index] !== 'done').reduce((sum, poi) => sum + (poiMinutes(poi) ?? 0), 0)
  const { currentPoi, nextPoi } = snapshot
  // On a voting Tour the next POI is unknown until the ballot closes; "the finish" is only said when nothing is left.
  const finishNext = !states.includes('later')
  const voting = pois.some((poi) => poi.progress)
  const then = returning || !currentPoi ? null
    : nextPoi ? nextPoi.title : finishNext ? 'Về điểm kết thúc' : voting ? 'Chưa chốt, theo bầu chọn' : null
  const position = returning ? pois.length : currentPoi ?? nextPoi ? stopPosition((currentPoi ?? nextPoi)!, pois) : 0
  const segment = (poi: PoiDetail, index: number) => states[index] === 'later' && !currentPoi && nextPoi?.id === poi.id ? 'next' : states[index]
  return (
    <section className="st-x-rail" aria-label="Hành trình">
      <div className="st-x-rail__row">
        <span className="st-x-rail__count" title="Điểm dừng"><Route size={16} aria-hidden="true" /><b>{position}</b>/{pois.length}</span>
        <span className="st-x-rail__meta">
          <b role="progressbar" aria-label="Tiến độ hành trình" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>{percent}%</b>
          {minutes ? <span><Clock3 size={13} aria-hidden="true" />còn {minutes} phút</span> : null}
        </span>
      </div>
      <ol className="st-x-rail__stops">
        {pois.map((poi, index) => (
          <li key={poi.id} className={`is-${segment(poi, index)}`} title={poi.title} aria-current={states[index] === 'now' ? 'step' : undefined}>
            <span className="sr-only">{poi.order}. {poi.title}: {poiStatusText(poi, states[index], true)}</span>
          </li>
        ))}
        <li className={returning ? 'is-now' : 'is-later'} title="Về điểm cuối" aria-current={returning ? 'step' : undefined}>
          <span className="sr-only">Về điểm cuối</span><Flag size={10} aria-hidden="true" />
        </li>
      </ol>
      {then && <p className="st-x-rail__then"><ArrowRight size={14} aria-hidden="true" /><small>Kế tiếp</small><b>{then}</b></p>}
    </section>
  )
}
