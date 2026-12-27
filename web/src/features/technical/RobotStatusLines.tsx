import { ReadinessBadge } from './ReadinessBadge'
import { isAwaitingMap } from './robot-readiness'
import { connectionTone, keyStatusOf, mainLineOf, nextStepOf } from './robot-setup-helpers'
import { techTable } from './tech-table'
import { bridgeVersionLine, hostMovedText, isHostMoved, wrongMapText, awaitingMapLabel } from './robot-text'
import { LiveDot } from './TechnicalUi'
import { ToneBadge } from '../../components/ui/ToneBadge'
import type { PhysicalRobotOption } from '../robots/api/robots'
import { connectionStatusLabel } from '../robots/robot-labels'
import { useRobotCredential } from './robot-hooks'

export function ConnectionBadge({ robot }: { robot: PhysicalRobotOption }) {
  if (isAwaitingMap(robot)) return <ToneBadge tone="info">{awaitingMapLabel}</ToneBadge>
  const status = robot.connectionStatus in connectionTone ? robot.connectionStatus : 'UNCONFIRMED'
  return <ToneBadge tone={connectionTone[status]}>{connectionStatusLabel(status)}</ToneBadge>
}

/** The connection in the list: a breathing dot while the robot reports, the state in words, red only when lost (calm when the MiniPC moved). */
export function ConnectionLine({ robot, allRobots }: { robot: PhysicalRobotOption; allRobots?: PhysicalRobotOption[] }) {
  if (isHostMoved(robot)) {
    return <span className="flex items-center gap-2 font-semibold text-[#475569]"><LiveDot live={false} />{hostMovedText(robot, allRobots)}</span>
  }
  // Unassigned, the robot sends no telemetry but still polls: waiting for a map, not lost (ADR-0090 AWAITING_MAP).
  if (isAwaitingMap(robot)) {
    return <span className="flex items-center gap-[7px] text-[#2d3748]"><LiveDot live />{awaitingMapLabel}</span>
  }
  const status = robot.connectionStatus in connectionTone ? robot.connectionStatus : 'UNCONFIRMED'
  return <span className={`flex items-center gap-[7px] ${connectionTone[status] === 'danger' ? 'text-[#b23e31]' : 'text-[#2d3748]'}`}><LiveDot live={status === 'CONNECTED'} />{connectionStatusLabel(status)}</span>
}

/** ADR-0096: which bridge the robot runs; the warning stands out because an outdated bridge silently ignores new commands. */
export function BridgeLine({ robot }: { robot: PhysicalRobotOption }) {
  const line = bridgeVersionLine(robot.bridge)
  if (!line) return null
  return <>
    <p className={`mt-0.5 font-mono ${techTable.sub}`}>{line.text}</p>
    {line.warning && <p role="status" className="mt-0.5 text-[11.5px] font-medium text-amber-800">{line.warning} Cập nhật bridge trên MiniPC.</p>}
    {line.note && <p className={`mt-0.5 ${techTable.sub}`}>{line.note}</p>}
  </>
}

/** WRONG_MAP: the robot is not silent, its reports name another map; said instead of "Mất kết nối". */
export function WrongMapLine({ robot, className }: { robot: PhysicalRobotOption; className?: string }) {
  if (robot.connectionStatus !== 'WRONG_MAP' || !robot.lastRejectedReport) return null
  return <p className={className ?? 'mt-0.5 text-[11.5px] text-amber-800'}>{wrongMapText(robot.lastRejectedReport, robot.assignedMapKey)}</p>
}

export function RunningTourLine({ text }: { text: string | null }) {
  return text ? <p role="status" className="text-[13px] text-amber-800">{text}</p> : null
}

/**
 * The list's "Sẵn sàng" cell: one chip, the map in it when the robot is ready, and the step to do as one grey line
 * under it (round 7, 1.1: the next step is read from the list, also on a touch screen). The server's reason is the
 * tooltip and is said again, in full, at the top of the setup dialog.
 */
export function RobotReadinessCell({ robot, mapText }: { robot: PhysicalRobotOption; mapText: string | null }) {
  const credential = useRobotCredential(robot.robotCode, !robot.deactivatedAt)
  const readiness = robot.readiness
  const map = mapText ?? readiness.mapLabel ?? null
  const mainLine = mainLineOf(nextStepOf(robot, keyStatusOf(credential)), map)
  const reason = readiness.state !== 'READY' ? readiness.reason : null
  return (
    <div data-testid="readiness-cell" title={reason ?? undefined} className="max-w-[260px]">
      <ReadinessBadge readiness={readiness} mapText={map} />
      {mainLine && <p data-testid="readiness-next" className={`mt-1 ${techTable.sub}`}>{mainLine}</p>}
    </div>
  )
}
