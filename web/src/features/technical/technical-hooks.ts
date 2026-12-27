import { useCallback, useMemo, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { notify, type ToastInput } from '../../components/ui/toast-store'
import { versionedRoutesApi } from '../administration/routes/versioned-api'
import { tourKeys } from '../administration/tours/hooks'
import { technicalApi, type InitialPoseSource, type MapAreaRestoreResult, type MapVersionItem, type PhysicalRobotOption, type RobotCredentialSecret, type RobotCredentialView, type ReleaseRobotInspectionInput, type SetRobotDispatchInput } from './api/technical'
import { routeRobotTestApi, type RouteRobotTestRunStatus, type RouteRobotTestRunView } from './api/technical'
import { diagnosticsApi } from './api/diagnostics-api'
import { mappingSessionsApi, type MappingSessionView } from './api/mapping-sessions'
import { duplicateAreaNames, mapShortLabel } from './poi-labels'
import { isStaleRobotMapAssignment } from './technical-format'
import { errorText } from '../../api/error-text'

const keys = {
  maps: ['technical', 'maps'] as const,
  physicalRobots: ['technical', 'physical-robots'] as const,
  poiProposals: ['technical', 'poi-proposals'] as const,
  poiCheckRuns: ['technical', 'poi-check-runs'] as const,
  routeTests: ['technical', 'route-tests'] as const,
}

export function useMapVersions() {
  return useQuery({ queryKey: keys.maps, queryFn: technicalApi.listMaps })
}

/** Map Management: active and retired versions together, each with its status (ADR-0041). */
export function useAllMapVersions() {
  return useQuery({ queryKey: [...keys.maps, 'all'], queryFn: technicalApi.listAllMaps })
}

/** Routes, robots, waiting items and Tours that retiring this version would touch or be blocked by. */
export function useMapRetirementImpact(mapVersionId: string | undefined) {
  return useQuery({
    queryKey: [...keys.maps, 'retirement-impact', mapVersionId],
    queryFn: () => technicalApi.getMapRetirementImpact(mapVersionId!),
    enabled: Boolean(mapVersionId),
  })
}

export function useMapAreas(enabled = true) {
  return useQuery({ queryKey: ['technical', 'map-areas'], queryFn: technicalApi.listMapAreas, enabled })
}

/**
 * Area names that more than one area uses; only those print their area key beside the name. Every map version names
 * its area too, so the versions (and any `extra` the caller already holds) count alongside the area list.
 */
export function useDuplicateAreaNames(extra?: MapVersionItem[]) {
  const areas = useMapAreas()
  const maps = useAllMapVersions()
  return useMemo(() => duplicateAreaNames([
    ...(areas.data ?? []).map(area => ({ areaKey: area.areaKey, name: area.displayName })),
    ...[...(maps.data ?? []), ...(extra ?? [])].map(item => ({ areaKey: item.map.areaKey, name: item.map.areaName })),
  ]), [areas.data, maps.data, extra])
}

/** `mapLabel` with the shared-name check: pass a map version, get "{area} · v{n}" (with the area key when the name is shared). */
export function useMapLabel(extra?: MapVersionItem[]) {
  const duplicates = useDuplicateAreaNames(extra)
  return useMemo(() => (map: { areaName: string; areaKey: string; versionNumber: number }) => mapShortLabel(map, duplicates), [duplicates])
}

/**
 * "{area} · v{n}" of a map version by its MapKey, for summaries that carry only the key (dashboard robots, the last
 * deployment check); null while the version is unknown, so the caller falls back to the key.
 */
export function useMapLabelByKey() {
  const maps = useAllMapVersions()
  const duplicates = useDuplicateAreaNames()
  return useMemo(() => {
    const byKey = new Map((maps.data ?? []).map(item => [item.map.mapKey, item.map]))
    return (mapKey: string | null | undefined) => {
      const map = mapKey ? byKey.get(mapKey) : undefined
      return map ? mapShortLabel(map, duplicates) : null
    }
  }, [maps.data, duplicates])
}

/** "{area} · v{n}" of a map version by id, with the area key when the name is shared; null while the version is unknown. */
export function useMapShortLabel() {
  const maps = useAllMapVersions()
  const duplicates = useDuplicateAreaNames()
  return useMemo(() => {
    const byId = new Map((maps.data ?? []).map(item => [item.map.id, item.map]))
    return (mapVersionId: string | null | undefined) => {
      const map = mapVersionId ? byId.get(mapVersionId) : undefined
      return map ? mapShortLabel(map, duplicates) : null
    }
  }, [maps.data, duplicates])
}

export function usePhysicalRobots(enabled = true, refetchInterval: number | false = false) {
  return useQuery({ queryKey: keys.physicalRobots, queryFn: technicalApi.listPhysicalRobots, enabled, refetchInterval })
}

/** The robot page only; every picker uses usePhysicalRobots, which leaves deactivated robots out. */
export function useAllPhysicalRobots(refetchInterval: number | false = false) {
  return useQuery({ queryKey: [...keys.physicalRobots, 'all'], queryFn: technicalApi.listAllPhysicalRobots, refetchInterval })
}

/** The robot's MiniPC key status; the key panel invalidates this same key after issue, rotate or revoke. */
export function useRobotCredential(robotCode: string, enabled = true) {
  return useQuery({ queryKey: ['technical', 'robot-credential', robotCode], queryFn: () => technicalApi.getRobotCredential(robotCode), enabled })
}

/**
 * Issue, rotate or revoke a robot's MiniPC key. A new key comes back once and stays in this hook's state only, never in
 * the query cache, so it is gone when its owner unmounts or calls `clear`.
 */
export function useRobotCredentialChange(robotCode: string) {
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [secret, setSecret] = useState<RobotCredentialSecret | null>(null)
  const refreshRobotViews = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['technical', 'robot-credential', robotCode] }),
    // The deployment-check picker uses this same physical-robot query.
    queryClient.invalidateQueries({ queryKey: keys.physicalRobots }),
  ])
  const change = async (operation: 'issue' | 'rotate' | 'revoke', current: RobotCredentialView, reason = '') => {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      const input = { requestId: crypto.randomUUID(), expectedConfigVersion: current.configVersion }
      if (operation === 'revoke') {
        await technicalApi.revokeRobotCredential(robotCode, { ...input, reason })
      } else {
        setSecret(operation === 'issue'
          ? await technicalApi.issueRobotCredential(robotCode, input)
          : await technicalApi.rotateRobotCredential(robotCode, input))
      }
      await refreshRobotViews()
    } catch (cause) {
      setError(errorText(cause))
      await refreshRobotViews()
    } finally { setPending(false) }
  }
  return { pending, error, secret, change, clear: () => setSecret(null) }
}

