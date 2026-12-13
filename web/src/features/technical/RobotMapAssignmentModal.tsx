import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Modal } from '../../components/ui/Drawer'
import { Notice } from '../../components/ui/Notice'
import { formatDateTime } from '../../components/ui/date-time'
import { buttonClass } from '../../components/ui/ui-classes'
import type { PhysicalRobotOption, RobotAffectedTour } from './api/technical'
import { CopyValue } from './MiniPcSetupScript'
import { areaLabel, duplicateAreaNames, mapShortLabel } from './poi-labels'
import { CardTag, RadioCards, WizardPane, type RadioCard } from './TechnicalDialogParts'
import { connectionStatusLabel, errorText, isStaleRobotMapAssignment, mapCheckStatus, robotMapReloadedText, robotMapReviewText, versionOrigin } from './technical-format'
import { onlineRobotsFirst } from './robot-order'
import { mapBlockedLine } from './robot-readiness'
import { useAssignRobotMap, useClearRobotMap, useMapAreas, useMapVersions, usePhysicalRobots, useRefetchRobotMapData, useRobotAffectedTours } from './technical-hooks'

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
  /** Optional prefix in description (e.g. setup step context on the Robot page). */
  stepNote?: string
  /** Optional callback after assigning a map (used when the modal picks a robot for a map version). */
  onAssigned?: (robotId: string) => void
  onClose: () => void
}

/**
 * Assign or clear one robot's map version. When the caller fixes neither `robot` nor `robotId`, the modal shows a
 * robot picker first (keeping `initialMapVersionId` pre-selected). Areas and versions are radio cards (#015) so an area
 * another robot holds stays visible with its holder; "Lưu bản đồ" and "Gỡ gán bản đồ" slide to a confirmation step
 * inside the same dialog (#042) instead of stacking a second one.
 */
