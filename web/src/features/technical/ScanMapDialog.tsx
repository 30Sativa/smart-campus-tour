import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { useNow } from '../../components/ui/use-now'
import { pollAgo, scanRobotRow, type ScanReason } from './robot-readiness'
import { mappingSessionPath } from './technical-nav'
import { Notice } from '../../components/ui/Notice'
import { apiErrorCode, errorText } from '../../api/error-text'
import type { PhysicalRobotOption } from '../robots/api/robots'
import type { MapAreaOption } from '../maps/api/maps'
import { usePhysicalRobots } from '../robots/hooks'
import { useAllMapVersions, useMapAreas, useMapShortLabel } from '../maps/hooks'
import { areaHoldingName, freeAreaKeyFrom } from './map-area-names'
import { useStartMappingSession } from './mapping-hooks'
import { useClearRobotMap } from './robot-hooks'
import { mapCheckStatus } from './map-text'
import { isRobotStartGateCode, MAPPING_START_GATE_CODES, mappingStartBlockText, mappingText } from './mapping-text'

const SCAN_ROBOTS_REFRESH_MS = 5_000

export type ScanMapDialogProps = {
  /** Present when "Quét lại" is pressed on an existing area (robot picker only); omitted when creating a new area. */
  area?: MapAreaOption
  /** Makes the existing area read-only, including areas that have no saved map version yet. */
  fixedArea?: boolean
  /** Locks the area and shows the source row's version when rescan starts from a map row. */
  fixedAreaVersionNumber?: number
  /** A name already entered in the create-area step; the scan dialog only asks for the robot. */
  initialNewAreaName?: string
  forceNewArea?: boolean
  initialRobotId?: string
  /** Closes the dialog: Đóng, Escape, or a scan that started (just before its screen opens). */
  onClose: () => void
}

/**
 * "Quét bằng robot" (new area: name + auto-generated locked key + robot picker) or "Quét lại" on an existing area
 * (robot picker only). Robots that cannot scan stay listed, greyed, with the reason beside the name. "Bắt đầu" opens
 * the scan screen; a refusal that raced the list shows its reason beside the button and reads the robots again.
 */
