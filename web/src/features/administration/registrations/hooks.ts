import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '../../../stores/auth-store'
import { registrationsApi as api } from './api/registrations'
import type { EmailChangeDecisionInput, ReviewFilters, ReviewInput, ReviewSummary } from './types'

const ownerKey = (id: string) => ['admin-registration-review', id] as const
export function useRegistrationReviews(filters: ReviewFilters, enabled = true) {
  const owner = useAuthStore(s => s.user?.userId)
  return useQuery({ queryKey: [...ownerKey(owner ?? ''), 'list', filters], queryFn: ({ signal }) => api.list(filters, signal),
    enabled: enabled && Boolean(owner), refetchInterval: 15000, retry: false })
}
/**
 * Live SUBMITTED total for navigation. Null while unknown or failed: never a mock or guessed number.
 * `fetch: false` only reads what the navigation already loaded, without a request of its own.
 */
export function usePendingReviewCount({ fetch = true }: { fetch?: boolean } = {}) {
  const query = useRegistrationReviews({ state: 'SUBMITTED', page: 1, size: 1 }, fetch)
  return query.isSuccess ? query.data.pagination.totalItems : null
}
export function useRegistrationReview(id: string) {
  const owner = useAuthStore(s => s.user?.userId)
  // The reviewer decides on the snapshot they opened. Focus/reconnect cannot replace it.
  return useQuery({ queryKey: [...ownerKey(owner ?? ''), 'detail', id], queryFn: async ({ signal }) => (await api.get(id, signal)).data,
    enabled: Boolean(owner && id), retry: false, staleTime: Infinity, refetchOnMount: 'always', refetchOnWindowFocus: false, refetchOnReconnect: false })
}
export function useReviewDecision() {
  const owner = useAuthStore(s => s.user?.userId)
  const client = useQueryClient()
  return useMutation({ mutationFn: ({ registrationId, rowId, decision, input }: { registrationId: string; rowId: string; decision: 'accept' | 'reject'; input: ReviewInput }) => api.reviewRow(registrationId, rowId, decision, input),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: [...ownerKey(owner ?? ''), 'list'] }),
      client.invalidateQueries({ queryKey: ['representative'] }),
    ]) })
}
/** Every PENDING email-change request; the API has no per-registration filter for Staff. */
export function useStaffEmailChanges() {
  const owner = useAuthStore(s => s.user?.userId)
  return useQuery({ queryKey: [...ownerKey(owner ?? ''), 'email-changes'], queryFn: async ({ signal }) => (await api.pendingEmailChanges(signal)).data ?? [],
    enabled: Boolean(owner), refetchInterval: 15000, retry: false })
}
/**
 * The summary (group, school, Tour, Representative) of each registration named by a pending email change, for the
 * "Chờ duyệt" queue: the email-change API carries only the registration ID. Its own key, so the drawer's snapshot is untouched.
 */
export function useRegistrationSummaries(ids: string[]) {
  const owner = useAuthStore(s => s.user?.userId)
  return useQueries({ queries: ids.map(id => ({ queryKey: [...ownerKey(owner ?? ''), 'summary', id],
    queryFn: async ({ signal }: { signal: AbortSignal }) => (await api.get(id, signal)).data?.summary ?? null,
    enabled: Boolean(owner), staleTime: 60_000, retry: false })),
    combine: results => new Map(ids.flatMap((id, i) => results[i]?.data ? [[id, results[i].data as ReviewSummary] as const] : [])) })
}
export function useEmailChangeDecision() {
  const owner = useAuthStore(s => s.user?.userId)
  const client = useQueryClient()
  return useMutation({ mutationFn: ({ id, decision, input }: { id: string; decision: 'accept' | 'reject'; input: EmailChangeDecisionInput }) => api.reviewEmailChange(id, decision, input),
    // Also after a refusal: a 409 means the list on screen no longer matches the server.
    onSettled: () => Promise.all([
      client.invalidateQueries({ queryKey: [...ownerKey(owner ?? ''), 'email-changes'] }),
      client.invalidateQueries({ queryKey: ['representative'] }),
    ]) })
}
