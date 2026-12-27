import { useRegistrationSummaries, useStaffEmailChanges } from './hooks'
import type { ReviewSummary, StaffEmailChange } from './types'

export type EmailChangeQueueItem = { request: StaffEmailChange; summary: ReviewSummary | undefined }

/**
 * Pending email-change requests for the "Chờ duyệt" queue, so Staff see them without opening each approved
 * registration. The page's search, Tour and date filters apply once the registration's summary is known; while a
 * filter is on, a request whose summary has not loaded yet stays hidden instead of showing as a false match.
 */
export function useEmailChangeQueue({ search, tourId, from, to, newestFirst }: {
  search: string; tourId: string; from?: string; to?: string; newestFirst: boolean
}) {
  const query = useStaffEmailChanges()
  const requests = query.data ?? []
  const summaries = useRegistrationSummaries([...new Set(requests.map(request => request.registrationId))])
  const needle = search.trim().toLocaleLowerCase('vi')
  const filtering = Boolean(needle || tourId || from || to)
  const items: EmailChangeQueueItem[] = requests.map(request => ({ request, summary: summaries.get(request.registrationId) }))
    .filter(({ request, summary }) => {
      if (!filtering) return true
      if (!summary) return false
      if (tourId && summary.tourId !== tourId) return false
      const start = new Date(summary.tourScheduledStartAt).getTime()
      if (from && start < new Date(from).getTime()) return false
      if (to && start >= new Date(to).getTime()) return false
      return !needle || [summary.groupName, summary.schoolName, summary.representativeName, summary.tourName, request.currentEmail, request.proposedEmail]
        .some(text => text.toLocaleLowerCase('vi').includes(needle))
    })
    .sort((a, b) => newestFirst ? b.request.createdAt.localeCompare(a.request.createdAt) : a.request.createdAt.localeCompare(b.request.createdAt))
  return { items, total: requests.length, isError: query.isError, refetch: query.refetch }
}

