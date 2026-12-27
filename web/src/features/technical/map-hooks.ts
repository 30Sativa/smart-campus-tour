import { useQuery } from '@tanstack/react-query'
import { mapShortLabel } from '../maps/map-labels'
import { robotKeys } from '../robots/hooks'
import { mapKeys, useDuplicateAreaNames } from '../maps/hooks'
import { useNotifiedMutation } from '../../components/ui/use-notified-mutation'
import { type MapAreaRestoreResult, mapAdminApi } from './api/map-admin'
import { technicalKeys } from './technical-keys'

/** Routes, robots, waiting items and Tours that retiring this version would touch or be blocked by. */
export function useMapRetirementImpact(mapVersionId: string | undefined) {
  return useQuery({
    queryKey: [...mapKeys.all, 'retirement-impact', mapVersionId],
    queryFn: () => mapAdminApi.getMapRetirementImpact(mapVersionId!),
    enabled: Boolean(mapVersionId),
  })
}

export function useUploadMap() {
  const duplicates = useDuplicateAreaNames()
  return useNotifiedMutation(mapAdminApi.uploadMap, mapKeys.all, (input, map) => {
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
  }, [mapKeys.areas, robotKeys.all])
}

/** ADR-0100: the version's 3D model and its fit; the Student view draws it from the next read. */
export function useSaveMapVersionModel() {
  return useNotifiedMutation(mapAdminApi.saveMapVersionModel, mapKeys.all, () => ({
    title: 'Đã lưu mô hình 3D',
    detail: 'Bản đồ 3D của các tour chạy trên phiên bản này dùng mô hình và cách khớp vừa lưu.',
  }))
}

export function useRemoveMapVersionModel() {
  return useNotifiedMutation(mapAdminApi.removeMapVersionModel, mapKeys.all, (_input, result) => ({
    title: result.removed ? 'Đã gỡ mô hình 3D' : 'Phiên bản này không còn mô hình 3D',
    detail: 'Bản đồ 3D của phiên bản này trở lại như trước khi tải mô hình lên.',
  }))
}

/** Nothing is deleted: the version leaves every picker and keeps its history (ADR-0041). */
export function useRetireMap() {
  const duplicates = useDuplicateAreaNames()
  return useNotifiedMutation(mapAdminApi.retireMap, mapKeys.all, (_input, map) => ({
    title: `Đã ngừng sử dụng ${mapShortLabel(map, duplicates)}`,
    detail: 'POI, tuyến và kết quả kiểm tra trên phiên bản này vẫn được giữ.',
  }))
}

export function useReopenMap() {
  const duplicates = useDuplicateAreaNames()
  return useNotifiedMutation(mapAdminApi.reopenMap, mapKeys.all, (_input, map) => ({
    title: `Đã khôi phục ${mapShortLabel(map, duplicates)}`,
    detail: 'Phiên bản này lại dùng được cho việc mới.',
  }), [mapKeys.areas, technicalKeys.dashboard])
}

/** ADR-0097: every version of the area still in use stops at once; nothing is deleted. */
export const useRetireMapArea = () => useNotifiedMutation(mapAdminApi.retireMapArea, mapKeys.all, (area, result) => ({
  title: `Đã ngừng sử dụng khu vực ${area.displayName}`,
  detail: result.retiredVersionCount > 0
    ? `${result.retiredVersionCount} phiên bản đã ngừng. Khôi phục ở tab Ngừng sử dụng.`
    : 'Khu vực không còn phiên bản nào đang dùng.',
}), [mapKeys.areas, technicalKeys.dashboard])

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

export const useRestoreMapArea = () => useNotifiedMutation(mapAdminApi.restoreMapArea, mapKeys.all, (area, result) => {
  const restoredCount = result.restoredVersions?.length ?? (result.restoredVersion ? 1 : 0)
  const skippedCount = result.skippedVersions?.length ?? 0
  return {
    title: restoredCount === 0 && skippedCount > 0
      ? `Chưa mở lại được phiên bản nào của ${area.displayName}`
      : `Đã khôi phục khu vực ${area.displayName}`,
    detail: formatMapAreaRestoreSummary(result),
  }
}, [mapKeys.areas, technicalKeys.dashboard])

export const useDeleteMapArea = () => useNotifiedMutation(mapAdminApi.deleteMapArea, mapKeys.all, (area, result) => ({
  title: `Đã xóa khu vực ${area.displayName}`,
  detail: `Đã xóa ${result.deletedVersionCount} phiên bản cùng tệp bản đồ của khu vực.`,
}), [mapKeys.areas, technicalKeys.dashboard])

/** A check changes the robot's readiness as well as the map's, so both lists reload. */
export const useRecordDeployment = () => useNotifiedMutation(mapAdminApi.recordDeployment, mapKeys.all, (input, check) => check?.passed
  ? { title: `Đã ghi kiểm tra triển khai trên ${input.robotCode}: đạt`, detail: 'Robot đã sẵn sàng trên bản đồ này.' }
  : { tone: 'info', title: `Đã ghi kiểm tra triển khai trên ${input.robotCode}: không đạt`, detail: 'Robot chưa sẵn sàng trên bản đồ này cho tới khi kiểm tra lại đạt.' },
[robotKeys.all])

/** ADR-0092: the edited package becomes the next version of the same area. */
export function useUploadEditedMapPackage() {
  const duplicates = useDuplicateAreaNames()
  return useNotifiedMutation(mapAdminApi.uploadEditedMapPackage, mapKeys.all, (_input, map) => ({
    title: `Đã lưu ${mapShortLabel(map, duplicates)}`,
    detail: 'Bản chỉnh thành phiên bản mới của cùng khu vực; chưa nạp lên robot.',
  }))
}
