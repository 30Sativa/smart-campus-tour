import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Modal } from '../../components/ui/Drawer'
import { Notice } from '../../components/ui/Notice'
import { formatDateTime } from '../../components/ui/date-time'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import type { PhysicalRobotOption, RobotAffectedTour } from './api/technical'
import { areaLabel, duplicateAreaNames, mapShortLabel } from './poi-labels'
import { errorText, isStaleRobotMapAssignment, mapCheckStatus, robotMapReloadedText, versionOrigin } from './technical-format'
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
  /** Fixed robot id when opened from a completed scan (TechnicalMappingSessionPage). */
  robotId?: string
  /** Fallback robot code for the title while robots load when `robotId` is passed without `robot`. */
  fallbackRobotCode?: string
  /** Preselected robot id when the user may pick a robot (e.g. from MapVersionDetail). */
  initialRobotId?: string
  /** Return strip when opened from a POI check or route test. */
  strip?: ReactNode
  /** Known robots (for checking area holders); fetched automatically when omitted. */
  otherRobots?: PhysicalRobotOption[]
  /** Version to preselect (and its area along with it). */
  initialMapVersionId?: string
  /** Optional prefix in description (e.g. setup step context on the Robot page). */
  stepNote?: string
  onClose: () => void
}

/**
 * Assign or clear a robot's map version. Shared by the Robot page, the completed scan screen, and
 * unchecked versions in the Maps detail dialog. Lists every version with "(chưa kiểm)" or "(đã kiểm · <robot>)".
 */
