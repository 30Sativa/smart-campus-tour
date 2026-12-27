import { useCallback, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { notify } from '../../components/ui/toast-store'
import { tourKeys } from '../tours/hooks'
import { isStaleRobotMapAssignment } from './robot-text'
import { errorText } from '../../api/error-text'
import type { PhysicalRobotOption, RobotCredentialView } from '../robots/api/robots'
import { robotKeys } from '../robots/hooks'
import { mapKeys } from '../maps/hooks'
import { useNotifiedMutation } from '../../components/ui/use-notified-mutation'
import { type InitialPoseSource, type RobotCredentialSecret, type ReleaseRobotInspectionInput, type SetRobotDispatchInput, robotAdminApi } from './api/robot-admin'
import { technicalKeys } from './technical-keys'

/** The robot's MiniPC key status; the key panel invalidates this same key after issue, rotate or revoke. */
export function useRobotCredential(robotCode: string, enabled = true) {
  return useQuery({ queryKey: technicalKeys.robotCredential(robotCode), queryFn: () => robotAdminApi.getRobotCredential(robotCode), enabled })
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
    queryClient.invalidateQueries({ queryKey: technicalKeys.robotCredential(robotCode) }),
    // The deployment-check picker uses this same physical-robot query.
    queryClient.invalidateQueries({ queryKey: robotKeys.all }),
  ])
  const change = async (operation: 'issue' | 'rotate' | 'revoke', current: RobotCredentialView, reason = '') => {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      const input = { requestId: crypto.randomUUID(), expectedConfigVersion: current.configVersion }
      if (operation === 'revoke') {
        await robotAdminApi.revokeRobotCredential(robotCode, { ...input, reason })
      } else {
        setSecret(operation === 'issue'
          ? await robotAdminApi.issueRobotCredential(robotCode, input)
          : await robotAdminApi.rotateRobotCredential(robotCode, input))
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
  return useQuery({ queryKey: [...robotKeys.all, 'affected-tours', robotId, mapVersionId ?? ''], queryFn: () => robotAdminApi.listRobotAffectedTours(robotId, mapVersionId), enabled })
}

export const useRegisterPhysicalRobot = () => useNotifiedMutation(robotAdminApi.registerPhysicalRobot, robotKeys.all, (_input, robot) => ({
  title: `Đã đăng ký ${robot.robotCode}`,
  detail: 'Đăng ký tạo danh tính robot trong hệ thống. Thiết lập kết nối ROS2 được thực hiện riêng.',
}))

/**
 * The name shows wherever a robot is listed: the Technical pages, the Staff overview's Robot card (same list key),
 * the Staff robot page and the Tour forms, so all of them reload.
 */
export const useRenamePhysicalRobot = () => useNotifiedMutation(robotAdminApi.renamePhysicalRobot, robotKeys.all, (_input, robot) => ({
  title: `Đã đổi tên ${robot.robotCode}`,
  detail: `Tên mới: ${robot.displayName}. Mã robot không đổi.`,
}), [technicalKeys.dashboard, technicalKeys.robotDiagnostics, ['staff', 'physical-robots'], tourKeys.all])

export const useDeactivateRobot = () => useNotifiedMutation(robotAdminApi.deactivateRobot, robotKeys.all, (_input, result) => ({
    title: `Đã ngừng sử dụng ${result.robotCode}`,
  detail: 'Khóa kết nối đã bị thu hồi và bản đồ đã được gỡ gán.',
}))

export const useActivateRobot = () => useNotifiedMutation(robotAdminApi.activateRobot, robotKeys.all, (_input, result) => ({
  title: `Đã kích hoạt lại ${result.robotCode}`,
  detail: 'Cần cấp khóa mới và gán lại bản đồ trước khi dùng robot.',
}))

export const useReleaseRobotInspection = () => useNotifiedMutation(
  (input: ReleaseRobotInspectionInput & { robotCode: string }) => robotAdminApi.releaseRobotInspection(input),
  robotKeys.all, input => ({
    title: `Đã trả ${input.robotCode} về sử dụng`,
    detail: 'Robot không còn bị giữ và có thể được xếp cho Tour mới.',
  }))

export const useSetRobotDispatch = () => useNotifiedMutation(
  (input: SetRobotDispatchInput & { robotCode: string }) => robotAdminApi.setRobotDispatch(input),
  robotKeys.all, input => input.enabled
    ? { title: `Đã cho phép điều phối ${input.robotCode}`, detail: 'Tour bắt đầu trên web giờ có thể gửi lệnh cho robot khi backend bật FleetCommands.' }
    : { title: `Đã tắt điều phối ${input.robotCode}`, detail: 'Tour mới không gửi lệnh cho robot nữa. Lệnh đang chạy không bị dừng.' })

export function useAssignRobotMap() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; requestId: string; expectedConfigVersion: number; mapVersionId: string }) => robotAdminApi.assignRobotMap(id, input),
    // The toast is left to the caller: what it says depends on whether the robot is online to load the map now.
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: robotKeys.all }), client.invalidateQueries({ queryKey: mapKeys.all })])
    },
  })
}

/** The freshest cached row of one robot across every robot list, read once (e.g. right after a save refetched them). */
export function useCachedPhysicalRobot() {
  const client = useQueryClient()
  return (id: string): PhysicalRobotOption | undefined => client.getQueryCache()
    .findAll({ queryKey: robotKeys.all })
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
    client.refetchQueries({ queryKey: robotKeys.all }),
    client.refetchQueries({ queryKey: mapKeys.all }),
  ])
}

export function useReloadRobotMap() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id }: { id: string; robotCode: string }) => robotAdminApi.reloadRobotMap(id),
    onSuccess: async (_result, input) => {
      notify({ title: `Đã xếp lệnh nạp lại bản đồ cho ${input.robotCode}`, detail: 'Chờ robot tải gói và nạp lại điều hướng.' })
      await client.invalidateQueries({ queryKey: robotKeys.all })
    },
  })
}

export function useClearRobotMap() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; requestId: string; expectedConfigVersion: number }) => robotAdminApi.clearRobotMap(id, input),
    // ADR-0104: a stale configuration version means someone else changed the robot; load its current state.
    onError: async error => {
      if (isStaleRobotMapAssignment(error)) await client.invalidateQueries({ queryKey: robotKeys.all })
    },
    onSuccess: async result => {
      notify({ title: `Đã gỡ gán bản đồ khỏi ${result.robotCode}` })
      await Promise.all([
        client.invalidateQueries({ queryKey: robotKeys.all }),
        client.invalidateQueries({ queryKey: mapKeys.all }),
        client.invalidateQueries({ queryKey: technicalKeys.dashboard }),
      ])
    },
  })
}

export function useSetRobotNav() {
  const client = useQueryClient()
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: robotKeys.all }),
    client.invalidateQueries({ queryKey: technicalKeys.poiCheckRuns }),
    client.invalidateQueries({ queryKey: technicalKeys.dashboard }),
  ])
  return useMutation({
    mutationFn: ({ id, active }: { id: string; robotCode: string; active: boolean }) => robotAdminApi.setRobotNav(id, active),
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
  return useCallback(() => client.invalidateQueries({ queryKey: robotKeys.all }), [client])
}

export function useSetRobotInitialPose() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, x, y, yawDeg, source }: { id: string; robotCode: string; x: number; y: number; yawDeg: number; source?: InitialPoseSource }) =>
      robotAdminApi.setRobotInitialPose(id, source ? { x, y, yawDeg, source } : { x, y, yawDeg }),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: robotKeys.all }),
    ]),
  })
}
