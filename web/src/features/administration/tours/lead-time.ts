import { campusDay } from '../../../components/ui/campus-time'
import type { TourShift } from './types'

/**
 * A Tour on a shift is created at least this long before its Tour start (docs/lich-tour-theo-ca.md §3). The server's
 * `TourSchedule.LeadTime` (backend/src/SmartCampus.Application/Features/Tours/Scheduling/TourSchedule.cs) is the rule and still
 * refuses a closer shift with TOUR_LEAD_TIME_TOO_SHORT; the web only uses this to stop offering what it would refuse.
 */
export const TOUR_LEAD_TIME_HOURS = 72
export const TOUR_LEAD_TIME_MS = TOUR_LEAD_TIME_HOURS * 3600_000
export const LEAD_TIME_HINT = `Cần đặt trước ít nhất ${TOUR_LEAD_TIME_HOURS} giờ`

/** The campus day the lead time ends on: earlier days have no shift left, later days have all of theirs. */
export const leadTimeBoundaryDay = (now: number) => campusDay(new Date(now + TOUR_LEAD_TIME_MS))

const nextDay = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

/**
 * The first campus day a new Tour on a shift can take: the boundary day while one of its shifts still starts at least
 * the lead time from now, otherwise the day after. Until the boundary day's shifts are known it stays the boundary day,
 * so a day that may still have a shift is never closed by a slow read.
 */
export function firstBookableDay(now: number, boundaryShifts: readonly Pick<TourShift, 'tourStartsAt'>[] | undefined): string {
  const boundary = leadTimeBoundaryDay(now)
  if (!boundaryShifts) return boundary
  return boundaryShifts.some(shift => new Date(shift.tourStartsAt).getTime() - now >= TOUR_LEAD_TIME_MS) ? boundary : nextDay(boundary)
}
