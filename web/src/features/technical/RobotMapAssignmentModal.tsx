import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Modal } from '../../components/ui/Drawer'
import { Notice } from '../../components/ui/Notice'
import { notify } from '../../components/ui/toast-store'
import { SearchField } from '../../components/ui/ConsolePrimitives'
import { formatDateTime, formatTime } from '../../components/ui/date-time'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { CopyValue } from './MiniPcSetupScript'
import { CardTag, RadioCards, WizardPane, type RadioCard } from './TechnicalDialogParts'
import { isStaleRobotMapAssignment, robotMapReloadedText, robotMapReviewText } from './robot-text'
import { onlineRobotsFirst } from './robot-order'
import { isAwaitingMap, mapBlockedLine, robotConnectionLabel, robotOfflineWarning } from './robot-readiness'
import { errorText } from '../../api/error-text'
import type { PhysicalRobotOption } from '../robots/api/robots'
import { areaLabel, duplicateAreaNames, mapShortLabel } from '../maps/map-labels'
import { usePhysicalRobots } from '../robots/hooks'
import { useMapAreas, useMapVersions } from '../maps/hooks'
import type { RobotAffectedTour } from './api/robot-admin'
import { useAssignRobotMap, useClearRobotMap, useCachedPhysicalRobot, useRefetchRobotMapData, useRobotAffectedTours } from './robot-hooks'
import { mapCheckStatus, mapSourceKind, versionOrigin } from './map-text'
import { mappingText } from './mapping-text'

export const ASSIGNMENT_POLICY_NOTE =
  'Có thể gán trước khi bản đồ có kiểm tra triển khai đạt, nhưng robot chỉ sẵn sàng nhận Tour khi đã kiểm tra triển khai đạt trên đúng phiên bản này.'

export function AffectedTours({ title, tours }: { title: string; tours: { isPending: boolean; isError: boolean; error: unknown; data?: RobotAffectedTour[] } }) {
  if (tours.isPending) return <p role="status" className="text-sm text-[#64748b]">Đang kiểm tra Tour đã xếp lịch…</p>
  if (tours.isError) return <p role="alert" className="text-sm text-[#b23e31]">{errorText(tours.error)}</p>
  if (!tours.data?.length) return null
  return <div role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><p className="font-medium">{title}</p>
    <ul className="mt-1 list-inside list-disc">{tours.data.map(tour => <li key={tour.tourId}>{tour.name} · {formatDateTime(tour.scheduledStartAt)}</li>)}</ul>
    <p className="mt-1 text-xs">Các Tour này không bị tự hủy.</p></div>
}

/** Toast after assigning a map to an offline robot: the check waits until it connects and loads the map. */
const assignedOfflineText = {
  title: (mapLabel: string | null, robotCode: string) => `Đã gán ${mapLabel ? `khu ${mapLabel}` : 'bản đồ'} cho ${robotCode}.`,
  detail: 'Robot sẽ nạp khi kết nối lại; kiểm tra triển khai sau.',
}

/** How a robot's current map reads on its card and in the summary. */
function assignedMapText(robot: PhysicalRobotOption) {
  if (robot.assignedAreaName && robot.assignedVersionNumber != null) return `${robot.assignedAreaName} · v${robot.assignedVersionNumber}`
  return robot.assignedMapKey || null
}

/**
 * Same eligibility rules as the scan popup (without "already assigned", since reassigning an online robot is allowed):
 * missing key, offline connection, or an active scan / running Tour.
 * A confirmed robot without a map is never refused as offline: it sends no telemetry until it has one (ADR-0090
 * AWAITING_MAP) and its LoadMap waits on the server until its MiniPC polls, so "Gỡ gán" could otherwise never be
 * followed by "Gán" (amr_02, 20/12/2026).
 */
