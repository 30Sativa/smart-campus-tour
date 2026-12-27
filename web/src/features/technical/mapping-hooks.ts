import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { notify, type ToastInput } from '../../components/ui/toast-store'
import { mappingSessionsApi, type MappingSessionView } from './api/mapping-sessions'
import { robotKeys } from '../robots/hooks'
import { mapKeys } from '../maps/hooks'
import { technicalKeys } from './technical-keys'

/** Every mapping-session query starts with `all`; the technical hub invalidates it on MappingSessionUpdated. */
export const mappingKeys = {
  all: technicalKeys.mappingSessions,
  detail: (id: string) => [...technicalKeys.mappingSessions, 'detail', id] as const,
  list: (active: boolean) => [...technicalKeys.mappingSessions, 'list', active ? 'active' : 'recent'] as const,
  /** The hub's MappingPreview invalidates this prefix (at most once a second). */
  preview: (id: string) => [...technicalKeys.mappingPreviews, id] as const,
}

/** RUNNING or SAVING: the robot still holds the session, so its screen keeps polling. */
export const isOpenMappingSession = (session: Pick<MappingSessionView, 'state'>) => session.state === 'RUNNING' || session.state === 'SAVING'
/** The hub may miss a change; an open session is also re-read on this period. */
export const MAPPING_SESSION_POLL_MS = 3000

export function useMappingSession(id: string) {
  return useQuery({
    queryKey: mappingKeys.detail(id),
    queryFn: () => mappingSessionsApi.get(id),
    enabled: Boolean(id),
    refetchInterval: query => query.state.data && isOpenMappingSession(query.state.data) ? MAPPING_SESSION_POLL_MS : false,
  })
}

/** `active`: the open sessions only; otherwise the newest 20 of any state. */
export function useMappingSessions(active: boolean, refetchInterval: number | false = false) {
  return useQuery({ queryKey: mappingKeys.list(active), queryFn: () => mappingSessionsApi.list(active), refetchInterval })
}

/**
 * The newest frame of the map being built. The session's `lastPreviewAt` is part of the key, so the polled session
 * also brings a new frame when the hub is down; gcTime 0 drops each old frame once a newer one is shown.
 */
export function useMappingPreview(session: Pick<MappingSessionView, 'id' | 'lastPreviewAt'> | undefined) {
  return useQuery({
    queryKey: [...mappingKeys.preview(session?.id ?? ''), session?.lastPreviewAt ?? ''],
    queryFn: () => mappingSessionsApi.preview(session!.id),
    enabled: Boolean(session),
    gcTime: 0,
    placeholderData: keepPreviousData,
  })
}

function useMappingMutation<T>(run: (input: T) => Promise<MappingSessionView>, done: (session: MappingSessionView) => ToastInput) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: session => {
      client.setQueryData(mappingKeys.detail(session.id), session)
      notify(done(session))
      return Promise.all([mappingKeys.all, robotKeys.all, mapKeys.areas, technicalKeys.dashboard]
        .map(queryKey => client.invalidateQueries({ queryKey })))
    },
  })
}

export const useStartMappingSession = () => useMappingMutation(mappingSessionsApi.start, session => ({
  title: `Đã bắt đầu quét ${session.areaName}`,
  detail: `Lệnh đã xếp cho ${session.robotCode}. Lái robot bằng teleop trên MiniPC khi bản đồ bắt đầu hiện.`,
}))

export const useStopMappingSession = () => useMappingMutation(mappingSessionsApi.stop, session => ({
  title: `Đã gửi lệnh kết thúc quét ${session.areaName}`,
  detail: 'Robot lưu bản đồ rồi tải lên. Trang tự cập nhật khi xong.',
}))

export const useCancelMappingSession = () => useMappingMutation(mappingSessionsApi.cancel, session => ({
  tone: 'info',
  title: `Đã hủy phiên quét ${session.areaName}`,
  detail: 'Không tạo phiên bản bản đồ. Robot trở về trạng thái đã kết nối, chưa gán bản đồ.',
}))
