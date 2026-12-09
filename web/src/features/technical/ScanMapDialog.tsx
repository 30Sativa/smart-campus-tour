import { useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass, labelClass } from '../../components/ui/ui-classes'
import type { MapVersionItem, PhysicalRobotOption } from './api/technical'
import { AreaFields } from './AreaFields'
import { useNow } from '../staff/use-now'
import { mappingStartBlock, pollAgo, robotConnection, scanEligibility } from './robot-readiness'
import { apiErrorCode, errorText, isRobotStartGateCode, MAPPING_START_GATE_CODES, mappingStartBlockText, mappingText } from './technical-format'
import { useClearRobotMap, useMapShortLabel, usePhysicalRobots, useStartMappingSession } from './technical-hooks'
import { mappingSessionPath } from './technical-nav'
import { useAreaChoice } from './use-area-choice'

type ListedRobot = { robot: PhysicalRobotOption; eligibility: NonNullable<ReturnType<typeof scanEligibility>> }

export type ScanMapDialogProps = {
  /** Active (non-retired) map versions, used to count existing versions per area in the selector. */
  activeVersions: MapVersionItem[]
  initialAreaKey?: string
  initialRobotId?: string
  /** Closes the dialog: Đóng, Escape, or a scan that started (just before its screen opens). */
  onClose: () => void
}

/**
 * "Quét bản đồ bằng robot" (ADR-0092): pick a robot that can scan now, the area it scans, and start. Each robot shows
 * its connection and why it cannot scan; "Bắt đầu quét" stays grey with the server's reason beside it.
 */
