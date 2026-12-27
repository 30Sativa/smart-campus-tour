import type { MiniPcSetup } from './MiniPcSetupScript'
import { runningTourText, setupText } from './technical-format'
import type { PhysicalRobotConnectionStatus, PhysicalRobotOption, RobotCredentialView, RobotReadinessNextStep } from '../robots/api/robots'
import type { MapVersionItem } from '../maps/api/maps'

export const connectionTone: Record<PhysicalRobotConnectionStatus, 'ok' | 'warn' | 'danger'> = {
  UNCONFIRMED: 'warn', CONNECTED: 'ok', DISCONNECTED: 'danger', AWAITING_DATA: 'warn', WRONG_MAP: 'warn',
}

export const holdingTourEnded = (robot: PhysicalRobotOption) =>
  !robot.currentTourId || robot.currentTourState === 'COMPLETED' || robot.currentTourState === 'CANCELLED'

/**
 * Held means waiting for an on-site release (ADR-0043 D13): flagged by End Early or Reconcile, or still claimed by a
 * Tour that has ended. Start also claims the robot, so a robot in a Tour that is still going is busy, not held.
 */
export const isHeld = (robot: PhysicalRobotOption) =>
  robot.needsInspection || (Boolean(robot.currentTourId) && holdingTourEnded(robot))

export const isBusy = (robot: PhysicalRobotOption) => Boolean(robot.currentTourId) && !isHeld(robot)
export const isReady = (robot: PhysicalRobotOption) => robot.readiness?.state === 'READY'

/**
 * The server's condition for refusing a map, activation or key change (round 6): the Tour holding the robot is RUNNING.
 * Unlike isBusy it stays true for a robot also waiting for inspection, as after a Reconcile until End Early.
 */
export const runsTour = (robot: PhysicalRobotOption) => robot.currentTourState === 'RUNNING'

/**
 * Round 5 (W2): the server refuses a map change, deactivation and a new key while the robot runs a Tour; the line under
 * each refused button says so. Null when the robot is not running a Tour.
 */
export const runningTourLine = (robot: PhysicalRobotOption) =>
  runsTour(robot) ? runningTourText.blocked(robot.currentTourName) : null

// Where the key and map dialogs sit in the setup dialog, said at their top so the setup keeps its place.
export const SETUP_STEP = { identity: 'Bước 2/5', map: 'Bước 4/5' } as const
export const SETUP_REFRESH_MS = 5000
/** The robot's dot after an initial pose was sent from the deployment check. */
export const POSE_WAIT_REFRESH_MS = 1000

/** The assigned map's ZIP and its SHA256, lowercase as the robot reports it. */
const packageOf = (map: MapVersionItem['map'] | undefined) =>
  ({ packageFileName: map?.packageFileName ?? null, packageSha256: map?.packageSha256.toLowerCase() ?? null })

/** The assigned map as the MiniPC needs it; null without a map. */
export const miniPcSetupOf = (robot: PhysicalRobotOption, maps: MapVersionItem[] | undefined): MiniPcSetup | null =>
  robot.assignedMapVersionId && robot.assignedMapKey && robot.assignedFrameId
    ? { mapKey: robot.assignedMapKey, frameId: robot.assignedFrameId, mapVersionId: robot.assignedMapVersionId,
      ...packageOf(maps?.find(item => item.map.id === robot.assignedMapVersionId)?.map) }
    : null

export type NextStep = 'key' | 'map' | 'scanning' | 'connect' | 'minipc' | 'deploy' | 'release' | null

const serverStep: Record<RobotReadinessNextStep, Exclude<NextStep, null>> = {
  ASSIGN_MAP: 'map', CONFIRM_CONNECTION: 'connect', CONFIGURE_MINIPC: 'minipc', DEPLOYMENT_CHECK: 'deploy',
}

/**
 * The MiniPC key as the setup reads it. `checking` is the first load: the MiniPC step is neither done nor next until it
 * is known, so the checklist does not jump to it and back (1.5). `unknown` is a failed load.
 */
export type KeyStatus = 'active' | 'missing' | 'checking' | 'unknown'

export const keyStatusOf = (credential: { data?: RobotCredentialView; isPending: boolean }): KeyStatus =>
  credential.data ? (credential.data.status === 'ACTIVE' ? 'active' : 'missing') : credential.isPending ? 'checking' : 'unknown'

/**
 * The one thing to do next. Identity and connection come first: issuing a key, running robot fleet setup and the first
 * connection need no map (ADR-0092). While the key is still loading, nothing is next so the checklist does not jump to
 * map and back (1.5). Once connected (or the key failed to load), an unassigned robot goes to the Map step (matching the
 * server's ASSIGN_MAP), or waits for its scan; otherwise follow the server's `readiness.nextStep`, then the release.
 */
export function nextStepOf(robot: PhysicalRobotOption, key: KeyStatus): NextStep {
  if (robot.deactivatedAt) return null
  if (key === 'missing') return 'key'
  if (key === 'checking') return null
  if (key === 'active' && !robot.firstAcceptedSyncAt) return 'connect'
  if (!robot.assignedMapVersionId) return robot.activeMappingSession ? 'scanning' : 'map'
  const step = robot.readiness?.nextStep
  if (step && serverStep[step]) return serverStep[step]
  if (isHeld(robot)) return 'release'
  return null
}

/**
 * The title of the step to do (1.1), for every step: the list's "Sẵn sàng" cell and the top of the setup dialog say it
 * first. Null when nothing is next: a ready robot, a deactivated one, or while the key is still being checked.
 */
export const mainLineOf = (next: NextStep, mapText: string | null): string | null =>
  next === null ? null : next === 'deploy' ? setupText.mainLine.deploy(mapText) : setupText.mainLine[next]
