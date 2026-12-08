import { Check, CheckCircle2, DoorOpen, Eye, Flag, MapPin, MessageSquare, Navigation, Sparkles, Vote, type LucideIcon } from 'lucide-react'
import { formatTime } from '../../../components/ui/date-time'
import type { PoiDetail, StudentTourSnapshot } from '../student-types'
import { journeyProgress, poiStatusText } from '../student-route'
import type { FeedEvent, FeedKind } from '../student-feed'

/**
 * ADR-0091 viewer layout: the Twin-first page's left column on a wide screen. The journey as a stepper with its
 * progress, then what this viewer has done during the Tour, to nudge a student towards voting and asking.
 */
export function TwinRail({ pois, snapshot, votes, questions }: {
  pois: PoiDetail[]
  snapshot: StudentTourSnapshot
  /** Ballots this row voted in while the page was open. */
  votes: number
  /** Questions sent to the AI assistant from this page; absent hides the count. */
  questions?: number
}) {
  const { states, seen, percent } = journeyProgress(pois, snapshot)
  const returning = snapshot.step === 'returning'
  const stats: { Icon: LucideIcon; value: number; label: string }[] = [
    { Icon: Eye, value: seen, label: 'điểm đã xem' },
    { Icon: Vote, value: votes, label: 'lần bầu chọn' },
    ...(questions === undefined ? [] : [{ Icon: MessageSquare, value: questions, label: 'câu hỏi AI' }]),
  ]
  return (
    <aside className="st-tw__rail" aria-label="Hành trình và hoạt động của bạn">
      <section className="st-tw__card" aria-labelledby="st-tw-journey">
        <div className="st-tw__cardhead">
          <h2 id="st-tw-journey">Hành trình</h2>
          <span className="st-tw__percent">{percent}%</span>
        </div>
        <span className="st-tw__meter" aria-hidden="true"><i style={{ width: `${percent}%` }} /></span>
        <ol className="st-tw__steps">
          {pois.map((poi, index) => {
            const state = states[index]
            return (
              <li key={poi.id} className={`is-${state}`} aria-current={state === 'now' ? 'step' : undefined}>
                <span className="st-tw__node" aria-hidden="true">{state === 'done' ? <Check size={12} /> : state === 'now' ? <MapPin size={12} /> : index + 1}</span>
                <span className="st-tw__steptext"><b>{poi.title}</b><small>{state === 'now' ? 'Robot đang ở đây' : poiStatusText(poi, state, true)}</small></span>
              </li>
            )
          })}
          <li className={returning ? 'is-now' : 'is-later'} aria-current={returning ? 'step' : undefined}>
            <span className="st-tw__node" aria-hidden="true"><Flag size={12} /></span>
            <span className="st-tw__steptext"><b>Về điểm kết thúc</b><small>{returning ? 'Robot đang quay về' : 'Cảm ơn và chia tay'}</small></span>
          </li>
        </ol>
      </section>
      <section className="st-tw__card" aria-labelledby="st-tw-mine">
        <div className="st-tw__cardhead"><h2 id="st-tw-mine">Hoạt động của bạn</h2></div>
        <ul className="st-tw__stats">
          {stats.map(({ Icon, value, label }) => <li key={label}>
            <Icon size={16} aria-hidden="true" /><b>{value}</b><span>{label}</span>
          </li>)}
        </ul>
        <p className="st-tw__nudge"><Sparkles size={14} aria-hidden="true" />Bầu chọn điểm đến và hỏi Trợ lý AI để khám phá thêm nhé.</p>
      </section>
    </aside>
  )
}

const FEED_ICON: Record<FeedKind, LucideIcon> = {
  join: DoorOpen, arrive: MapPin, move: Navigation, return: Flag, ballot: Vote, decided: CheckCircle2, vote: Check,
}

/** How many events the strip shows; it scrolls sideways on a narrow window. */
export const FEED_SHOWN = 6

/** The strip under the Twin: what happened on the Tour while this page was open, newest first. */
export function TwinFeed({ events }: { events: FeedEvent[] }) {
  return (
    <section className="st-tw__feed" aria-labelledby="st-tw-feed">
      <h2 id="st-tw-feed">Dòng sự kiện</h2>
      <ol>
        {events.slice(0, FEED_SHOWN).map(({ id, at, kind, text }) => {
          const Icon = FEED_ICON[kind]
          return <li key={id} className={`is-${kind}`}>
            <span className="st-tw__feedicon" aria-hidden="true"><Icon size={14} /></span>
            <span className="st-tw__feedtext">{at > 0 && <time dateTime={new Date(at).toISOString()}>{formatTime(at)}</time>}{text}</span>
          </li>
        })}
      </ol>
    </section>
  )
}