export function RobotMapAssignmentModal({
  robot: fixedRobot,
  robotId: fixedRobotId,
  fallbackRobotCode,
  initialRobotId,
  strip,
  otherRobots,
  initialMapVersionId,
  stepNote,
  onClose,
}: RobotMapAssignmentModalProps) {
  const needsRobots = !fixedRobot || !otherRobots
  const robotsQuery = usePhysicalRobots(needsRobots)
  const allRobots = useMemo(() => otherRobots ?? robotsQuery.data ?? [], [otherRobots, robotsQuery.data])
  const activeRobots = useMemo(() => allRobots.filter(item => !item.deactivatedAt), [allRobots])
  const selectableRobots = useMemo(() => activeRobots.filter(item => !item.assignedMapVersionId), [activeRobots])
  const isRobotSelectable = !fixedRobot && !fixedRobotId
  const [pickedRobotId, setPickedRobotId] = useState(initialRobotId ?? '')
  const effectiveRobotId = fixedRobot?.id
    ?? fixedRobotId
    ?? (pickedRobotId && selectableRobots.some(item => item.id === pickedRobotId)
      ? pickedRobotId
      : selectableRobots.length === 1 ? selectableRobots[0].id : '')
  const activeRobot = fixedRobot ?? allRobots.find(item => item.id === effectiveRobotId)

  const areas = useMapAreas()
  const maps = useMapVersions()
  const assign = useAssignRobotMap()
  const clear = useClearRobotMap()
  const [chosenArea, setAreaKey] = useState('')
  const [mapVersionId, setMapVersionId] = useState(initialMapVersionId ?? '')
  // Derived, not copied: the preselected version's area is known only once the map list has loaded.
  const areaKey = chosenArea || maps.data?.find(item => item.map.id === mapVersionId)?.map.areaKey || ''
  const [confirming, setConfirming] = useState<'assign' | 'clear' | null>(null)
  const duplicateAreas = duplicateAreaNames((areas.data ?? []).map(area => ({ areaKey: area.areaKey, name: area.displayName })))
  const activeAreaKeys = useMemo(() => new Set((maps.data ?? []).map(item => item.map.areaKey)), [maps.data])
  const selectableAreas = useMemo(
    () => maps.data ? (areas.data ?? []).filter(area => activeAreaKeys.has(area.areaKey)) : [],
    [areas.data, maps.data, activeAreaKeys],
  )
  const noActiveAreas = Boolean(maps.data && areas.data && selectableAreas.length === 0)
  const areaMaps = useMemo(() => (maps.data ?? []).filter(item => item.map.areaKey === areaKey).sort((a, b) => b.map.versionNumber - a.map.versionNumber), [maps.data, areaKey])
  const selected = areaMaps.find(item => item.map.id === mapVersionId)
  // One area holds one robot; naming the holder in the list saves a refused save (MAP_AREA_ALREADY_ASSIGNED).
  const holderOf = (key: string) => allRobots.find(other => other.id !== activeRobot?.id && !other.deactivatedAt
    && maps.data?.some(item => item.map.areaKey === key && item.map.id === other.assignedMapVersionId))
  const chooseArea = (key: string) => {
    setAreaKey(key)
    // The newest version is almost always the one wanted, so it starts selected.
    const newest = (maps.data ?? []).filter(item => item.map.areaKey === key).sort((a, b) => b.map.versionNumber - a.map.versionNumber)[0]
    setMapVersionId(newest?.map.id ?? '')
  }
  const tours = useRobotAffectedTours(activeRobot?.id ?? '', confirming === 'assign' ? mapVersionId : undefined, Boolean(confirming && activeRobot))
  // Changing or clearing the assignment turns dispatch off on the server; re-saving the same version changes nothing.
  const dispatchTurnsOff = Boolean(activeRobot?.isDispatchEnabled) && (confirming === 'clear' || mapVersionId !== activeRobot?.assignedMapVersionId)
  const dispatchLine = dispatchTurnsOff ? ' Điều phối Tour của robot sẽ tự tắt.' : ''
  // Reached from a link or the checklist too, so the refused changes are locked here as well as on the setup dialog.
  const runningLine = activeRobot ? mapBlockedLine(activeRobot) : null
  // Escape reaches both overlays; while the confirmation is up it only closes that.
  const close = () => { if (!assign.isPending && !clear.isPending && !confirming) onClose() }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (activeRobot && selected && !runningLine && !reloadBlocks && !assign.isPending && !clear.isPending) setConfirming('assign')
  }
  const refetchRobotMapData = useRefetchRobotMapData()
  // A stale refusal is not the user's mistake (the robot row moved while the dialog was open): re-read, keep the choice,
  // and let them press Lưu again with the new row version. Nothing is re-sent on their behalf.
  const [reloaded, setReloaded] = useState(false)
  const [reloading, setReloading] = useState(false)
  const onSaveError = (error: unknown, reset: () => void) => {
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
    if (!activeRobot) return
    const input = { id: activeRobot.id, requestId: crypto.randomUUID(), expectedRowVersion: activeRobot.rowVersion }
    setReloaded(false)
    if (confirming === 'assign') assign.mutate({ ...input, mapVersionId }, { onSuccess: onClose, onError: error => onSaveError(error, assign.reset) })
    else clear.mutate(input, { onSuccess: onClose, onError: error => onSaveError(error, clear.reset) })
    setConfirming(null)
  }
  const titleRobotCode = activeRobot?.robotCode ?? fallbackRobotCode
  const modalTitle = titleRobotCode ? `Bản đồ của ${titleRobotCode}` : 'Gán bản đồ cho robot'
  const description = `${stepNote ? `${stepNote} ` : ''}Chọn khu vực và phiên bản bản đồ robot sẽ dùng. ${ASSIGNMENT_POLICY_NOTE}`

  return <><Modal open onClose={close} title={modalTitle} description={description}
    footer={<div className="flex flex-wrap items-center justify-between gap-2">
      <div>{activeRobot?.assignedMapVersionId && <button type="button" className={buttonClass('danger')} onClick={() => setConfirming('clear')} disabled={Boolean(runningLine) || clear.isPending || assign.isPending}>{clear.isPending ? 'Đang gỡ…' : 'Gỡ gán bản đồ'}</button>}</div>
      <div className="ml-auto flex flex-wrap gap-2">
        <button type="button" className={buttonClass('secondary')} onClick={close}>Đóng</button>
        <button type="submit" form="robot-map-assignment-form" className={buttonClass('primary')} disabled={!activeRobot || !mapVersionId || Boolean(runningLine) || assign.isPending || clear.isPending || reloading || reloadBlocks}>
          {assign.isPending ? 'Đang lưu…' : reloading ? 'Đang tải lại…' : 'Lưu bản đồ'}
        </button>
      </div>
    </div>}>
    {strip}
    <form id="robot-map-assignment-form" className="space-y-3.5" onSubmit={submit}>
      {isRobotSelectable && <div>
        <label className={labelClass} htmlFor="robot-map-robot">Robot</label>
        {robotsQuery.isPending ? <p role="status" className="mt-1 text-[13px] text-[#64748b]">Đang tải danh sách robot…</p>
          : robotsQuery.isError ? <p role="alert" className="mt-1 text-sm text-[#b23e31]">{errorText(robotsQuery.error)}</p>
          : !activeRobots.length ? <p role="status" className="mt-1 text-[13px] text-[#64748b]">Chưa có robot vật lý nào. <Link to="/technical/robots" className="font-semibold text-[#285c7d] underline-offset-2 hover:underline">Mở trang Robot</Link> để đăng ký.</p>
          : !selectableRobots.length ? <p role="status" className="mt-1 text-[13px] text-[#64748b]">Tất cả robot hiện đều đang được gán bản đồ. Gỡ gán bản đồ cho một robot trước khi gán mới.</p>
          : <select title="" id="robot-map-robot" className={`${inputClass} mt-1`} value={effectiveRobotId} onChange={event => { setReloaded(false); setPickedRobotId(event.target.value) }}>
            <option value="">Chọn robot</option>
            {selectableRobots.map(item => (
              <option key={item.id} value={item.id}>
                {item.displayName ? `${item.displayName} (${item.robotCode})` : item.robotCode}
              </option>
            ))}
          </select>}
      </div>}
      {fixedRobotId && !activeRobot && robotsQuery.isPending && <p role="status" className="text-[13px] text-[#64748b]">Đang tải thông tin robot…</p>}
      {fixedRobotId && !activeRobot && !robotsQuery.isPending && !robotsQuery.isError && <p role="alert" className="text-sm text-[#b23e31]">Không tìm thấy robot trong danh sách đang sử dụng.</p>}
      {runningLine && <p role="status" className="text-[13px] text-amber-800">{runningLine}</p>}
      <div><label className={labelClass} htmlFor="robot-map-area">Khu vực</label><select title="" id="robot-map-area" className={`${inputClass} mt-1`} value={areaKey} disabled={noActiveAreas} onChange={event => { setReloaded(false); chooseArea(event.target.value) }}><option value="">Chọn khu vực</option>{selectableAreas.map(area => {
        const holder = holderOf(area.areaKey)
        return <option key={area.areaKey} value={area.areaKey} disabled={Boolean(holder)}>{areaLabel(area.displayName, area.areaKey, duplicateAreas)}{holder ? ` (robot ${holder.robotCode} đang dùng)` : ''}</option>
      })}</select>{noActiveAreas && <p role="status" className="mt-1 text-[13px] text-[#64748b]">Chưa có khu vực nào có phiên bản bản đồ đang dùng.</p>}{areaKey && <p className="mt-1 text-xs text-[#64748b]">Mã khu vực: <span className="font-mono">{areaKey}</span></p>}</div>
      <div><label className={labelClass} htmlFor="robot-map-version">Phiên bản bản đồ</label><select title="" id="robot-map-version" className={`${inputClass} mt-1`} value={mapVersionId} onChange={event => { setReloaded(false); setMapVersionId(event.target.value) }} disabled={!areaKey}><option value="">Chọn phiên bản</option>{areaMaps.map((item, index) => {
        const status = mapCheckStatus(item)
        return <option key={item.map.id} value={item.map.id}>
          Phiên bản {item.map.versionNumber}{index === 0 ? ' (mới nhất)' : ''} · {versionOrigin(item.map)} {status.suffix}{item.map.id === activeRobot?.assignedMapVersionId ? ' · đang gán' : ''}
        </option>
      })}</select></div>
      {selected
        ? <div className="rounded-lg bg-[#eff6ff] p-3 text-sm"><p>Sau khi lưu, robot sẽ tự tải gói bản đồ, kiểm checksum và khởi động lại điều hướng.</p><p className="mt-1">MapKey <span className="font-mono font-semibold">{selected.map.mapKey}</span> · FrameId <span className="font-mono font-semibold">{selected.map.frameId}</span></p></div>
        : <p className="rounded-lg bg-[#eff6ff] p-3 text-sm">Chọn khu vực và phiên bản bản đồ để gán cho robot.</p>}
      {reloadedLine && <Notice tone={reloadedLine === robotMapReloadedText.reloaded ? 'info' : 'warn'}>{reloadedLine}</Notice>}
      {(maps.isError || areas.isError || assign.isError || clear.isError || robotsQuery.isError) && <p role="alert" className="text-sm text-[#b23e31]">{errorText(assign.error ?? clear.error ?? maps.error ?? areas.error ?? robotsQuery.error)}</p>}
    </form>
  </Modal>
  {confirming && activeRobot && <ConfirmationDialog open withReason={false} tone={confirming === 'clear' ? 'danger' : 'default'}
    title={confirming === 'clear' ? `Gỡ bản đồ khỏi ${activeRobot.robotCode}?` : `Gán bản đồ cho ${activeRobot.robotCode}?`}
    description={confirming === 'clear' ? `Robot sẽ dừng điều hướng bản đồ hiện tại và Fleet Sync sẽ từ chối báo cáo cho đến khi được gán lại bản đồ.${dispatchLine}` : `Gán ${selected ? mapShortLabel(selected.map, duplicateAreas) : ''}. Robot sẽ tự tải gói và nạp bản đồ mới. Sau khi nạp xong cần kiểm tra triển khai lại trên bản đồ này.${dispatchLine}`}
    confirmLabel={confirming === 'clear' ? 'Gỡ gán' : 'Gán bản đồ'} onConfirm={confirm} onCancel={() => setConfirming(null)}>
    <AffectedTours title="Các Tour sau sẽ không chạy được với bản đồ mới:" tours={tours} />
  </ConfirmationDialog>}
  </>
}