export function useRobotAffectedTours(robotId: string, mapVersionId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: [...keys.physicalRobots, 'affected-tours', robotId, mapVersionId ?? ''], queryFn: () => technicalApi.listRobotAffectedTours(robotId, mapVersionId), enabled })
}

export function usePoiProposals() {
  return useQuery({ queryKey: keys.poiProposals, queryFn: () => technicalApi.listPoiProposals() })
}

/**
 * The POIs whose current revision is on one map. The unfiltered list only returns the 100 most recently
 * updated POIs, so a check about one map asks the server for that map instead. Idle until a map id is given.
 */
export function useMapPoiProposals(mapVersionId: string | null | undefined) {
  return useQuery({ queryKey: [...keys.poiProposals, 'map', mapVersionId ?? ''], queryFn: () => technicalApi.listPoiProposals(mapVersionId!), enabled: Boolean(mapVersionId) })
}

export function usePoiVerificationQueue() {
  return useQuery({ queryKey: [...keys.poiProposals, 'verification-queue'], queryFn: () => technicalApi.listPoiVerificationQueue() })
}

export function usePoiHistory(proposalId: string) {
  return useQuery({ queryKey: [...keys.poiProposals, 'history', proposalId], queryFn: () => technicalApi.getPoiHistory(proposalId) })
}

export function usePoiCheckRuns(poiRevisionId: string | undefined) {
  return useQuery({
    queryKey: [...keys.poiCheckRuns, poiRevisionId ?? ''],
    queryFn: () => technicalApi.listPoiCheckRuns(poiRevisionId!),
    enabled: Boolean(poiRevisionId),
  })
}

/** Every narration version of one POI, newest first (ADR-0060). */
export function usePoiNarrations(proposalId: string | undefined) {
  return useQuery({ queryKey: [...keys.poiProposals, 'narrations', proposalId], queryFn: () => technicalApi.listPoiNarrations(proposalId!), enabled: Boolean(proposalId) })
}

/**
 * A narration write changes the POI's narration summary as well as its version list. Both live under the POI
 * proposal keys; the detail page reads its proposal under a key of its own. Refusals are refreshed too: a stale
 * version or a self-approval means the page shows data that no longer holds.
 */