export function ScanMapDialog({ activeVersions, initialAreaKey, initialRobotId, onClose }: ScanMapDialogProps) {
  const navigate = useNavigate()
  const robots = usePhysicalRobots(true)
  const start = useStartMappingSession()
  const clearMap = useClearRobotMap()
  const mapLabelOf = useMapShortLabel()

  const [robotId, setRobotId] = useState(initialRobotId ?? '')
  const [unassigning, setUnassigning] = useState<PhysicalRobotOption | null>(null)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const fieldChanged = () => {
    start.reset()
    setRequestId(crypto.randomUUID())
  }
  const area = useAreaChoice(initialAreaKey, fieldChanged)

  const listedRobots = useMemo(
    () => (robots.data ?? [])
      .map(robot => ({ robot, eligibility: scanEligibility(robot) }))
      .filter((entry): entry is ListedRobot => entry.eligibility !== null),
    [robots.data],
  )
  const eligibleRobots = useMemo(() => listedRobots.filter(entry => entry.eligibility === 'eligible'), [listedRobots])
  const chosenRobot = eligibleRobots.find(entry => entry.robot.id === robotId)?.robot
  // Poll ages tick between list refetches, so the connection lines and the offline gate re-read the clock every second.
  const now = useNow(1000)
  const startRefusal = start.isError ? apiErrorCode(start.error) : null
  const gateRefusal = startRefusal && MAPPING_START_GATE_CODES.includes(startRefusal) ? startRefusal : null
  const startBlock = chosenRobot ? mappingStartBlock(chosenRobot, now) : null
  const startBlockCode = startBlock ?? gateRefusal
  const startBlockText = startBlockCode
    ? mappingStartBlockText(startBlockCode, chosenRobot?.lastPollAt ? pollAgo(chosenRobot.lastPollAt, now) : null)
    : null

  const assignedMapText = (robot: PhysicalRobotOption) =>
    mapLabelOf(robot.assignedMapVersionId)
    ?? (robot.assignedAreaName && robot.assignedVersionNumber != null ? `${robot.assignedAreaName} · v${robot.assignedVersionNumber}` : robot.assignedMapKey ?? 'bản đồ hiện tại')

  const canSubmit = Boolean(chosenRobot) && !startBlock && area.ready && !start.isPending
  const missing = !chosenRobot ? 'Chọn robot đủ điều kiện để quét.' : area.missing

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit || !chosenRobot) return
    const chosen = area.value()
    const input = chosen.isNew
      ? { requestId, robotId: chosenRobot.id, newArea: { areaKey: chosen.areaKey, displayName: chosen.displayName } }
      : { requestId, robotId: chosenRobot.id, areaKey: chosen.areaKey }
    start.mutate(input, {
      onSuccess: session => { onClose(); navigate(mappingSessionPath(session.id)) },
      // The robot changed since the list was read (key, connection, map, Tour...): read it again so the list says why.
      onError: error => {
        const code = apiErrorCode(error)
        if (code && isRobotStartGateCode(code)) void robots.refetch()
      },
    })
  }

  return (
    <>
      <Modal open size="lg" title={mappingText.scanTitle} description={mappingText.scanDescription} onClose={onClose}>
        <form id="scan-map-form" className="grid gap-4 pt-1" onSubmit={submit}>
          <fieldset>
            <legend className={labelClass}>Robot</legend>
            <p className="text-xs text-[#5b6b7f]">{mappingText.robotHint}</p>
            {robots.isPending ? (
              <p role="status" className="mt-2 text-[13px] text-[#5b6b7f]">Đang tải danh sách robot…</p>
            ) : robots.isError ? (
              <div role="alert" className="mt-2 space-y-2 text-[13px] text-[#b23e31]">
                <p>{errorText(robots.error)}</p>
                <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void robots.refetch()}>Tải lại danh sách robot</button>
              </div>
            ) : (
              <div className="mt-2 space-y-1.5">
                {!eligibleRobots.length && <p role="status" className="text-[13px] text-[#334155]">{mappingText.noEligibleRobot}</p>}
                {listedRobots.map(({ robot, eligibility }) => {
                  const eligible = eligibility === 'eligible'
                  const assignedLabel = eligibility === 'assigned' ? assignedMapText(robot) : null
                  const connection = robotConnection(robot, now)
                  return (
                    <div
                      key={robot.id}
                      className={`flex min-h-10 items-center gap-2 rounded-lg border px-3 py-1.5 text-[13px] ${
                        eligible
                          ? (robotId === robot.id ? 'border-[#2563eb] bg-[#eff6ff] text-[#0f172a]' : 'border-[#e2e8f0] text-[#334155] hover:bg-[#fafcfe]')
                          : 'border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]'
                      }`}
                    >
                      <label className={`flex min-w-0 flex-1 items-center gap-2.5 ${eligible ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                        <input
                          type="radio"
                          name="scan-robot"
                          value={robot.id}
                          disabled={!eligible}
                          checked={eligible && robotId === robot.id}
                          className="size-4 shrink-0 accent-[#2563eb]"
                          onChange={() => { setRobotId(robot.id); fieldChanged() }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="font-semibold">{robot.displayName || robot.robotCode}</span>{' '}
                          <span className="font-mono text-xs">{robot.robotCode}</span>
                          {connection && <span className={`ml-1.5 text-xs font-medium ${connection.online ? 'text-emerald-700' : 'text-amber-800'}`}>
                            · {connection.online && connection.ago ? mappingText.connection.online(connection.ago) : mappingText.connection.offline}
                          </span>}
                          {assignedLabel && <span className="block text-xs text-[#64748b]">
                            <span>Đang gán {assignedLabel}</span> · {mappingText.unassignFirst}
                          </span>}
                        </span>
                      </label>
                      {eligibility === 'assigned' && (
                        <button
                          type="button"
                          className={buttonClass('secondary', 'sm')}
                          aria-label={`${mappingText.unassign} ${robot.robotCode}`}
                          onClick={() => { clearMap.reset(); setUnassigning(robot) }}
                        >
                          {mappingText.unassign}
                        </button>
                      )}
                      {eligibility !== 'eligible' && eligibility !== 'assigned' && (
                        <span className="shrink-0 text-xs font-semibold text-[#64748b]">{mappingText.scanReason[eligibility]}</span>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </fieldset>

          <AreaFields area={area} activeVersions={activeVersions} />

          <p className="rounded-lg bg-[#f1f8fe] px-3 py-2 text-[13px] text-[#334155]">{mappingText.scanGuide}</p>

          {start.isError && !gateRefusal && (
            <p role="alert" className="rounded-lg bg-[#fff4f2] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{errorText(start.error)}</p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#f1f5f9] pt-3.5">
            {startBlockText
              ? <p role="alert" className="mr-auto text-xs font-semibold text-[#b23e31]">{startBlockText}</p>
              : missing && <p className="mr-auto text-xs text-[#5b6b7f]">{missing}</p>}
            <button type="submit" className={buttonClass('primary')} disabled={!canSubmit}>
              {start.isPending ? mappingText.starting : mappingText.start}
            </button>
          </div>
        </form>
      </Modal>

      {unassigning && (
        <ConfirmationDialog
          open
          tone="danger"
          withReason={false}
          title={mappingText.unassignTitle(assignedMapText(unassigning), unassigning.robotCode)}
          description={mappingText.unassignDescription}
          confirmLabel={mappingText.unassign}
          busy={clearMap.isPending}
          busyLabel={mappingText.unassigning}
          error={clearMap.isError ? errorText(clearMap.error) : undefined}
          onConfirm={() => {
            clearMap.mutate(
              { id: unassigning.id, requestId: crypto.randomUUID(), expectedRowVersion: unassigning.rowVersion },
              { onSuccess: () => setUnassigning(null) },
            )
          }}
          onCancel={() => { setUnassigning(null); clearMap.reset() }}
        />
      )}
    </>
  )
}