export function RobotMapAssignmentModal({
  robot: fixedRobot,
  robotId: fixedRobotId,
  fallbackRobotCode,
  strip,
  otherRobots,
  initialMapVersionId,
  stepNote,
  onAssigned,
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
  // Derived, not copied: the preselected version's area is known only once the map list has loaded.
  const areaKey = chosenArea || maps.data?.find(item => item.map.id === mapVersionId)?.map.areaKey || ''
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
  const selected = areaMaps.find(item => item.map.id === mapVersionId)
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
  const tours = useRobotAffectedTours(activeRobot?.id ?? '', confirming === 'assign' ? mapVersionId : undefined, Boolean(confirming && activeRobot))
  // Changing or clearing the assignment turns dispatch off on the server; re-saving the same version changes nothing.
  const dispatchTurnsOff = Boolean(activeRobot?.isDispatchEnabled) && (confirming === 'clear' || mapVersionId !== activeRobot?.assignedMapVersionId)
  const dispatchLine = dispatchTurnsOff ? ' Điều phối Tour của robot sẽ tự tắt.' : ''
  // Reached from a link or the checklist too, so the refused changes are locked here as well as on the setup dialog.
  const runningLine = activeRobot ? mapBlockedLine(activeRobot) : null
  const busy = assign.isPending || clear.isPending
  const goBack = () => { setMovedBack(true); setConfirming(null) }
  // Escape and the X leave the confirmation step first, as the stacked confirmation used to.
  const close = () => { if (busy) return; if (confirming) goBack(); else onClose() }
  const ask = (kind: 'assign' | 'clear') => { setMovedBack(false); setConfirming(kind) }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (activeRobot && selected && !runningLine && !reloadBlocks && !busy) ask('assign')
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
    : mapVersionId && maps.data && !selected ? robotMapReloadedText.versionGone
    : robotMapReloadedText.reloaded
  // After a reload that invalidated the choice, Lưu stays off until the user picks again.
  const reloadBlocks = Boolean(reloadedLine) && reloadedLine !== robotMapReloadedText.reloaded
  const confirm = () => {
    if (!activeRobot || busy) return
    const input = { id: activeRobot.id, requestId: crypto.randomUUID(), expectedRowVersion: activeRobot.rowVersion }
    setReloaded(false)
    if (confirming === 'assign') assign.mutate({ ...input, mapVersionId }, { onSuccess: () => (onAssigned ? onAssigned(activeRobot.id) : onClose()), onError: error => onSaveError(error, assign.reset) })
    else clear.mutate(input, { onSuccess: onClose, onError: error => onSaveError(error, clear.reset) })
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

  const robotCards: RadioCard<string>[] = onlineRobotsFirst(allRobots.filter(item => !item.deactivatedAt)).map(item => {
    const blocked = mapBlockedLine(item)
    const assignedText = item.assignedAreaName && item.assignedVersionNumber != null
      ? `Đang gán: ${item.assignedAreaName} · v${item.assignedVersionNumber}`
      : item.assignedMapKey
        ? `Đang gán: ${item.assignedMapKey}`
        : 'Chưa gán bản đồ'
    return {
      value: item.id,
      title: item.displayName ? `${item.displayName} (${item.robotCode})` : item.robotCode,
      tag: <CardTag muted={item.connectionStatus !== 'CONNECTED'}>{connectionStatusLabel(item.connectionStatus)}</CardTag>,
      detail: blocked ?? assignedText,
      disabled: Boolean(blocked),
    }
  })

  const areaCards: RadioCard<string>[] = selectableAreas.map(area => {
    const holder = holderOf(area.areaKey)
    const count = versionsOf(area.areaKey).length
    return {
      value: area.areaKey,
      title: areaLabel(area.displayName, area.areaKey, duplicateAreas),
      tag: activeRobot?.assignedMapVersionId && versionsOf(area.areaKey).some(item => item.map.id === activeRobot.assignedMapVersionId) ? <CardTag>đang gán</CardTag> : undefined,
      detail: holder ? `Robot ${holder.robotCode} đang dùng` : <>Mã <span className="font-mono">{area.areaKey}</span></>,
      side: `${count} phiên bản`,
      disabled: Boolean(holder),
    }
  })
  const versionCards: RadioCard<string>[] = areaMaps.map((item, index) => ({
    value: item.map.id,
    title: `Phiên bản ${item.map.versionNumber}`,
    tag: <>{index === 0 && <CardTag>mới nhất</CardTag>}{item.map.id === activeRobot?.assignedMapVersionId && <CardTag muted>đang gán</CardTag>}</>,
    detail: versionOrigin(item.map),
    side: mapCheckStatus(item).label,
  }))

  return <Modal open onClose={close} title={confirming ? confirmTitle : pickTitle} description={description}
    footer={confirming
      ? <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={buttonClass('secondary')} onClick={goBack} disabled={busy}>Quay lại</button>
        <button type="button" className={confirming === 'clear' ? `${buttonClass('danger')} !bg-[#c9534a] !text-white hover:!bg-[#b23e31]` : buttonClass('primary')} onClick={confirm} disabled={busy}>
          {confirming === 'clear' ? (clear.isPending ? 'Đang gỡ…' : 'Gỡ gán') : (assign.isPending ? 'Đang lưu…' : 'Gán bản đồ')}
        </button>
      </div>
      : <div className="flex flex-wrap items-center justify-between gap-2">
        <div>{activeRobot?.assignedMapVersionId && <button type="button" className={buttonClass('danger')} onClick={() => ask('clear')} disabled={Boolean(runningLine) || busy}>Gỡ gán bản đồ</button>}</div>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className={buttonClass('secondary')} onClick={close}>Đóng</button>
          <button type="submit" form="robot-map-assignment-form" className={buttonClass('primary')} disabled={!activeRobot || !selected || Boolean(runningLine) || busy || reloading || reloadBlocks}>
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
          {runningLine && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-900 shadow-[inset_0_0_0_1px_#fcd34d]">{runningLine}</p>}
          {needsRobotPicker && (
            <div>
              <p id="robot-map-robot" className="mb-1.5 text-xs font-bold text-[#475569]">Chọn robot</p>
              {robotsQuery.isPending && !allRobots.length ? <p role="status" className="text-[13px] text-[#64748b]">Đang tải danh sách robot…</p>
                : !robotCards.length ? <p role="status" className="text-[13px] text-[#64748b]">Chưa có robot đang sử dụng để gán bản đồ.</p>
                : <RadioCards labelledBy="robot-map-robot" options={robotCards} value={pickedRobotId || null} onChange={value => { setReloaded(false); setPickedRobotId(value) }} />}
            </div>
          )}
          <div>
            <p id="robot-map-area" className="mb-1.5 text-xs font-bold text-[#475569]">Khu vực</p>
            {maps.isPending || areas.isPending ? <p role="status" className="text-[13px] text-[#64748b]">Đang tải khu vực…</p>
              : noActiveAreas ? <p role="status" className="text-[13px] text-[#64748b]">Chưa có khu vực nào có phiên bản bản đồ đang dùng.</p>
              : <RadioCards labelledBy="robot-map-area" options={areaCards} value={areaKey || null} onChange={chooseArea} />}
          </div>
          {areaKey && <div>
            <p id="robot-map-version" className="mb-1.5 text-xs font-bold text-[#475569]">Phiên bản bản đồ</p>
            <RadioCards labelledBy="robot-map-version" options={versionCards} value={mapVersionId || null} onChange={value => { setReloaded(false); setMapVersionId(value) }} />
          </div>}
          {reviewLine && <Notice tone="warn">{reviewLine}</Notice>}
          <p className="text-xs text-[#64748b]">{ASSIGNMENT_POLICY_NOTE}</p>
          {selected
            ? <div className="space-y-1 rounded-xl bg-[#eff6ff] p-3 text-[13px] text-[#334155]">
              <p>Sau khi lưu, robot sẽ tự tải gói bản đồ, kiểm checksum và khởi động lại điều hướng.</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs"><span className="flex items-center gap-1">MapKey <CopyValue label="MapKey" value={selected.map.mapKey} /></span><span className="flex items-center gap-1">FrameId <CopyValue label="FrameId" value={selected.map.frameId} /></span></div>
            </div>
            : <p className="rounded-xl bg-[#eff6ff] p-3 text-[13px] text-[#334155]">Chọn khu vực và phiên bản bản đồ để gán cho robot.</p>}
          {reloadedLine && <Notice tone={reloadedLine === robotMapReloadedText.reloaded ? 'info' : 'warn'}>{reloadedLine}</Notice>}
          {(maps.isError || areas.isError || assign.isError || clear.isError || robotsQuery.isError) && <p role="alert" className="text-sm text-[#b23e31]">{errorText(assign.error ?? clear.error ?? maps.error ?? areas.error ?? robotsQuery.error)}</p>}
        </form></WizardPane>}
    </div>
  </Modal>
}