function useNarrationMutation<T, R>(run: (input: T) => Promise<R>, done: (input: T) => ToastInput) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: keys.poiProposals }),
    ...poiDetailKeys.map(queryKey => client.invalidateQueries({ queryKey })),
  ])
  return useMutation({
    mutationFn: run,
    onSuccess: (_result, input) => { notify(done(input)); return refresh() },
    onError: () => refresh(),
  })
}

export const useSavePoiNarrationDraft = () => useNarrationMutation(technicalApi.savePoiNarrationDraft, input => ({
  title: input.expectedRowVersion ? 'Đã lưu bản đang soạn' : 'Đã tạo bản đang soạn',
  detail: 'Bản đang soạn cần một Staff khác duyệt trước khi dùng cho tuyến.',
}))
export const useApprovePoiNarration = () => useNarrationMutation(technicalApi.approvePoiNarration, () => ({
  title: 'Đã duyệt thuyết minh', detail: 'Tuyến lưu từ bây giờ dùng bản này. Tuyến và Tour đã có giữ nội dung cũ.',
}))
export const useDiscardPoiNarration = () => useNarrationMutation(technicalApi.discardPoiNarration, () => ({
  tone: 'info', title: 'Đã bỏ bản đang soạn', detail: 'Bản đã duyệt (nếu có) vẫn được dùng.',
}))

export function useRouteTestQueue() {
  return useQuery({ queryKey: [...keys.routeTests, 'queue'], queryFn: technicalApi.listRouteTestQueue })
}

/** Routes whose PASS was measured the old way and cannot be scheduled until a new run is recorded (ADR-0048). */
export function useRouteRerunQueue() {
  return useQuery({ queryKey: [...keys.routeTests, 'rerun'], queryFn: technicalApi.listRouteRerunQueue })
}

/** Current revisions, the only place recorded route results can be listed from. */
export function useSubmittedRoutes() {
  return useQuery({ queryKey: [...keys.routeTests, 'routes'], queryFn: () => versionedRoutesApi.list() })
}

export function useRouteRevision(routeId: string, revisionId: string) {
  return useQuery({ queryKey: [...keys.routeTests, 'detail', revisionId], queryFn: () => versionedRoutesApi.get(routeId, revisionId) })
}

/** The save before the one being tested, to show what changed; nothing is read until its id is known. */
export function usePreviousRevision(routeId: string, revisionId: string | undefined) {
  return useQuery({ queryKey: [...keys.routeTests, 'detail', revisionId], queryFn: () => versionedRoutesApi.get(routeId, revisionId), enabled: Boolean(revisionId) })
}

export function useRouteTestParticipants() {
  return useQuery({ queryKey: [...keys.routeTests, 'participants'], queryFn: technicalApi.listRouteTestParticipants })
}

/**
 * The POI page reads its proposal and its Lịch sử tab (versions, checks, narration) under keys of their own, so every
 * POI write refreshes them as well; otherwise the tab keeps the old list until a reload.
 */
const poiDetailKeys = [['technical', 'poi-proposal'], ['technical', 'poi-history']] as const

/** Every technical record ends with a notification saying what was written; refusals stay on the form. */
function useTechnicalMutation<T, R>(run: (input: T) => Promise<R>, invalidate: readonly unknown[], done: (input: T, result: R) => ToastInput,
  alsoInvalidate: readonly (readonly unknown[])[] = []) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: (result, input) => {
      notify(done(input, result))
      return Promise.all([invalidate, ...alsoInvalidate].map(queryKey => client.invalidateQueries({ queryKey })))
    },
  })
}

export function useUploadMap() {
  const duplicates = useDuplicateAreaNames()
  return useTechnicalMutation(technicalApi.uploadMap, keys.maps, (input, map) => {
    if (map?.replacedVersionNumber != null && map?.reassignedRobotCode) {
      return {
        tone: 'info',
        title: `v${map.versionNumber} đã thay v${map.replacedVersionNumber} (chưa kiểm). ${map.reassignedRobotCode} đang nạp v${map.versionNumber}.`,
      }
    }
    return {
      title: `Đã lưu ${map ? mapShortLabel(map, duplicates) : input.package.name}`,
      detail: 'Đã lưu phiên bản bản đồ (chưa kiểm triển khai). Gán cho robot và kiểm triển khai trước khi dùng.',
    }
  }, [['technical', 'map-areas'], keys.physicalRobots])
}

