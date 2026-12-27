import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { notify } from '../../components/ui/toast-store'
import { robotKeys } from '../robots/hooks'
import { useNotifiedMutation } from '../../components/ui/use-notified-mutation'
import { poiKeys, poiDetailKeys } from '../pois/hooks'
import { poiChecksApi } from './api/poi-checks'
import { poiImportsApi } from './api/poi-imports'
import { technicalKeys } from './technical-keys'

export function usePoiVerificationQueue() {
  return useQuery({ queryKey: [...poiKeys.all, 'verification-queue'], queryFn: () => poiChecksApi.listPoiVerificationQueue() })
}

export function usePoiCheckRuns(poiRevisionId: string | undefined) {
  return useQuery({
    queryKey: [...technicalKeys.poiCheckRuns, poiRevisionId ?? ''],
    queryFn: () => poiChecksApi.listPoiCheckRuns(poiRevisionId!),
    enabled: Boolean(poiRevisionId),
  })
}

/** Preview changes nothing on the server, so it neither invalidates data nor notifies. */
export function usePreviewPoiImport() {
  return useMutation({ mutationFn: poiImportsApi.previewPoiImport })
}

export const useImportPoiFiles = () => useNotifiedMutation(poiImportsApi.importPoiFiles, poiKeys.all, (_input, result) => ({
  title: `Đã nhập ${result.files.length} tệp POI`,
  detail: 'Staff cần bổ sung tên và thuyết minh cho POI mới.',
}))

export const useVerifyPoi = () => useNotifiedMutation(poiChecksApi.verifyPoi, poiKeys.all, (input) => input.resultCode === 'PASS'
  ? { title: 'Đã ghi POI đạt', detail: `Kiểm chứng cùng robot ${input.robotCode}, gắn với phiên bản POI ${input.revisionNumber}.` }
  : { tone: 'info', title: 'Đã ghi POI không đạt', detail: 'Staff cần chỉnh POI rồi gửi lại để kiểm chứng.' })

export function useStartPoiCheckRun(poiRevisionId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: [...technicalKeys.poiCheckRuns, poiRevisionId] }),
    client.invalidateQueries({ queryKey: robotKeys.all }),
    client.invalidateQueries({ queryKey: technicalKeys.dashboard }),
  ])
  return useMutation({
    mutationFn: () => poiChecksApi.startPoiCheckRun(poiRevisionId),
    onSuccess: () => {
      notify({ title: 'Đã gửi lệnh chạy tới điểm', detail: 'Theo dõi trạng thái robot ngay tại đây.' })
      return refresh()
    },
    onError: () => refresh(),
  })
}

export function useConfirmPoiCheckRunCamera(poiRevisionId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: [...technicalKeys.poiCheckRuns, poiRevisionId] }),
    client.invalidateQueries({ queryKey: poiKeys.all }),
    ...poiDetailKeys.map(queryKey => client.invalidateQueries({ queryKey })),
    client.invalidateQueries({ queryKey: robotKeys.all }),
    client.invalidateQueries({ queryKey: technicalKeys.dashboard }),
  ])
  return useMutation({
    mutationFn: ({ runId, confirmed, note, photoUrl }: { runId: string; confirmed: boolean; note: string | null; photoUrl: string | null }) =>
      poiChecksApi.confirmPoiCheckRunCamera(runId, { confirmed, note, photoUrl }),
    onSuccess: (_result, input) => {
      notify(input.confirmed
        ? { title: 'Đã xác nhận POI đạt' }
        : { tone: 'info', title: 'Đã ghi nhận POI không đạt' })
      return refresh()
    },
    onError: () => refresh(),
  })
}

export function useCancelPoiCheckRun(poiRevisionId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: [...technicalKeys.poiCheckRuns, poiRevisionId] }),
    client.invalidateQueries({ queryKey: robotKeys.all }),
    client.invalidateQueries({ queryKey: technicalKeys.dashboard }),
  ])
  return useMutation({
    mutationFn: (runId: string) => poiChecksApi.cancelPoiCheckRun(runId),
    onSuccess: () => {
      notify({ tone: 'info', title: 'Đã hủy lần chạy kiểm chứng' })
      return refresh()
    },
    onError: () => refresh(),
  })
}
