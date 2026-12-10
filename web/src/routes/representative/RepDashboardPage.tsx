import { useRepRegistrations, useRepTours } from '../../features/representative/representative-hooks'
import { RepPage, ErrorState, PageSkeleton } from '../../features/representative/components/RepUi'
import { tourImages } from '../../features/representative/tour-image'
import { RepAgendaCard, RepHero, RepOpenTours, RepOverviewHeader, RepTodoCard } from '../../features/representative/components/DashboardParts'
import { isClosedRegistration, readRepError } from '../../features/representative/rep-format'
import { nextUpcomingRegistration, useUpcomingRepRegistrations } from '../../features/representative/upcoming-registrations'
import { groupRecentActivity } from '../../features/representative/recent-activity'
import { overviewTodos, recentlyEnded, upcomingAgenda } from '../../features/representative/overview'

/**
 * Representative home: what needs the Representative now, the school's visit agenda, the next visit with its
 * progress, and Tours still open for registration. Every list comes from an owner-scoped query; the complete active
 * list feeds the to-dos, agenda and next visit, the recent list only the "ended" part of the agenda.
 */
export default function RepDashboardPage() {
  const tours = useRepTours({ size: 3, sort: 'scheduledStartAt' })
  const registrations = useRepRegistrations({ size: 5, sort: '-updatedAt' })
  const pending = useRepRegistrations({ state: 'SUBMITTED', size: 1 })
  const upcoming = useUpcomingRepRegistrations()
  const error = tours.error ?? registrations.error ?? pending.error
  if (error) return <RepPage><ErrorState title="Không tải được tổng quan" message={readRepError(error).message}
    onRetry={() => { void tours.refetch(); void registrations.refetch(); void pending.refetch() }} /></RepPage>
  if (!tours.data || !registrations.data || !pending.data) return <PageSkeleton />

  const images = tourImages(tours.data.data)
  const active = upcoming.isSuccess ? upcoming.data : null
  const upcomingError = upcoming.error ? readRepError(upcoming.error).message : undefined
  const retryUpcoming = () => void upcoming.refetch()
  const next = active ? nextUpcomingRegistration(active) : null
  const registeredTourIds = active
    ? new Set(active.filter(r => (r.state === 'SUBMITTED' || r.state === 'APPROVED') && !isClosedRegistration(r)).map(r => r.tourId))
    : null

  return <RepPage>
    <RepOverviewHeader />
    <div className="rep-home">
      <div className="rep-home-main">
        <RepTodoCard todos={active ? overviewTodos(active) : null} pendingCount={pending.data.pagination.totalItems}
          loading={upcoming.isPending} error={upcomingError} />
        <RepAgendaCard upcoming={active ? upcomingAgenda(active) : null} ended={groupRecentActivity(recentlyEnded(registrations.data.data))}
          hasRegistrations={registrations.data.pagination.totalItems > 0} loading={upcoming.isPending} error={upcomingError} onRetry={retryUpcoming} />
      </div>
      <div className="rep-home-aside">
        <RepHero next={next} image={next ? images.get(next.tourId) : undefined} loading={upcoming.isPending} error={upcomingError} onRetry={retryUpcoming} />
        <RepOpenTours tours={tours.data.data} total={tours.data.pagination.totalItems} images={images} registeredTourIds={registeredTourIds} />
      </div>
    </div>
  </RepPage>
}