/** ADR-0100: the version's 3D model and its fit; the Student view draws it from the next read. */
export function useSaveMapVersionModel() {
  return useTechnicalMutation(technicalApi.saveMapVersionModel, keys.maps, () => ({
    title: 'Đã lưu mô hình 3D',
    detail: 'Bản đồ 3D của các tour chạy trên phiên bản này dùng mô hình và cách khớp vừa lưu.',
  }))
}

export function useRemoveMapVersionModel() {
  return useTechnicalMutation(technicalApi.removeMapVersionModel, keys.maps, (_input, result) => ({
    title: result.removed ? 'Đã gỡ mô hình 3D' : 'Phiên bản này không còn mô hình 3D',
    detail: 'Bản đồ 3D của phiên bản này trở lại như trước khi tải mô hình lên.',
  }))
}

/** Nothing is deleted: the version leaves every picker and keeps its history (ADR-0041). */
export function useRetireMap() {
  const duplicates = useDuplicateAreaNames()
  return useTechnicalMutation(technicalApi.retireMap, keys.maps, (_input, map) => ({
    title: `Đã ngừng sử dụng ${mapShortLabel(map, duplicates)}`,
    detail: 'POI, tuyến và kết quả kiểm tra trên phiên bản này vẫn được giữ.',
  }))
}

export function useReopenMap() {
  const duplicates = useDuplicateAreaNames()
  return useTechnicalMutation(technicalApi.reopenMap, keys.maps, (_input, map) => ({
    title: `Đã khôi phục ${mapShortLabel(map, duplicates)}`,
    detail: 'Phiên bản này lại dùng được cho việc mới.',
  }), [['technical', 'map-areas'], ['technical', 'dashboard']])
}

/** ADR-0097: every version of the area still in use stops at once; nothing is deleted. */
export const useRetireMapArea = () => useTechnicalMutation(technicalApi.retireMapArea, keys.maps, (area, result) => ({
  title: `Đã ngừng sử dụng khu vực ${area.displayName}`,
  detail: result.retiredVersionCount > 0
    ? `${result.retiredVersionCount} phiên bản đã ngừng. Khôi phục ở tab Ngừng sử dụng.`
    : 'Khu vực không còn phiên bản nào đang dùng.',
}), [['technical', 'map-areas'], ['technical', 'dashboard']])

export function formatMapAreaRestoreSummary(result: MapAreaRestoreResult): string {
  if (result.summary?.trim()) return result.summary.trim()
  const opened = result.restoredVersions?.length
    ? result.restoredVersions
    : result.restoredVersion ? [result.restoredVersion] : []
  const skipped = result.skippedVersions ?? []
  const openedText = opened.length ? opened.map(item => `v${item.versionNumber}`).join(', ') : null
  const skippedText = skipped.length ? skipped.map(item => `v${item.versionNumber} (${item.reason})`).join(', ') : null
  if (openedText && skippedText) return `đã mở: ${openedText}; bỏ qua: ${skippedText}`
  if (openedText) return `đã mở: ${openedText}`
  if (skippedText) return `đã mở: không có; bỏ qua: ${skippedText}`
  return 'Khu vực không có phiên bản nào đang ngừng.'
}

export const useRestoreMapArea = () => useTechnicalMutation(technicalApi.restoreMapArea, keys.maps, (area, result) => {
  const restoredCount = result.restoredVersions?.length ?? (result.restoredVersion ? 1 : 0)
  const skippedCount = result.skippedVersions?.length ?? 0
  return {
    title: restoredCount === 0 && skippedCount > 0
      ? `Chưa mở lại được phiên bản nào của ${area.displayName}`
      : `Đã khôi phục khu vực ${area.displayName}`,
    detail: formatMapAreaRestoreSummary(result),
  }
}, [['technical', 'map-areas'], ['technical', 'dashboard']])

export const useDeleteMapArea = () => useTechnicalMutation(technicalApi.deleteMapArea, keys.maps, (area, result) => ({
  title: `Đã xóa khu vực ${area.displayName}`,
  detail: `Đã xóa ${result.deletedVersionCount} phiên bản cùng tệp bản đồ của khu vực.`,
}), [['technical', 'map-areas'], ['technical', 'dashboard']])

/** Staff remove a never-passed POI from the list; its history stays on the server (ADR-0051). */
export const useDiscardPoiProposal = () => useTechnicalMutation(technicalApi.discardPoiProposal, keys.poiProposals, input => ({
  title: `Đã xoá ${input.revision.name} khỏi danh sách`,
  detail: 'Lịch sử chỉnh sửa và kiểm chứng của điểm này vẫn được lưu.',
}), poiDetailKeys)

