import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '../../../stores/auth-store'
import { invitationsApi } from './api'

/** Every pending ADR-0086 request for the Staff work queue; polled like the email-change queue. */
export function useStaffReissueRequests() {
  const owner = useAuthStore(s => s.user?.userId)
  return useQuery({ queryKey: ['invitation-reissue-requests', owner ?? ''], queryFn: ({ signal }) => invitationsApi.pendingReissueRequests(signal),
    enabled: Boolean(owner), refetchInterval: 15000, retry: false })
}