export function ScanMapDialog({ area, fixedArea, fixedAreaVersionNumber, initialNewAreaName, forceNewArea = false, initialRobotId, onClose }: ScanMapDialogProps) {
  const navigate = useNavigate()
  const areas = useMapAreas()
  const maps = useAllMapVersions()
  // No realtime channel carries robot connections: while the popup is open the list is read again every 5 s, so a robot
  // that comes back online lights up without closing and reopening it.
  const robots = usePhysicalRobots(true, SCAN_ROBOTS_REFRESH_MS)
  const start = useStartMappingSession()
  const clearMap = useClearRobotMap()
  const mapLabelOf = useMapShortLabel()

  const [selectedExistingKey, setSelectedExistingKey] = useState<string>(forceNewArea ? '' : area?.areaKey ?? '')
  const [newName, setNewName] = useState(initialNewAreaName ?? area?.displayName ?? '')
  const [comboOpen, setComboOpen] = useState(false)
  const [robotId, setRobotId] = useState(initialRobotId ?? '')
  const [unassigning, setUnassigning] = useState<PhysicalRobotOption | null>(null)
  // Robots unassigned from this popup: their row drops the map reason at once (the server clears the assignment
  // straight away; the robot takes the LoadMap when it next connects), and an offline one says so.
  const [unassigned, setUnassigned] = useState<ReadonlyMap<string, string | null>>(() => new Map())
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const fieldChanged = () => {
    start.reset()
    setRequestId(crypto.randomUUID())
  }

  const existingArea = !forceNewArea && selectedExistingKey
    ? (areas.data?.find(item => item.areaKey === selectedExistingKey) ?? (area?.areaKey === selectedExistingKey ? area : undefined))
    : undefined
  const isRescan = Boolean(existingArea) && !forceNewArea
  const resolvedAreaName = existingArea?.displayName ?? ''
  const newKey = isRescan ? existingArea!.areaKey : freeAreaKeyFrom(newName, areas.data ?? [])
  const takenNameArea = !isRescan ? areaHoldingName(areas.data ?? [], newName) : undefined
  const takenKeyArea = !isRescan && newKey && !takenNameArea ? areas.data?.find(item => item.areaKey === newKey) : undefined
  const areaReady = isRescan || (!areas.isPending && !areas.isError && Boolean(newName.trim() && newKey && !takenNameArea && !takenKeyArea))
  const lockArea = fixedArea || fixedAreaVersionNumber != null || forceNewArea

  // Consequence line for an existing area (Rule C1 / A1 / A2).
  const activeAreaVersions = existingArea
    ? (maps.data ?? [])
        .filter(item => item.map.status !== 'RETIRED' && item.map.areaKey === existingArea.areaKey)
        .sort((a, b) => b.map.versionNumber - a.map.versionNumber)
    : []
  const isFirstScanOfArea = isRescan && fixedAreaVersionNumber == null && (existingArea?.versionCount === 0 || (!maps.isPending && activeAreaVersions.length === 0))
  const assignedVersion = activeAreaVersions.find(item =>
    (item.assignedRobots && item.assignedRobots.length > 0) || Boolean(item.runningRobot),
  )
  const latestAreaVersion = assignedVersion ?? activeAreaVersions[0] ?? null
  const assignedRobotCode = assignedVersion
    ? (assignedVersion.assignedRobots?.[0]?.robotCode ?? assignedVersion.runningRobot?.robotCode ?? null)
    : null
  const consequenceLine = existingArea && latestAreaVersion
    ? mapCheckStatus(latestAreaVersion).checked
      ? `Bản v${latestAreaVersion.map.versionNumber} đã kiểm giữ nguyên; bản quét mới nằm cạnh, chưa đổi robot.`
      : assignedRobotCode
        ? `Bản v${latestAreaVersion.map.versionNumber} chưa kiểm sẽ được thay bằng bản quét mới; ${assignedRobotCode} sẽ gỡ gán để quét rồi gán lại.`
        : `Bản v${latestAreaVersion.map.versionNumber} chưa kiểm sẽ được thay bằng bản quét mới.`
    : null

  const filteredAreas = (areas.data ?? []).filter(item => {
    const q = newName.trim().toLowerCase()
    if (!q) return true
    return item.displayName.toLowerCase().includes(q) || item.areaKey.toLowerCase().includes(q)
  })

  const assignedMapText = (robot: PhysicalRobotOption) =>
    mapLabelOf(robot.assignedMapVersionId)
    ?? (robot.assignedAreaName && robot.assignedVersionNumber != null ? `${robot.assignedAreaName} · v${robot.assignedVersionNumber}` : robot.assignedMapKey ?? 'hiện tại')

  // Poll ages move between list refetches, so the rows re-read the clock every second.
  const now = useNow(1000)
  const rows = (robots.data ?? [])
    .map(listed => unassigned.has(listed.id) && listed.assignedMapVersionId && unassigned.get(listed.id) === listed.assignedMapVersionId
      ? { ...listed, assignedMapVersionId: null, mappingStart: listed.mappingStart?.reasonCode === 'ROBOT_MAP_ASSIGNED' ? { allowed: true, reasonCode: null } : listed.mappingStart }
      : listed)
    .map(robot => ({ robot, row: scanRobotRow(robot, now, () => assignedMapText(robot), existingArea?.areaKey) }))
    .filter((entry): entry is { robot: PhysicalRobotOption; row: NonNullable<ReturnType<typeof scanRobotRow>> } => entry.row !== null)
  // A robot that is not connected is left out so it cannot be picked by mistake, except one just unassigned here,
  // which keeps its row while it reloads.
  const hiddenOffline = rows.filter(entry => !entry.row.selectable && entry.row.reasons.some(item => item.kind === 'offline') && !unassigned.has(entry.robot.id))
  const shownRows = rows.filter(entry => !hiddenOffline.includes(entry))
  const chosenRobot = rows.find(entry => entry.robot.id === robotId && entry.row.selectable)?.robot
  const startRefusal = start.isError ? apiErrorCode(start.error) : null
  const gateRefusal = startRefusal && MAPPING_START_GATE_CODES.includes(startRefusal) ? startRefusal : null
  const refusalText = gateRefusal
    ? mappingStartBlockText(gateRefusal, chosenRobot?.lastPollAt ? pollAgo(chosenRobot.lastPollAt, now) : null)
    : null

  const canSubmit = Boolean(chosenRobot) && areaReady && !start.isPending
  const missing = !isRescan && !areaReady && !takenNameArea && !takenKeyArea
    ? 'Nhập tên khu vực hoặc chọn khu vực có sẵn.'
    : !chosenRobot ? 'Chọn robot đủ điều kiện để quét.' : null

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit || !chosenRobot) return
    const input = isRescan
      ? { requestId, robotId: chosenRobot.id, areaKey: existingArea!.areaKey }
      : { requestId, robotId: chosenRobot.id, newArea: { areaKey: newKey, displayName: newName.trim() } }
    start.mutate(input, {
      onSuccess: session => { onClose(); navigate(mappingSessionPath(session.id)) },
      // The robot changed since the list was read (key, connection, map, Tour...): read it again so its row says why.
      onError: error => {
        const code = apiErrorCode(error)
        if (code && isRobotStartGateCode(code)) void robots.refetch()
      },
    })
  }

  return (
    <>
      <Modal
        open
        size="lg"
        title={isRescan && !isFirstScanOfArea ? mappingText.rescanTitle : mappingText.scanTitle}
        description={isRescan ? resolvedAreaName : mappingText.scanDescription}
        onClose={onClose}
      >
        <form id="scan-map-form" className="grid gap-4 pt-1" onSubmit={submit}>
          <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
            <div className="relative">
              <label className={labelClass} htmlFor="scan-area-name">Khu vực</label>
              <input
                id="scan-area-name"
                role={lockArea ? undefined : 'combobox'}
                aria-expanded={lockArea ? undefined : comboOpen}
                aria-autocomplete={lockArea ? undefined : 'list'}
                className={`${inputClass} mt-1 ${lockArea ? 'cursor-default bg-[#f1f5f9] text-[#64748b]' : ''}`}
                required
                readOnly={lockArea}
                tabIndex={lockArea ? -1 : undefined}
                maxLength={150}
                value={lockArea && !forceNewArea ? resolvedAreaName : newName}
                placeholder={lockArea ? undefined : 'Gõ tên mới hoặc chọn khu vực có sẵn'}
                aria-invalid={Boolean(takenNameArea || takenKeyArea)}
                onFocus={() => { if (!lockArea) setComboOpen(true) }}
                onBlur={() => setTimeout(() => setComboOpen(false), 120)}
                onChange={event => {
                  if (lockArea) return
                  const value = event.target.value
                  setNewName(value)
                  const exact = areaHoldingName(areas.data ?? [], value)
                  setSelectedExistingKey(exact ? exact.areaKey : '')
                  setComboOpen(true)
                  fieldChanged()
                }}
              />
              {!lockArea && comboOpen && filteredAreas.length > 0 && (
                <ul role="listbox" aria-label="Khu vực có sẵn" className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-[#cbd5e1] bg-white py-1 shadow-lg">
                  {filteredAreas.map(item => (
                    <li key={item.areaKey} role="option" aria-selected={selectedExistingKey === item.areaKey}>
                      <button
                        type="button"
                        className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-[#eff6ff] ${selectedExistingKey === item.areaKey ? 'bg-[#eff6ff] font-semibold text-[#1d4ed8]' : 'text-[#0f172a]'}`}
                        onMouseDown={event => {
                          event.preventDefault()
                          setSelectedExistingKey(item.areaKey)
                          setNewName(item.displayName)
                          setComboOpen(false)
                          fieldChanged()
                        }}
                      >
                        <span className="truncate">{item.displayName}</span>
                        <span className="shrink-0 font-mono text-xs text-[#64748b]">{item.areaKey}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              {lockArea && !forceNewArea ? <>
                <label className={labelClass} htmlFor="scan-area-version">Phiên bản hiện tại của dòng</label>
                <input id="scan-area-version" readOnly tabIndex={-1} value={fixedAreaVersionNumber == null ? 'Chưa có bản đồ' : `v${fixedAreaVersionNumber}`}
                  className={`${inputClass} mt-1 cursor-default bg-[#f1f5f9] text-[#64748b]`} />
              </> : <>
                <label className={labelClass} htmlFor="scan-area-key">Mã khu vực</label>
                {/* Generated from the name (or locked to the chosen existing area). */}
                <input id="scan-area-key" readOnly tabIndex={-1} aria-describedby="scan-area-key-help" value={newKey} placeholder="tự sinh từ tên"
                  className={`${inputClass} mt-1 cursor-default bg-[#f1f5f9] font-mono text-[#64748b]`} />
                <p id="scan-area-key-help" className="mt-1 text-xs text-[#5b6b7f]">{isRescan ? 'Khu vực có sẵn (quét lại).' : 'Tự sinh từ tên.'}</p>
              </>}
            </div>
            {consequenceLine && (
              <p role="status" className="rounded-lg border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2 text-[13px] text-[#334155] sm:col-span-2">
                {consequenceLine}
              </p>
            )}
            {!lockArea && areas.isPending && <p role="status" className="text-[13px] text-[#5b6b7f] sm:col-span-2">Đang tải danh sách khu vực…</p>}
            {!lockArea && areas.isError && (
              <div role="alert" className="space-y-2 text-[13px] text-[#b23e31] sm:col-span-2">
                <p>{errorText(areas.error)}</p>
                <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void areas.refetch()}>Tải lại danh sách khu vực</button>
              </div>
            )}
            {!lockArea && takenNameArea && <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">
              Đã có khu vực tên {takenNameArea.displayName} ({takenNameArea.areaKey}). Chọn từ danh sách để quét lại hoặc đặt tên khác.
            </p>}
            {!lockArea && takenKeyArea && <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">
              Mã {takenKeyArea.areaKey} đã thuộc khu vực {takenKeyArea.displayName}. Chọn từ danh sách để quét lại hoặc đặt tên khác.
            </p>}
          </div>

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
                {!rows.some(entry => entry.row.selectable) && <p role="status" className="text-[13px] text-[#334155]">{mappingText.noEligibleRobot}</p>}
                {shownRows.map(({ robot, row }) => (
                  <div key={robot.id} className={`flex min-h-10 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border px-3 py-1.5 text-[13px] ${
                    row.selectable
                      ? (robotId === robot.id ? 'border-[#2563eb] bg-[#eff6ff] text-[#0f172a]' : 'border-[#e2e8f0] text-[#334155] hover:bg-[#fafcfe]')
                      : 'border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]'
                  }`}>
                    <label className={`flex min-w-0 flex-1 items-center gap-2.5 ${row.selectable ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                      <input type="radio" name="scan-robot" value={robot.id} disabled={!row.selectable} checked={row.selectable && robotId === robot.id}
                        className="size-4 shrink-0 accent-[#2563eb]" onChange={() => { setRobotId(robot.id); fieldChanged() }} />
                      <span className="min-w-0 flex-1">
                        <span className="font-semibold">{robot.displayName || robot.robotCode}</span>{' '}
                        <span className="font-mono text-xs">{robot.robotCode}</span>
                        {row.selectable && row.online && <span className="ml-1.5 text-xs font-medium text-emerald-700">· {mappingText.online(row.online)}</span>}
                      </span>
                    </label>
                    {!row.selectable && (
                      <ScanReasons reasons={row.reasons} robotCode={robot.robotCode}
                        pendingHint={unassigned.has(robot.id) && row.reasons.some(item => item.kind === 'offline')}
                        onUnassign={() => { clearMap.reset(); setUnassigning(robot) }} />
                    )}
                  </div>
                ))}
                {hiddenOffline.length > 0 && <p className="text-xs text-[#64748b]">Đã ẩn {hiddenOffline.length} robot chưa kết nối.</p>}
              </div>
            )}
          </fieldset>

          <p className="rounded-lg bg-[#f1f8fe] px-3 py-2 text-[13px] text-[#334155]">{mappingText.scanGuide}</p>

          {start.isError && !gateRefusal && (
            <Notice tone="danger">{errorText(start.error)}</Notice>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#f1f5f9] pt-3.5">
            {refusalText
              ? <p role="alert" className="mr-auto text-xs font-semibold text-[#b23e31]">{refusalText}</p>
              : missing && <p className="mr-auto text-xs text-[#5b6b7f]">{missing}</p>}
            <button type="button" className={buttonClass('secondary')} onClick={onClose}>Quay lại</button>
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
              // ADR-0104: the configuration version this dialog opened with stays valid while the robot reports telemetry.
              { id: unassigning.id, requestId: crypto.randomUUID(), expectedConfigVersion: unassigning.configVersion },
              { onSuccess: () => { setUnassigned(current => new Map(current).set(unassigning.id, unassigning.assignedMapVersionId ?? null)); setUnassigning(null) } },
            )
          }}
          onCancel={() => { setUnassigning(null); clearMap.reset() }}
        />
      )}
    </>
  )
}

/**
 * Every reason a robot cannot scan, in the order the server checks them, joined with " · ". "Bỏ gán" sits right after
 * the map it removes; a robot unassigned here that is still offline says when it will take the change.
 */
function ScanReasons({ reasons, robotCode, pendingHint, onUnassign }: { reasons: ScanReason[]; robotCode: string; pendingHint: boolean; onUnassign: () => void }) {
  return (
    <p className="w-full pl-[26px] text-xs font-medium text-[#64748b]">
      {reasons.map((reason, index) => (
        <span key={`${reason.kind}-${index}`}>
          {index > 0 && ' · '}
          {reason.text}
          {reason.kind === 'assigned' && (
            <button type="button" className="ml-1.5 rounded font-semibold text-[#1d4ed8] underline underline-offset-2 hover:text-[#1e40af] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
              aria-label={`${mappingText.unassign} ${robotCode}`} onClick={onUnassign}>
              {mappingText.unassign}
            </button>
          )}
        </span>
      ))}
      {pendingHint && <span className="mt-0.5 block font-normal text-amber-800">{mappingText.unassignPending}</span>}
    </p>
  )
}