/** ADR-0102: Staff delete a POI no route uses, for good, with its checks and narration. */
export const useDeletePoiProposal = () => useTechnicalMutation(technicalApi.deletePoiProposal, keys.poiProposals, input => ({
  title: `Đã xóa ${input.revision.name}`,
  detail: 'Đã xóa POI cùng lịch sử kiểm tra và thuyết minh của nó.',
}), poiDetailKeys)

export const useRetirePoiProposal = () => useTechnicalMutation(technicalApi.retirePoiProposal, keys.poiProposals, input => ({
  title: `Đã ngưng dùng ${input.revision.name}`,
  detail: 'Tuyến và Tour đã lưu không đổi. Tuyến mới không chọn được điểm này.',
}), poiDetailKeys)

export const useReactivatePoiProposal = () => useTechnicalMutation(technicalApi.reactivatePoiProposal, keys.poiProposals, input => ({
  title: `Đã dùng lại ${input.revision.name}`,
}), poiDetailKeys)

/** Preview changes nothing on the server, so it neither invalidates data nor notifies. */
export function usePreviewPoiImport() {
  return useMutation({ mutationFn: technicalApi.previewPoiImport })
}

export const useImportPoiFiles = () => useTechnicalMutation(technicalApi.importPoiFiles, keys.poiProposals, (_input, result) => ({
  title: `Đã nhập ${result.files.length} tệp POI`,
  detail: 'Staff cần bổ sung tên và thuyết minh cho POI mới.',
}))

/** A check changes the robot's readiness as well as the map's, so both lists reload. */
export const useRecordDeployment = () => useTechnicalMutation(technicalApi.recordDeployment, keys.maps, (input, check) => check?.passed
  ? { title: `Đã ghi kiểm tra triển khai trên ${input.robotCode}: đạt`, detail: 'Robot đã sẵn sàng trên bản đồ này.' }
  : { tone: 'info', title: `Đã ghi kiểm tra triển khai trên ${input.robotCode}: không đạt`, detail: 'Robot chưa sẵn sàng trên bản đồ này cho tới khi kiểm tra lại đạt.' },
[keys.physicalRobots])

export const useRegisterPhysicalRobot = () => useTechnicalMutation(technicalApi.registerPhysicalRobot, keys.physicalRobots, (_input, robot) => ({
  title: `Đã đăng ký ${robot.robotCode}`,
  detail: 'Đăng ký tạo danh tính robot trong hệ thống. Thiết lập kết nối ROS2 được thực hiện riêng.',
}))

/**
 * The name shows wherever a robot is listed: the Technical pages, the Staff overview's Robot card (same list key),
 * the Staff robot page and the Tour forms, so all of them reload.
 */
export const useRenamePhysicalRobot = () => useTechnicalMutation(technicalApi.renamePhysicalRobot, keys.physicalRobots, (_input, robot) => ({
  title: `Đã đổi tên ${robot.robotCode}`,
  detail: `Tên mới: ${robot.displayName}. Mã robot không đổi.`,
}), [['technical', 'dashboard'], ['technical', 'robot-diagnostics'], ['staff', 'physical-robots'], tourKeys.all])

export const useDeactivateRobot = () => useTechnicalMutation(technicalApi.deactivateRobot, keys.physicalRobots, (_input, result) => ({
    title: `Đã ngừng sử dụng ${result.robotCode}`,
  detail: 'Khóa kết nối đã bị thu hồi và bản đồ đã được gỡ gán.',
}))

export const useActivateRobot = () => useTechnicalMutation(technicalApi.activateRobot, keys.physicalRobots, (_input, result) => ({
  title: `Đã kích hoạt lại ${result.robotCode}`,
  detail: 'Cần cấp khóa mới và gán lại bản đồ trước khi dùng robot.',
}))

export const useReleaseRobotInspection = () => useTechnicalMutation(
  (input: ReleaseRobotInspectionInput & { robotCode: string }) => technicalApi.releaseRobotInspection(input),
  keys.physicalRobots, input => ({
    title: `Đã trả ${input.robotCode} về sử dụng`,
    detail: 'Robot không còn bị giữ và có thể được xếp cho Tour mới.',
  }))

export const useSetRobotDispatch = () => useTechnicalMutation(
  (input: SetRobotDispatchInput & { robotCode: string }) => technicalApi.setRobotDispatch(input),
  keys.physicalRobots, input => input.enabled
    ? { title: `Đã cho phép điều phối ${input.robotCode}`, detail: 'Tour bắt đầu trên web giờ có thể gửi lệnh cho robot khi backend bật FleetCommands.' }
    : { title: `Đã tắt điều phối ${input.robotCode}`, detail: 'Tour mới không gửi lệnh cho robot nữa. Lệnh đang chạy không bị dừng.' })

