import type { RegistrationState, TourState } from '../api/types'
import { formatShortDate } from '../rep-format'

type StepStatus = 'done' | 'current' | 'todo' | 'stopped'
type Step = { label: string; detail?: string; status: StepStatus }

/**
 * Sent, review and visit day as a three-step progress line, without inferring attendance. Dates are optional:
 * a step prints one only when the server sent it.
 */
export function RegistrationTrack({ state, tourState, submittedAt, reviewedAt, scheduledStartAt }: {
  state: RegistrationState; tourState: TourState; submittedAt?: string | null; reviewedAt?: string | null; scheduledStartAt?: string | null
}) {
  const date = (value?: string | null) => value ? formatShortDate(value) : undefined
  const sent: Step = { label: 'Đã gửi', detail: date(submittedAt), status: 'done' }
  const review: Step = state === 'APPROVED' ? { label: 'Có dòng đã duyệt', detail: date(reviewedAt), status: 'done' }
    : state === 'REJECTED' ? { label: 'Bị từ chối', detail: date(reviewedAt), status: 'stopped' }
    : state === 'CANCELLED' ? { label: 'Đã hủy', status: 'stopped' }
    : { label: 'Chờ duyệt', detail: 'Đại học FPT đang xét', status: 'current' }
  const visit: Step = tourState === 'CANCELLED' ? { label: 'Buổi đã hủy', status: 'stopped' }
    : tourState === 'COMPLETED' ? { label: 'Buổi đã hoàn thành', detail: date(scheduledStartAt), status: 'done' }
    : tourState === 'RUNNING' ? { label: 'Buổi đang diễn ra', status: 'current' }
    : { label: 'Ngày tham quan', detail: date(scheduledStartAt), status: review.status === 'done' ? 'current' : 'todo' }
  return <ol className="rep-track" aria-label="Tiến trình đăng ký">
    {[sent, review, visit].map(step => <li key={step.label} className={`rep-track-step rep-track-step--${step.status}`} aria-current={step.status === 'current' ? 'step' : undefined}>
      <b>{step.label}</b>{step.detail && <span className="num">{step.detail}</span>}
    </li>)}
  </ol>
}
