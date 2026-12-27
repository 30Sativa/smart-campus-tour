import { apiClient } from '../../../api/client'
import type { RouteScheduledTour } from '../../tour-routes/versioned-api'
import type { ApiResponse } from '../../../api/contracts/shared'

export const poiToursApi = {
  /** SCHEDULED and READY Tours whose route stops at this POI, for the "Ngưng dùng" dialog. Same shape as a route's list. */
  poiScheduledTours: (proposalId: string) =>
    apiClient<ApiResponse<RouteScheduledTour[]>>(`/api/staff/poi-proposals/${proposalId}/scheduled-tours`).then(response => response.data ?? []),
}