export function useAssignRobotMap() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; requestId: string; expectedConfigVersion: number; mapVersionId: string }) => technicalApi.assignRobotMap(id, input),
    // The toast is left to the caller: what it says depends on whether the robot is online to load the map now.
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: keys.physicalRobots }), client.invalidateQueries({ queryKey: keys.maps })])
    },
  })
}

/** The freshest cached row of one robot across every robot list, read once (e.g. right after a save refetched them). */
export function useCachedPhysicalRobot() {
  const client = useQueryClient()
  return (id: string): PhysicalRobotOption | undefined => client.getQueryCache()
    .findAll({ queryKey: keys.physicalRobots })
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .map(query => (Array.isArray(query.state.data) ? (query.state.data as PhysicalRobotOption[]).find(robot => robot.id === id) : undefined))
    .find(Boolean)
}

/**
 * After a map assignment was refused as stale (the robot row changed while the dialog was open, e.g. the MiniPC connected
 * with a new key): re-read the robots and maps so the dialog holds the new row version. It never re-sends the save.
 */
export function useRefetchRobotMapData() {
  const client = useQueryClient()
  return () => Promise.all([
    client.refetchQueries({ queryKey: keys.physicalRobots }),
    client.refetchQueries({ queryKey: keys.maps }),
  ])
}

export function useReloadRobotMap() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id }: { id: string; robotCode: string }) => technicalApi.reloadRobotMap(id),
    onSuccess: async (_result, input) => {
      notify({ title: `Đã xếp lệnh nạp lại bản đồ cho ${input.robotCode}`, detail: 'Chờ robot tải gói và nạp lại điều hướng.' })
      await client.invalidateQueries({ queryKey: keys.physicalRobots })
    },
  })
}

export function useClearRobotMap() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; requestId: string; expectedConfigVersion: number }) => technicalApi.clearRobotMap(id, input),
    // ADR-0104: a stale configuration version means someone else changed the robot; load its current state.
    onError: async error => {
      if (isStaleRobotMapAssignment(error)) await client.invalidateQueries({ queryKey: keys.physicalRobots })
    },
    onSuccess: async result => {
      notify({ title: `Đã gỡ gán bản đồ khỏi ${result.robotCode}` })
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.physicalRobots }),
        client.invalidateQueries({ queryKey: keys.maps }),
        client.invalidateQueries({ queryKey: ['technical', 'dashboard'] }),
      ])
    },
  })
}

export const useVerifyPoi = () => useTechnicalMutation(technicalApi.verifyPoi, keys.poiProposals, (input) => input.resultCode === 'PASS'
  ? { title: 'Đã ghi POI đạt', detail: `Kiểm chứng cùng robot ${input.robotCode}, gắn với phiên bản POI ${input.revisionNumber}.` }
  : { tone: 'info', title: 'Đã ghi POI không đạt', detail: 'Staff cần chỉnh POI rồi gửi lại để kiểm chứng.' })

export function useSetRobotNav() {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: keys.physicalRobots }),
    client.invalidateQueries({ queryKey: keys.poiCheckRuns }),
    client.invalidateQueries({ queryKey: ['technical', 'dashboard'] }),
  ])
  return useMutation({
    mutationFn: ({ id, active }: { id: string; robotCode: string; active: boolean }) => technicalApi.setRobotNav(id, active),
    onSuccess: (_result, input) => {
      notify(input.active
        ? { title: `Đã gửi lệnh bật dẫn đường cho ${input.robotCode}` }
        : { tone: 'info', title: `Đã gửi lệnh tắt dẫn đường cho ${input.robotCode}` })
      return refresh()
    },
    onError: () => refresh(),
  })
}

export function useRefreshPhysicalRobots() {
  const client = useQueryClient()
  return useCallback(() => client.invalidateQueries({ queryKey: keys.physicalRobots }), [client])
}

export function useSetRobotInitialPose() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, x, y, yawDeg, source }: { id: string; robotCode: string; x: number; y: number; yawDeg: number; source?: InitialPoseSource }) =>
      technicalApi.setRobotInitialPose(id, source ? { x, y, yawDeg, source } : { x, y, yawDeg }),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: keys.physicalRobots }),
    ]),
  })
}