function assignBlockReason(robot: PhysicalRobotOption): string | null {
  const reasons: string[] = []
  if (robot.credentialStatus !== undefined && robot.credentialStatus !== 'ACTIVE') {
    reasons.push(mappingText.scanReason.no_key)
  }
  if (robot.connectionStatus !== 'CONNECTED' && robot.connectionStatus !== 'WRONG_MAP'
    && (robot.assignedMapKey || robot.connectionStatus === 'UNCONFIRMED')) {
    const since = robot.lastSyncReceivedAt ?? robot.lastPollAt ?? robot.firstAcceptedSyncAt
    reasons.push(mappingText.scanReason.offline(since ? formatTime(since) : null))
  }
  const activeBlock = mapBlockedLine(robot)
  if (activeBlock) reasons.push(activeBlock)
  return reasons.length ? reasons.join(' · ') : null
}

export type RobotMapAssignmentModalProps = {
  /** Fixed robot when opened from TechnicalRobotsPage. */
  robot?: PhysicalRobotOption
  /** Fixed robot id when the caller has only the id (e.g. a completed scan). */
  robotId?: string
  /** Fallback robot code for the title while robots load when `robotId` is passed without `robot`. */
  fallbackRobotCode?: string
  /** Return strip when opened from a POI check or route test. */
  strip?: ReactNode
  /** Known robots (for checking area holders); fetched automatically when omitted. */
  otherRobots?: PhysicalRobotOption[]
  /** Version to preselect (and its area along with it). */
  initialMapVersionId?: string
  /** Locks the version when the assignment was opened from a specific map row. */
  fixedMapVersionId?: string
  /** Optional prefix in description (e.g. setup step context on the Robot page). */
  stepNote?: string
  /** Optional callback after assigning a map (used when the modal picks a robot for a map version). */
  onAssigned?: (robotId: string) => void
  /**
   * Opens the deployment check of the robot on the version just assigned, in place of this dialog. Called only when the
   * robot is online and does not already hold a passed check on that version; an offline robot gets a toast instead.
   */
  onDeployCheck?: (robot: PhysicalRobotOption, mapVersionId: string) => void
  onClose: () => void
}

/**
 * Assign or clear one robot's map version. When the caller fixes neither `robot` nor `robotId`, the modal shows a
 * robot picker first (keeping `initialMapVersionId` pre-selected).
 *
 * The dialog's height barely grows with the fleet or the map library: robots stay radio cards (#015) but live in a
 * capped scroll box with a search field above it once the list is long, while areas and versions are one `<select>`
 * each, carrying the holder, the version count and the deployment check in their option text. What the save will do
 * is spelled out once in the summary block ("Đang gán" -> "Sẽ gán"), and "Lưu bản đồ"/"Gỡ gán bản đồ" slide to a
 * confirmation step inside the same dialog (#042) instead of stacking a second one.
 */
