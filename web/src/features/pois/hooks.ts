import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { notify, type ToastInput } from '../../components/ui/toast-store'
import { useNotifiedMutation } from '../../components/ui/use-notified-mutation'
import { poisApi } from './api/pois'

export const poiKeys = {
  all: ['technical', 'poi-proposals'] as const,
  detail: (proposalId: string | null | undefined) => ['technical', 'poi-proposal', proposalId] as const,
  /** The Staff form and list. The Technical page reads the same history under `all` (`usePoiHistory`), so a list refresh re-reads it too. */
  history: (proposalId: string | null | undefined) => ['technical', 'poi-history', proposalId] as const,
}

export function usePoiProposals() {
  return useQuery({ queryKey: poiKeys.all, queryFn: () => poisApi.listPoiProposals() })
}

/**
 * The POIs whose current revision is on one map. The unfiltered list only returns the 100 most recently
 * updated POIs, so a check about one map asks the server for that map instead. Idle until a map id is given.
 */
export function useMapPoiProposals(mapVersionId: string | null | undefined) {
  return useQuery({ queryKey: [...poiKeys.all, 'map', mapVersionId ?? ''], queryFn: () => poisApi.listPoiProposals(mapVersionId!), enabled: Boolean(mapVersionId) })
}

export function usePoiHistory(proposalId: string) {
  return useQuery({ queryKey: [...poiKeys.all, 'history', proposalId], queryFn: () => poisApi.getPoiHistory(proposalId) })
}

/** Every narration version of one POI, newest first (ADR-0060). */
export function usePoiNarrations(proposalId: string | undefined) {
  return useQuery({ queryKey: [...poiKeys.all, 'narrations', proposalId], queryFn: () => poisApi.listPoiNarrations(proposalId!), enabled: Boolean(proposalId) })
}

/**
 * A narration write changes the POI's narration summary as well as its version list. Both live under the POI
 * proposal keys; the detail page reads its proposal under a key of its own. Refusals are refreshed too: a stale
 * version or a self-approval means the page shows data that no longer holds.
 */
function useNarrationMutation<T, R>(run: (input: T) => Promise<R>, done: (input: T) => ToastInput) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: poiKeys.all }),
    ...poiDetailKeys.map(queryKey => client.invalidateQueries({ queryKey })),
  ])
  return useMutation({
    mutationFn: run,
    onSuccess: (_result, input) => { notify(done(input)); return refresh() },
    onError: () => refresh(),
  })
}

export const useSavePoiNarrationDraft = () => useNarrationMutation(poisApi.savePoiNarrationDraft, input => ({
  title: input.expectedRowVersion ? 'Đã lưu bản đang soạn' : 'Đã tạo bản đang soạn',
  detail: 'Bản đang soạn cần một Staff khác duyệt trước khi dùng cho tuyến.',
}))
export const useApprovePoiNarration = () => useNarrationMutation(poisApi.approvePoiNarration, () => ({
  title: 'Đã duyệt thuyết minh', detail: 'Tuyến lưu từ bây giờ dùng bản này. Tuyến và Tour đã có giữ nội dung cũ.',
}))
export const useDiscardPoiNarration = () => useNarrationMutation(poisApi.discardPoiNarration, () => ({
  tone: 'info', title: 'Đã bỏ bản đang soạn', detail: 'Bản đã duyệt (nếu có) vẫn được dùng.',
}))

/**
 * The POI page reads its proposal and its Lịch sử tab (versions, checks, narration) under keys of their own, so every
 * POI write refreshes them as well; otherwise the tab keeps the old list until a reload.
 */
export const poiDetailKeys = [['technical', 'poi-proposal'], ['technical', 'poi-history']] as const

/** Staff remove a never-passed POI from the list; its history stays on the server (ADR-0051). */
export const useDiscardPoiProposal = () => useNotifiedMutation(poisApi.discardPoiProposal, poiKeys.all, input => ({
  title: `Đã xoá ${input.revision.name} khỏi danh sách`,
  detail: 'Lịch sử chỉnh sửa và kiểm chứng của điểm này vẫn được lưu.',
}), poiDetailKeys)

/** ADR-0102: Staff delete a POI no route uses, for good, with its checks and narration. */
export const useDeletePoiProposal = () => useNotifiedMutation(poisApi.deletePoiProposal, poiKeys.all, input => ({
  title: `Đã xóa ${input.revision.name}`,
  detail: 'Đã xóa POI cùng lịch sử kiểm tra và thuyết minh của nó.',
}), poiDetailKeys)

export const useRetirePoiProposal = () => useNotifiedMutation(poisApi.retirePoiProposal, poiKeys.all, input => ({
  title: `Đã ngưng dùng ${input.revision.name}`,
  detail: 'Tuyến và Tour đã lưu không đổi. Tuyến mới không chọn được điểm này.',
}), poiDetailKeys)

export const useReactivatePoiProposal = () => useNotifiedMutation(poisApi.reactivatePoiProposal, poiKeys.all, input => ({
  title: `Đã dùng lại ${input.revision.name}`,
}), poiDetailKeys)