export function useStartPoiCheckRun(poiRevisionId: string) {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: [...keys.poiCheckRuns, poiRevisionId] }),
    client.invalidateQueries({ queryKey: keys.physicalRobots }),
    client.invalidateQueries({ queryKey: ['technical', 'dashboard'] }),
  ])
  return useMutation({
    mutationFn: () => technicalApi.startPoiCheckRun(poiRevisionId),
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
    client.invalidateQueries({ queryKey: [...keys.poiCheckRuns, poiRevisionId] }),
    client.invalidateQueries({ queryKey: keys.poiProposals }),
    ...poiDetailKeys.map(queryKey => client.invalidateQueries({ queryKey })),
    client.invalidateQueries({ queryKey: keys.physicalRobots }),
    client.invalidateQueries({ queryKey: ['technical', 'dashboard'] }),
  ])
  return useMutation({
    mutationFn: ({ runId, confirmed, note, photoUrl }: { runId: string; confirmed: boolean; note: string | null; photoUrl: string | null }) =>
      technicalApi.confirmPoiCheckRunCamera(runId, { confirmed, note, photoUrl }),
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
    client.invalidateQueries({ queryKey: [...keys.poiCheckRuns, poiRevisionId] }),
    client.invalidateQueries({ queryKey: keys.physicalRobots }),
    client.invalidateQueries({ queryKey: ['technical', 'dashboard'] }),
  ])
  return useMutation({
    mutationFn: (runId: string) => technicalApi.cancelPoiCheckRun(runId),
    onSuccess: () => {
      notify({ tone: 'info', title: 'Đã hủy lần chạy kiểm chứng' })
      return refresh()
    },
    onError: () => refresh(),
  })
}

/** The bell (and the menu badges) re-read the Dashboard on their own; the Dashboard page polls faster while it is open. */
export const TECHNICAL_BELL_POLL_MS = 60_000

/**
 * Fleet overview and one robot's diagnostics. Both read the backend's latest in-memory snapshots, so they
 * poll; freshness is judged by the server (`syncFresh`, `diagnosticsFresh`), never by the browser clock.
 */
export function useTechnicalDashboard(refetchInterval: number | false) {
  return useQuery({ queryKey: ['technical', 'dashboard'], queryFn: diagnosticsApi.getDashboard, refetchInterval })
}

export function useRobotDiagnostics(robotCode: string, refetchInterval: number | false) {
  return useQuery({ queryKey: ['technical', 'robot-diagnostics', robotCode], queryFn: () => diagnosticsApi.getRobotDiagnostics(robotCode), enabled: Boolean(robotCode), refetchInterval })
}

