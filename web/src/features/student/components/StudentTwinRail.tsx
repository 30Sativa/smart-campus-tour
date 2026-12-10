import { Check, CheckCircle2, DoorOpen, Eye, Flag, MapPin, MessageSquare, Navigation, Vote, type LucideIcon } from 'lucide-react'
import { formatTime } from '../../../components/ui/date-time'
import type { FeedEvent, FeedKind } from '../student-feed'

const FEED_ICON: Record<FeedKind, LucideIcon> = {
  join: DoorOpen, arrive: MapPin, move: Navigation, return: Flag, ballot: Vote, decided: CheckCircle2, vote: Check,
}

/** How many events the strip shows; it scrolls sideways on a narrow window. */
export const FEED_SHOWN = 6

/** What this viewer has done during the Tour, at the end of the strip: a nudge towards voting and asking. */
export type TwinActivity = {
  /** Stops the robot has finished or is at. */
  seen: number
  /** Ballots this row voted in while the page was open. */
  votes: number
  /** Questions sent to the AI assistant from this page; absent hides the count. */
  questions?: number
}

/**
 * ADR-0091 viewer layout: the strip under the Twin. What happened on the Tour while this page was open, newest first,
 * then this viewer's own counts.
 */
export function TwinFeed({ events, activity }: { events: FeedEvent[]; activity?: TwinActivity }) {
  const stats: { Icon: LucideIcon; value: number; label: string }[] = activity ? [
    { Icon: Eye, value: activity.seen, label: 'điểm đã xem' },
    { Icon: Vote, value: activity.votes, label: 'lần bầu chọn' },
    ...(activity.questions === undefined ? [] : [{ Icon: MessageSquare, value: activity.questions, label: 'câu hỏi AI' }]),
  ] : []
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
      {stats.length > 0 && <ul className="st-tw__mine" aria-label="Hoạt động của bạn">
        {stats.map(({ Icon, value, label }) => <li key={label} title={`${value} ${label}`}>
          <Icon size={14} aria-hidden="true" /><b>{value}</b><span>{label}</span>
        </li>)}
      </ul>}
    </section>
  )
}