export function RobotMapAssignmentModal({
  robot: fixedRobot,
  robotId: fixedRobotId,
  fallbackRobotCode,
  strip,
  otherRobots,
  initialMapVersionId,
  fixedMapVersionId,
  stepNote,
  onAssigned,
  onDeployCheck,
  onClose,
}: RobotMapAssignmentModalProps) {
  const needsRobotPicker = !fixedRobot && !fixedRobotId
  const robotsQuery = usePhysicalRobots(!fixedRobot || !otherRobots)
  const allRobots = useMemo(() => otherRobots ?? robotsQuery.data ?? [], [otherRobots, robotsQuery.data])
  const [pickedRobotId, setPickedRobotId] = useState('')
  const activeRobot = fixedRobot ?? allRobots.find(item => item.id === (fixedRobotId ?? pickedRobotId))

  const areas = useMapAreas()
  const maps = useMapVersions()
  const assign = useAssignRobotMap()
  const clear = useClearRobotMap()
  const [chosenArea, setAreaKey] = useState('')
  const [mapVersionId, setMapVersionId] = useState(initialMapVersionId ?? '')
  const selectedMapVersionId = fixedMapVersionId ?? mapVersionId
  // Derived, not copied: the preselected version's area is known only once the map list has loaded.
  const areaKey = fixedMapVersionId
    ? maps.data?.find(item => item.map.id === fixedMapVersionId)?.map.areaKey ?? ''
    : chosenArea || maps.data?.find(item => item.map.id === selectedMapVersionId)?.map.areaKey || ''
  const [confirming, setConfirming] = useState<'assign' | 'clear' | null>(null)
  // The pane slides in from the side the reader moved towards; nothing has moved before the first change.
  const [movedBack, setMovedBack] = useState(false)
  const duplicateAreas = duplicateAreaNames((areas.data ?? []).map(area => ({ areaKey: area.areaKey, name: area.displayName })))
  const activeAreaKeys = useMemo(() => new Set((maps.data ?? []).map(item => item.map.areaKey)), [maps.data])
  const selectableAreas = useMemo(
    () => maps.data ? (areas.data ?? []).filter(area => activeAreaKeys.has(area.areaKey)) : [],
    [areas.data, maps.data, activeAreaKeys],
  )
  const noActiveAreas = Boolean(maps.data && areas.data && selectableAreas.length === 0)
  const versionsOf = (key: string) => (maps.data ?? []).filter(item => item.map.areaKey === key).sort((a, b) => b.map.versionNumber - a.map.versionNumber)
  const areaMaps = versionsOf(areaKey)
  const selected = areaMaps.find(item => item.map.id === selectedMapVersionId)
  // Moving to another version of the same area (v1 -> v3) is allowed; what was prepared on the old version is not moved.
  const assignedItem = maps.data?.find(item => item.map.id === activeRobot?.assignedMapVersionId)
  const reviewLine = selected && assignedItem && selected.map.id !== assignedItem.map.id && selected.map.areaKey === assignedItem.map.areaKey
    ? robotMapReviewText(assignedItem.map.versionNumber)
    : null
  // One area holds one robot; naming the holder on its card saves a refused save (MAP_AREA_ALREADY_ASSIGNED).
  const holderOf = (key: string) => allRobots.find(other => other.id !== activeRobot?.id && !other.deactivatedAt
    && maps.data?.some(item => item.map.areaKey === key && item.map.id === other.assignedMapVersionId))
  const chooseArea = (key: string) => {
    setReloaded(false)
    setAreaKey(key)
    // The newest version is almost always the one wanted, so it starts selected.
    setMapVersionId(versionsOf(key)[0]?.map.id ?? '')
  }
  const tours = useRobotAffectedTours(activeRobot?.id ?? '', confirming === 'assign' ? selectedMapVersionId : undefined, Boolean(confirming && activeRobot))
  // Changing or clearing the assignment turns dispatch off on the server; re-saving the same version changes nothing.
  const dispatchTurnsOff = Boolean(activeRobot?.isDispatchEnabled) && (confirming === 'clear' || selectedMapVersionId !== activeRobot?.assignedMapVersionId)
  const dispatchLine = dispatchTurnsOff ? ' Điều phối Tour của robot sẽ tự tắt.' : ''
  // Reached from a link or the checklist too, so the refused changes are locked here as well as on the setup dialog.
  const runningLine = activeRobot ? mapBlockedLine(activeRobot) : null
  const assignBlocked = activeRobot ? assignBlockReason(activeRobot) : null
  const busy = assign.isPending || clear.isPending
  const goBack = () => { setMovedBack(true); setConfirming(null) }
  // Escape and the X leave the confirmation step first, as the stacked confirmation used to.
  const close = () => { if (busy) return; if (confirming) goBack(); else onClose() }
  const ask = (kind: 'assign' | 'clear') => { setMovedBack(false); setConfirming(kind) }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (activeRobot && selected && !assignBlocked && !reloadBlocks && !busy) ask('assign')
  }
  const refetchRobotMapData = useRefetchRobotMapData()
  // A stale refusal is not the user's mistake (the robot row moved while the dialog was open): re-read, keep the choice,
  // and let them press Lưu again with the new row version. Nothing is re-sent on their behalf.
  const [reloaded, setReloaded] = useState(false)
  const [reloading, setReloading] = useState(false)
  const onSaveError = (error: unknown, reset: () => void) => {
    goBack()
    if (!isStaleRobotMapAssignment(error)) return
    reset()
    setReloading(true)
    void refetchRobotMapData().finally(() => { setReloading(false); setReloaded(true) })
  }
  const reloadedLine = !reloaded ? null
    : activeRobot?.deactivatedAt ? robotMapReloadedText.deactivated
    : selectedMapVersionId && maps.data && !selected ? robotMapReloadedText.versionGone
    : robotMapReloadedText.reloaded
  // After a reload that invalidated the choice, Lưu stays off until the user picks again.
  const reloadBlocks = Boolean(reloadedLine) && reloadedLine !== robotMapReloadedText.reloaded
  const confirm = () => {
    if (!activeRobot || busy) return
    const input = { id: activeRobot.id, requestId: crypto.randomUUID(), expectedConfigVersion: activeRobot.configVersion }
    setReloaded(false)
    if (confirming === 'assign') {
      const robot = activeRobot
      const mapVersionId = selectedMapVersionId
      const label = selected ? `${selected.map.areaName} · v${selected.map.versionNumber}` : null
      assign.mutate({ ...input, mapVersionId }, { onSuccess: () => afterAssign(robot, mapVersionId, label), onError: error => onSaveError(error, assign.reset) })
    }
    else clear.mutate(input, { onSuccess: onClose, onError: error => onSaveError(error, clear.reset) })
  }
  // Every assignment, back and forth, needs a new deployment check on that version, so it opens right away while the
  // robot loads. Re-saving the version the robot is already ready on changes nothing and has nothing to check.
  // Whether it is online is read from the robot list the save has just refetched, not from when the dialog opened.
  const cachedRobot = useCachedPhysicalRobot()
  const afterAssign = (before: PhysicalRobotOption, mapVersionId: string, label: string | null) => {
    const robot = cachedRobot(before.id) ?? before
    const done = () => (onAssigned ? onAssigned(robot.id) : onClose())
    // A robot that was waiting for a map (no telemetry, still polling) loads it in seconds: treated as online.
    if (robotOfflineWarning(robot) && !isAwaitingMap(before)) {
      notify({ tone: 'info', title: assignedOfflineText.title(label, robot.robotCode), detail: assignedOfflineText.detail })
      return done()
    }
    notify({ title: `Đã gán ${label ?? 'bản đồ'} cho ${robot.robotCode}`, detail: 'Robot sẽ tự tải gói bản đồ, kiểm checksum và nạp lại điều hướng.' })
    const alreadyPassed = before.assignedMapVersionId === mapVersionId
      && before.readiness?.state === 'READY' && before.readiness.mapVersionId === mapVersionId
    if (alreadyPassed || !onDeployCheck) return done()
    onDeployCheck(robot, mapVersionId)
  }
  const titleRobotCode = activeRobot?.robotCode ?? fallbackRobotCode
  const pickTitle = needsRobotPicker ? 'Gán bản đồ cho robot' : titleRobotCode ? `Bản đồ của ${titleRobotCode}` : 'Gán bản đồ cho robot'
  const confirmTitle = !activeRobot ? pickTitle : confirming === 'clear' ? `Gỡ bản đồ khỏi ${activeRobot.robotCode}?` : `Gán bản đồ cho ${activeRobot.robotCode}?`
  const description = confirming
    ? (confirming === 'clear'
      ? `Robot sẽ dừng điều hướng bản đồ hiện tại và Fleet Sync sẽ từ chối báo cáo cho đến khi được gán lại bản đồ.${dispatchLine}`
      : `Gán ${selected ? mapShortLabel(selected.map, duplicateAreas) : ''}. Robot sẽ tự tải gói và nạp bản đồ mới. Sau khi nạp xong cần kiểm tra triển khai lại trên bản đồ này.${dispatchLine}`)
    : needsRobotPicker
      ? 'Chọn robot để gán phiên bản bản đồ đã chọn.'
      : `${stepNote ? `${stepNote} ` : ''}Chọn khu vực và phiên bản bản đồ robot sẽ dùng.`

  // Every active robot is listed (online first); offline, unkeyed, scanning, or Tour-running robots stay visible
  // greyed out with their reason instead of being hidden.
  const pickableRobots = useMemo(
    () => onlineRobotsFirst(allRobots.filter(item => !item.deactivatedAt)),
    [allRobots],
  )
  const hasSelectableRobot = pickableRobots.some(item => !assignBlockReason(item))
  // The search field and the scroll box only appear once the list is long enough to need them; a three-robot fleet
  // keeps the plain card list it had.
  const searchableRobots = pickableRobots.length > 6
  const cappedRobots = pickableRobots.length > 4
  const [robotSearch, setRobotSearch] = useState('')
  const robotQuery = searchableRobots ? robotSearch.trim().toLowerCase() : ''
  const matchedRobots = robotQuery
    ? pickableRobots.filter(item => `${item.robotCode} ${item.displayName ?? ''}`.toLowerCase().includes(robotQuery))
    : pickableRobots
  const robotCards: RadioCard<string>[] = matchedRobots.map(item => {
    const blocked = assignBlockReason(item)
    const assigned = assignedMapText(item)
    return {
      value: item.id,
      title: item.displayName ? `${item.displayName} (${item.robotCode})` : item.robotCode,
      tag: <CardTag muted={item.connectionStatus !== 'CONNECTED'}>{robotConnectionLabel(item)}</CardTag>,
      detail: blocked ?? (assigned ? `Đang gán: ${assigned}` : 'Chưa gán bản đồ'),
      disabled: Boolean(blocked),
    }
  })

  // One option line per area carries everything its card used to: the version count, who holds it and whether this
  // robot's own map lives there, so nothing is lost by closing the list.
  const areaOptions = selectableAreas.map(area => {
    const holder = holderOf(area.areaKey)
    const parts = [`${areaLabel(area.displayName, area.areaKey, duplicateAreas)} · ${versionsOf(area.areaKey).length} phiên bản`]
    if (activeRobot?.assignedMapVersionId && versionsOf(area.areaKey).some(item => item.map.id === activeRobot.assignedMapVersionId)) parts.push('đang gán')
    if (holder) parts.push(`Robot ${holder.robotCode} đang dùng`)
    return <option key={area.areaKey} value={area.areaKey} disabled={Boolean(holder)}>{parts.join(' · ')}</option>
  })
  // The source kind only, not the full origin: a closed <select> wraps its chosen line, so the dialog would grow by a
  // line per date. The chosen version's origin with its date is printed in full in the summary below.
  const versionOptions = areaMaps.map((item, index) => {
    const parts = [`Phiên bản ${item.map.versionNumber}`]
    if (index === 0) parts.push('mới nhất')
    if (item.map.id === activeRobot?.assignedMapVersionId) parts.push('đang gán')
    parts.push(mapCheckStatus(item).label, mapSourceKind(item.map))
    return <option key={item.map.id} value={item.map.id}>{parts.join(' · ')}</option>
  })
  const assignedNow = activeRobot ? assignedMapText(activeRobot) : null
  const unchanged = Boolean(selected && selected.map.id === activeRobot?.assignedMapVersionId)

  return <Modal open onClose={close} title={confirming ? confirmTitle : pickTitle} description={description}
    footer={confirming
      ? <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={buttonClass('secondary')} onClick={goBack} disabled={busy}>Quay lại</button>
        <button type="button" className={confirming === 'clear' ? `${buttonClass('danger')} !bg-[#c9534a] !text-white hover:!bg-[#b23e31]` : buttonClass('primary')} onClick={confirm} disabled={busy}>
          {confirming === 'clear' ? (clear.isPending ? 'Đang gỡ…' : 'Gỡ gán') : (assign.isPending ? 'Đang lưu…' : 'Gán bản đồ')}
        </button>
      </div>
      : <div className="flex flex-wrap items-center justify-between gap-2">
        <div>{!fixedMapVersionId && activeRobot?.assignedMapVersionId && <button type="button" className={buttonClass('danger')} onClick={() => ask('clear')} disabled={Boolean(runningLine) || busy}>Gỡ gán bản đồ</button>}</div>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className={buttonClass('secondary')} onClick={close}>Đóng</button>
          <button type="submit" form="robot-map-assignment-form" className={buttonClass('primary')} disabled={!activeRobot || !selected || Boolean(assignBlocked) || busy || reloading || reloadBlocks}>
            {reloading ? 'Đang tải lại…' : 'Lưu bản đồ'}
          </button>
        </div>
      </div>}>
    {strip}
    <div className="overflow-hidden">
      {confirming && activeRobot
        ? <WizardPane key="confirm"><div className="space-y-3">
          {confirming === 'assign' && selected && <div className="rounded-xl bg-[#f8fafc] p-3 text-[13px] text-[#334155] shadow-[inset_0_0_0_1px_#e2e8f0]">
            <p className="font-semibold text-[#0f172a]">{mapShortLabel(selected.map, duplicateAreas)}</p>
            <p className="mt-0.5 text-xs text-[#64748b]">{versionOrigin(selected.map)} · {mapCheckStatus(selected).label}</p>
          </div>}
          {confirming === 'assign' && reviewLine && <Notice tone="warn">{reviewLine}</Notice>}
          <AffectedTours title={confirming === 'clear' ? 'Các Tour sau sẽ không chạy được khi robot không có bản đồ:' : 'Các Tour sau sẽ không chạy được với bản đồ mới:'} tours={tours} />
          {(assign.isError || clear.isError) && <p role="alert" className="text-sm text-[#b23e31]">{errorText(assign.error ?? clear.error)}</p>}
        </div></WizardPane>
        : <WizardPane key="pick" back={movedBack}><form id="robot-map-assignment-form" className="space-y-3.5" onSubmit={submit}>
          {fixedRobotId && !activeRobot && robotsQuery.isPending && <p role="status" className="text-[13px] text-[#64748b]">Đang tải thông tin robot…</p>}
          {fixedRobotId && !activeRobot && !robotsQuery.isPending && !robotsQuery.isError && <p role="alert" className="text-sm text-[#b23e31]">Không tìm thấy robot trong danh sách đang sử dụng.</p>}
          {assignBlocked && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-900 shadow-[inset_0_0_0_1px_#fcd34d]">{assignBlocked}</p>}
          {needsRobotPicker && (
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p id="robot-map-robot" className="text-xs font-bold text-[#475569]">Chọn robot</p>
                {searchableRobots && <span className="text-[11.5px] font-semibold text-[#64748b]">{matchedRobots.length}/{pickableRobots.length} robot</span>}
              </div>
              {searchableRobots && <SearchField className="mb-2" value={robotSearch} onChange={setRobotSearch} label="Tìm robot" placeholder="Tìm theo tên hoặc mã robot" />}
              {robotsQuery.isPending && !allRobots.length ? <p role="status" className="text-[13px] text-[#64748b]">Đang tải danh sách robot…</p>
                : !pickableRobots.length ? <p role="status" className="text-[13px] text-[#64748b]">Chưa có robot đang sử dụng để gán bản đồ.</p>
                : !robotCards.length ? <p role="status" className="text-[13px] text-[#64748b]">Không có robot nào khớp với từ khóa.</p>
                : <>
                  {!hasSelectableRobot && (
                    <Notice role="status" tone="warn" className="mb-2">
                      Chưa có robot nào đang kết nối để gán.
                    </Notice>
                  )}
                  <div className={cappedRobots ? 'max-h-[232px] overflow-y-auto overscroll-contain rounded-2xl bg-[#f8fafc] p-1 shadow-[inset_0_0_0_1px_#e2e8f0]' : ''}>
                    <RadioCards labelledBy="robot-map-robot" options={robotCards} value={pickedRobotId || null} onChange={value => { setReloaded(false); setPickedRobotId(value) }} />
                  </div>
                </>}
            </div>
          )}
          {fixedMapVersionId ? <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="robot-map-fixed-area">Khu vực</label>
              <input id="robot-map-fixed-area" disabled value={selected?.map.areaName ?? (maps.isPending ? 'Đang tải…' : '')}
                className="mt-1 w-full min-h-10 cursor-not-allowed select-none rounded-xl border border-[#e2e8f0] bg-[#f1f5f9] px-3 py-2 text-sm text-[#64748b] opacity-80" />
            </div>
            <div>
              <label className={labelClass} htmlFor="robot-map-fixed-version">Phiên bản bản đồ</label>
              <input id="robot-map-fixed-version" disabled value={selected ? `v${selected.map.versionNumber}` : (maps.isPending ? 'Đang tải…' : '')}
                className="mt-1 w-full min-h-10 cursor-not-allowed select-none rounded-xl border border-[#e2e8f0] bg-[#f1f5f9] px-3 py-2 text-sm text-[#64748b] opacity-80" />
            </div>
          </div> : <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="robot-map-area">Khu vực</label>
              <select title="" id="robot-map-area" className={`${inputClass} mt-1`} value={areaKey} disabled={!selectableAreas.length} onChange={event => chooseArea(event.target.value)}>
                <option value="">{noActiveAreas ? 'Chưa có khu vực nào' : 'Chọn khu vực'}</option>
                {areaOptions}
              </select>
              {(maps.isPending || areas.isPending) && <p role="status" className="mt-1 text-xs text-[#64748b]">Đang tải khu vực…</p>}
              {noActiveAreas && <p role="status" className="mt-1 text-xs text-[#64748b]">Chưa có khu vực nào có phiên bản bản đồ đang dùng.</p>}
            </div>
            <div>
              <label className={labelClass} htmlFor="robot-map-version">Phiên bản bản đồ</label>
              <select title="" id="robot-map-version" className={`${inputClass} mt-1`} value={selected ? selectedMapVersionId : ''} disabled={!areaKey} onChange={event => { setReloaded(false); setMapVersionId(event.target.value) }}>
                {!selected && <option value="">{areaKey ? 'Chọn phiên bản' : 'Chọn khu vực trước'}</option>}
                {versionOptions}
              </select>
            </div>
          </div>}
          {reviewLine && <Notice tone="warn">{reviewLine}</Notice>}
          <p className="text-xs text-[#64748b]">{ASSIGNMENT_POLICY_NOTE}</p>
          {activeRobot && selected
            ? <div className="space-y-2 rounded-xl bg-[#eff6ff] p-3 text-[13px] text-[#334155]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[13.5px] font-bold text-[#0f172a]">{activeRobot.robotCode}</span>
                <CardTag muted={activeRobot.connectionStatus !== 'CONNECTED'}>{robotConnectionLabel(activeRobot)}</CardTag>
                {activeRobot.displayName && <span className="ml-auto text-xs text-[#64748b]">{activeRobot.displayName}</span>}
              </div>
              <dl className="space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-2"><dt className="w-16 shrink-0 text-xs font-bold text-[#64748b]">Đang gán</dt><dd className="text-[#64748b]">{assignedNow ?? 'Chưa có bản đồ'}</dd></div>
                <div className="flex flex-wrap items-baseline gap-x-2"><dt className="w-16 shrink-0 text-xs font-bold text-[#64748b]">Sẽ gán</dt>
                  <dd className="flex flex-wrap items-center gap-1.5 font-semibold text-[#0f172a]">{mapShortLabel(selected.map, duplicateAreas)}
                    {selected.map.id === areaMaps[0]?.map.id && <CardTag>mới nhất</CardTag>}
                    <CardTag muted={!mapCheckStatus(selected).checked}>{mapCheckStatus(selected).label}</CardTag>
                    {unchanged && <CardTag muted>không đổi</CardTag>}
                  </dd></div>
              </dl>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-dashed border-[#bfdbfe] pt-2 text-xs text-[#64748b]">
                <span className="flex items-center gap-1">MapKey <CopyValue label="MapKey" value={selected.map.mapKey} /></span>
                <span className="flex items-center gap-1">FrameId <CopyValue label="FrameId" value={selected.map.frameId} /></span>
                <span>{versionOrigin(selected.map)}</span>
              </div>
              <p className="text-xs text-[#64748b]">Sau khi lưu, robot sẽ tự tải gói bản đồ, kiểm checksum và khởi động lại điều hướng.</p>
            </div>
            : <p className="rounded-xl bg-[#eff6ff] p-3 text-[13px] text-[#334155]">{activeRobot ? 'Chọn khu vực và phiên bản bản đồ để gán cho robot.' : 'Chọn robot, khu vực và phiên bản bản đồ để gán.'}</p>}
          {reloadedLine && <Notice tone={reloadedLine === robotMapReloadedText.reloaded ? 'info' : 'warn'}>{reloadedLine}</Notice>}
          {(maps.isError || areas.isError || assign.isError || clear.isError || robotsQuery.isError) && <p role="alert" className="text-sm text-[#b23e31]">{errorText(assign.error ?? clear.error ?? maps.error ?? areas.error ?? robotsQuery.error)}</p>}
        </form></WizardPane>}
    </div>
  </Modal>
}