/** Every mapping-session query starts with `all`; the technical hub invalidates it on MappingSessionUpdated. */
export const mappingKeys = {
  all: ['technical', 'mapping-sessions'] as const,
  detail: (id: string) => ['technical', 'mapping-sessions', 'detail', id] as const,
  list: (active: boolean) => ['technical', 'mapping-sessions', 'list', active ? 'active' : 'recent'] as const,
  /** The hub's MappingPreview invalidates this prefix (at most once a second). */
  preview: (id: string) => ['technical', 'mapping-preview', id] as const,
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
      return Promise.all([mappingKeys.all, keys.physicalRobots, ['technical', 'map-areas'], ['technical', 'dashboard']]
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

/** ADR-0092: the edited package becomes the next version of the same area. */
export function useUploadEditedMapPackage() {
  const duplicates = useDuplicateAreaNames()
  return useTechnicalMutation(technicalApi.uploadEditedMapPackage, keys.maps, (_input, map) => ({
    title: `Đã lưu ${mapShortLabel(map, duplicates)}`,
    detail: 'Bản chỉnh thành phiên bản mới của cùng khu vực; chưa nạp lên robot.',
  }))
}

/* ── Route test by robot (schema v1.34). Separate block so parallel POI work can append beside it. ── */

const routeTestRunKeys = {
  revision: (routeRevisionId: string) => ['technical', 'route-test-runs', 'revision', routeRevisionId] as const,
  run: (runId: string) => ['technical', 'route-test-runs', 'run', runId] as const,
  legs: (routeRevisionId: string) => ['technical', 'route-test-runs', 'legs', routeRevisionId] as const,
}
const ROUTE_TEST_RUN_POLL_MS = 3_000

/** The robot is still on the run: waiting for it to take the command, or driving. */
export const isOpenRouteTestRun = (status: RouteRobotTestRunStatus) => status === 'Queued' || status === 'Running'

/** Whether a robot run can start on this revision (and why not), the robot that would drive it, and its runs, newest first. */
export function useRouteRobotTestRuns(routeRevisionId: string) {
  return useQuery({ queryKey: routeTestRunKeys.revision(routeRevisionId), queryFn: () => routeRobotTestApi.getRouteRobotTestRuns(routeRevisionId) })
}

/** How often each leg of the revision was driven on its map, by route tests and Tours, and how often within the threshold. */
export function useRouteLegEvidence(routeRevisionId: string) {
  return useQuery({ queryKey: routeTestRunKeys.legs(routeRevisionId), queryFn: () => routeRobotTestApi.getRouteLegEvidence(routeRevisionId) })
}

/** Everything a run can move: the revision's runs and legs, the route lists and details (PASS), the robots (busy) and the dashboard. */
function useRouteTestRunRefresh() {
  const client = useQueryClient()
  return (routeRevisionId: string) => Promise.all([
    routeTestRunKeys.revision(routeRevisionId), routeTestRunKeys.legs(routeRevisionId), keys.routeTests, keys.physicalRobots, ['technical', 'dashboard'],
  ].map(queryKey => client.invalidateQueries({ queryKey })))
}

/**
 * One run, read every 3 s while the robot is on it; nothing is read for a run that already ended. When a read finds the
 * run just ended, the revision's list (canStart, the route's PASS) is re-read once, even if the hub signal is lost.
 */
export function useRouteRobotTestRun(run: Pick<RouteRobotTestRunView, 'id' | 'status'> | null) {
  const client = useQueryClient()
  const refresh = useRouteTestRunRefresh()
  const runId = run?.id ?? ''
  return useQuery({
    queryKey: routeTestRunKeys.run(runId),
    queryFn: async () => {
      const before = client.getQueryData<RouteRobotTestRunView>(routeTestRunKeys.run(runId))
      const next = await routeRobotTestApi.getRouteRobotTestRun(runId)
      if (!isOpenRouteTestRun(next.status) && (!before || isOpenRouteTestRun(before.status))) void refresh(next.routeRevisionId)
      return next
    },
    enabled: Boolean(run && isOpenRouteTestRun(run.status)),
    refetchInterval: query => {
      const status = query.state.data?.status
      return status && !isOpenRouteTestRun(status) ? false : ROUTE_TEST_RUN_POLL_MS
    },
  })
}

/** Refusals (409) are shown by the caller beside the button; the list is re-read so its blocker matches the refusal. */
export function useStartRouteRobotTestRun(routeRevisionId: string) {
  const client = useQueryClient()
  const refresh = useRouteTestRunRefresh()
  return useMutation({
    mutationFn: () => routeRobotTestApi.startRouteRobotTestRun(routeRevisionId),
    onSuccess: run => {
      client.setQueryData(routeTestRunKeys.run(run.id), run)
      notify({ title: 'Đã gửi lệnh chạy thử tuyến', detail: 'Robot đi hết các điểm theo thứ tự của tuyến. Theo dõi từng chặng ngay tại đây.' })
      return refresh(routeRevisionId)
    },
    onError: () => refresh(routeRevisionId),
  })
}

export function useCancelRouteRobotTestRun(routeRevisionId: string) {
  const client = useQueryClient()
  const refresh = useRouteTestRunRefresh()
  return useMutation({
    mutationFn: (runId: string) => routeRobotTestApi.cancelRouteRobotTestRun(runId),
    onSuccess: run => {
      client.setQueryData(routeTestRunKeys.run(run.id), run)
      notify({ tone: 'info', title: 'Đã hủy lần chạy thử tuyến', detail: 'Robot bỏ lệnh chạy thử đang chạy. Có thể chạy lại khi sẵn sàng.' })
      return refresh(routeRevisionId)
    },
    onError: () => refresh(routeRevisionId),
  })
}

/** ADR-0102: Technical returns a revision still waiting for its run to Staff, with a reason of at least 10 characters. */
export function useReturnRouteToStaff(routeRevisionId: string) {
  const client = useQueryClient()
  const refresh = useRouteTestRunRefresh()
  return useMutation({
    mutationFn: (reason: string) => versionedRoutesApi.returnToStaff(routeRevisionId, reason),
    onSuccess: route => {
      notify({ title: `Đã trả lại tuyến ${route.name} cho Staff`, detail: 'Staff sửa tuyến rồi gửi phiên bản mới để chạy thử.' })
      return Promise.all([refresh(routeRevisionId), client.invalidateQueries({ queryKey: ['versioned-routes'] })])
    },
  })
}
