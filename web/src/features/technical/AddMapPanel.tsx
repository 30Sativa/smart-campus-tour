import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { FileArchive, Upload } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import type { MapVersionItem, PhysicalRobotOption } from './api/technical'
import { areaKeyFrom, areaLabel, duplicateAreaNames, sameAreaName } from './poi-labels'
import { useNow } from '../staff/use-now'
import { mappingStartBlock, pollAgo, robotConnection, scanEligibility } from './robot-readiness'
import { apiErrorCode, errorText, isRobotStartGateCode, MAPPING_START_GATE_CODES, mappingStartBlockText, mappingText, mapUploadFieldErrors } from './technical-format'
import { useClearRobotMap, useMapAreas, useMapShortLabel, usePhysicalRobots, useStartMappingSession, useUploadMap } from './technical-hooks'
import { mappingSessionPath } from './technical-nav'

export type AddMapSource = 'upload' | 'scan'

export const NEW_AREA_VALUE = '__new__'
const AREA_KEY_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

export type AddMapPanelProps = {
  /** Active (non-retired) map versions, used to count existing versions per area in the selector. */
  activeVersions: MapVersionItem[]
  /** Opens on this tab and keeps it; without it the tab follows the area (new: scan, existing: upload). */
  initialSource?: AddMapSource
  initialAreaKey?: string
  initialRobotId?: string
  /** Closes the popup: Đóng, Escape, a finished upload, or a scan that started (just before its screen opens). */
  onClose: () => void
}

/**
 * Unified "Thêm bản đồ" popup: 1) Khu vực (single dropdown starting with "+ Khu vực mới" plus existing areas with
 * code and version count), 2) Nguồn ([Quét bằng robot] | [Tải tệp .zip]) defaulting by area, with its input,
 * 3) one action button ("Bắt đầu quét" or "Tải lên").
 */
export function AddMapPanel({
  activeVersions,
  initialSource,
  initialAreaKey,
  initialRobotId,
  onClose,
}: AddMapPanelProps) {
  const navigate = useNavigate()
  const formRef = useRef<HTMLFormElement>(null)
  const areas = useMapAreas()
  const upload = useUploadMap()
  const start = useStartMappingSession()
  const clearMap = useClearRobotMap()
  const mapLabelOf = useMapShortLabel()

  const [areaChoice, setAreaChoice] = useState<string>(initialAreaKey ?? NEW_AREA_VALUE)
  // Until the tab is pressed (or the popup was opened for one source), it follows the area: a new area is scanned,
  // an existing one gets an edited package as its next version.
  const [pickedSource, setPickedSource] = useState<AddMapSource | null>(initialSource ?? null)
  const source: AddMapSource = pickedSource ?? (areaChoice === NEW_AREA_VALUE ? 'scan' : 'upload')
  const robots = usePhysicalRobots(source === 'scan')
  const [newName, setNewName] = useState('')
  const [newKey, setNewKey] = useState('')
  const [keyEdited, setKeyEdited] = useState(false)

  const [packageFile, setPackageFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [robotId, setRobotId] = useState(initialRobotId ?? '')
  const [unassigning, setUnassigning] = useState<PhysicalRobotOption | null>(null)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())

  // The dialog focuses itself on open; move on to the first step so the keyboard starts where the eye does.
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('#add-map-area')?.focus({ preventScroll: true })
  }, [])

  const versionCountByArea = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of activeVersions) counts.set(item.map.areaKey, (counts.get(item.map.areaKey) ?? 0) + 1)
    return counts
  }, [activeVersions])

  const isNew = areaChoice === NEW_AREA_VALUE
  const uploadErrors = upload.error ? mapUploadFieldErrors(upload.error) : {}
  const selectedExistingArea = !isNew ? areas.data?.find(area => area.areaKey === areaChoice) : undefined
  const takenNameArea = isNew && newName.trim() ? areas.data?.find(area => sameAreaName(area.displayName, newName)) : undefined
  const matchingKeyArea = isNew && newKey ? areas.data?.find(area => area.areaKey === newKey) : undefined
  const duplicateNewKey = isNew && Boolean(matchingKeyArea)
  const invalidNewKey = isNew && Boolean(newKey) && !AREA_KEY_PATTERN.test(newKey)

  const areaReady = !areas.isPending && !areas.isError && (isNew
    ? Boolean(newName.trim() && newKey && !invalidNewKey && !duplicateNewKey && !takenNameArea)
    : Boolean(selectedExistingArea))

  const listedRobots = useMemo(
    () => (robots.data ?? [])
      .map(robot => ({ robot, eligibility: scanEligibility(robot) }))
      .filter((entry): entry is { robot: PhysicalRobotOption; eligibility: NonNullable<ReturnType<typeof scanEligibility>> } => entry.eligibility !== null),
    [robots.data],
  )
  const eligibleRobots = useMemo(() => listedRobots.filter(entry => entry.eligibility === 'eligible'), [listedRobots])
  const chosenRobot = eligibleRobots.find(entry => entry.robot.id === robotId)?.robot
  // Poll ages tick between list refetches, so the connection lines and the offline gate re-read the clock every second.
  const now = useNow(source === 'scan' ? 1000 : 60_000)
  const startRefusal = start.isError ? apiErrorCode(start.error) : null
  const gateRefusal = startRefusal && MAPPING_START_GATE_CODES.includes(startRefusal) ? startRefusal : null
  const startBlock = chosenRobot ? mappingStartBlock(chosenRobot, now) : null
  const startBlockCode = startBlock ?? gateRefusal
  const startBlockText = startBlockCode
    ? mappingStartBlockText(startBlockCode, chosenRobot?.lastPollAt ? pollAgo(chosenRobot.lastPollAt, now) : null)
    : null

  const fieldChanged = () => {
    upload.reset()
    start.reset()
    setRequestId(crypto.randomUUID())
  }
  const switchSource = (next: AddMapSource) => {
    setPickedSource(next)
    if (next === source) return
    fieldChanged()
  }
  const pickFile = (file: File | null | undefined) => {
    setPackageFile(file ?? null)
    fieldChanged()
  }

  const assignedMapText = (robot: PhysicalRobotOption) =>
    mapLabelOf(robot.assignedMapVersionId)
    ?? (robot.assignedAreaName && robot.assignedVersionNumber != null ? `${robot.assignedAreaName} · v${robot.assignedVersionNumber}` : robot.assignedMapKey ?? 'bản đồ hiện tại')

  const pending = source === 'upload' ? upload.isPending : start.isPending
  const canSubmit = source === 'upload'
    ? Boolean(packageFile) && areaReady && !upload.isPending
    : Boolean(chosenRobot) && !startBlock && areaReady && !start.isPending

  const missing = source === 'upload'
    ? (!packageFile ? 'Chọn tệp bản đồ (.zip).' : !areaReady && !duplicateNewKey && !takenNameArea && !invalidNewKey ? (isNew ? 'Nhập tên khu vực.' : 'Chọn khu vực.') : null)
    : (!chosenRobot ? 'Chọn robot đủ điều kiện để quét.' : !areaReady && !duplicateNewKey && !takenNameArea && !invalidNewKey ? (isNew ? 'Nhập tên khu vực.' : 'Chọn khu vực.') : null)

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    if (source === 'upload') {
      if (!packageFile) return
      const areaKey = isNew ? newKey : selectedExistingArea!.areaKey
      const areaName = isNew ? newName.trim() : selectedExistingArea!.displayName
      upload.mutate({ areaKey, areaName, requestId, package: packageFile }, { onSuccess: () => onClose() })
      return
    }
    if (!chosenRobot) return
    const input = isNew
      ? { requestId, robotId: chosenRobot.id, newArea: { areaKey: newKey, displayName: newName.trim() } }
      : { requestId, robotId: chosenRobot.id, areaKey: selectedExistingArea!.areaKey }
    start.mutate(input, {
      onSuccess: session => { onClose(); navigate(mappingSessionPath(session.id)) },
      // The robot changed since the list was read (key, connection, map, Tour...): read it again so the list says why.
      onError: error => {
        const code = apiErrorCode(error)
        if (code && isRobotStartGateCode(code)) void robots.refetch()
      },
    })
  }

  const segment = (active: boolean) =>
    `flex-1 cursor-pointer rounded-lg px-3 py-[5px] text-center text-[13px] font-semibold transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#5b9dc9] motion-reduce:transition-none ${active ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'text-[#5b6b7f] hover:text-[#0f172a]'}`
  const dropTone = uploadErrors.package ? 'border-[#f5c8c2] bg-[#fff4f2]' : dragging ? 'border-[#2d719e] bg-[#e3f0fa]' : 'border-[#b9cde0] bg-[#f1f8fe] hover:border-[#9cc3de]'
  const targetName = initialAreaKey && selectedExistingArea
    ? areaLabel(selectedExistingArea.displayName, selectedExistingArea.areaKey, duplicateAreaNames((areas.data ?? []).map(area => ({ areaKey: area.areaKey, name: area.displayName }))))
    : null

  return (
    <>
      <Modal open size="lg" title={mappingText.addMapTitle} description={targetName ? `Phiên bản mới cho ${targetName}` : mappingText.addMapDescription} onClose={onClose}>
        <form ref={formRef} id="add-map-form" className="grid gap-4 pt-1" onSubmit={submit}>
          {/* Bước 1: Khu vực */}
          <div>
            <label className={labelClass} htmlFor="add-map-area">Khu vực</label>
            <select
              title=""
              id="add-map-area"
              className={`${inputClass} mt-1`}
              value={areaChoice}
              disabled={areas.isPending || areas.isError}
              onChange={event => {
                const next = event.target.value
                setAreaChoice(next)
                if (next !== NEW_AREA_VALUE) {
                  setNewName('')
                  setNewKey('')
                  setKeyEdited(false)
                }
                fieldChanged()
              }}
            >
              <option value={NEW_AREA_VALUE}>{mappingText.newAreaOption}</option>
              {(areas.data ?? []).map(area => {
                const count = area.activeVersionCount ?? versionCountByArea.get(area.areaKey) ?? 0
                return (
                  <option key={area.areaKey} value={area.areaKey}>
                    {area.displayName} · {area.areaKey} ({count} phiên bản)
                  </option>
                )
              })}
            </select>
            <p className="mt-1 text-xs text-[#5b6b7f]">{mappingText.areaHint}</p>
            {areas.isPending && <p role="status" className="mt-1 text-[13px] text-[#5b6b7f]">Đang tải danh sách khu vực…</p>}
            {areas.isError && (
              <div role="alert" className="mt-1.5 space-y-2 text-[13px] text-[#b23e31]">
                <p>{errorText(areas.error)}</p>
                <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void areas.refetch()}>Tải lại danh sách khu vực</button>
              </div>
            )}
          </div>

          {isNew && (
            <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
              <div>
                <label className={labelClass} htmlFor="map-area-name">Tên khu vực</label>
                <input
                  id="map-area-name"
                  aria-invalid={Boolean(uploadErrors.areaName) || Boolean(takenNameArea)}
                  className={`${inputClass} mt-1`}
                  required
                  maxLength={150}
                  value={newName}
                  onChange={event => {
                    const value = event.target.value
                    setNewName(value)
                    if (!keyEdited) setNewKey(areaKeyFrom(value))
                    fieldChanged()
                  }}
                  placeholder="Thư viện tầng 1"
                />
                {takenNameArea ? (
                  <p role="alert" className="mt-1 text-xs text-[#b23e31]">
                    Đã có khu vực tên {takenNameArea.displayName} ({takenNameArea.areaKey}). Chọn khu vực đó trong danh sách hoặc đặt tên khác.
                  </p>
                ) : uploadErrors.areaName && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{uploadErrors.areaName}</p>}
              </div>
              <div>
                <label className={labelClass} htmlFor="map-area-key">Mã khu vực</label>
                <input
                  id="map-area-key"
                  aria-describedby="map-area-key-help"
                  aria-invalid={Boolean(uploadErrors.areaKey) || duplicateNewKey || invalidNewKey}
                  className={`${inputClass} mt-1 font-mono`}
                  required
                  maxLength={80}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  value={newKey}
                  onChange={event => { setNewKey(event.target.value); setKeyEdited(true); fieldChanged() }}
                  placeholder="thu-vien-tang-1"
                />
                <p id="map-area-key-help" className="mt-1 text-xs text-[#5b6b7f]">Tự sinh từ tên, có thể sửa.</p>
              </div>
              {uploadErrors.areaKey && <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">{uploadErrors.areaKey}</p>}
              {invalidNewKey && <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">Mã khu vực chỉ gồm chữ thường không dấu, số và dấu gạch nối.</p>}
              {duplicateNewKey && matchingKeyArea !== takenNameArea && (
                <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">
                  Mã khu vực đã tồn tại ({matchingKeyArea?.displayName} · {matchingKeyArea?.areaKey}). Chọn khu vực đó trong danh sách hoặc sửa mã.
                </p>
              )}
            </div>
          )}

          {/* Bước 2: Nguồn, mặc định theo khu vực */}
          <fieldset>
            <legend className={labelClass}>Nguồn</legend>
            <div className="mt-1 flex gap-0.5 rounded-[10px] bg-[#eef2f6] p-[3px]">
              <label className={segment(source === 'scan')}>
                <input className="sr-only" type="radio" name="add-map-source" checked={source === 'scan'} onChange={() => switchSource('scan')} />
                {mappingText.sourceScan}
              </label>
              <label className={segment(source === 'upload')}>
                <input className="sr-only" type="radio" name="add-map-source" checked={source === 'upload'} onChange={() => switchSource('upload')} />
                {mappingText.sourceUpload}
              </label>
            </div>
          </fieldset>

          {source === 'upload' ? (
            <div>
              <p className="mb-2 text-xs text-[#334155]">{isNew ? mappingText.uploadNoteNewArea : mappingText.uploadNoteExistingArea}</p>
              <span className={labelClass} id="map-package-label">Tệp bản đồ (.zip)</span>
              <label
                htmlFor="map-package"
                onDragOver={event => { event.preventDefault(); setDragging(true) }}
                onDragLeave={() => setDragging(false)}
                onDrop={event => { event.preventDefault(); setDragging(false); pickFile(event.dataTransfer.files?.[0]) }}
                className={`mt-1 grid cursor-pointer justify-items-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed px-4 py-[22px] text-center transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#5b9dc9] motion-reduce:transition-none ${dropTone}`}
              >
                <span className="grid size-10 place-items-center rounded-xl bg-white text-[#2d719e] ring-1 ring-[#d9e9f5]">
                  {packageFile ? <FileArchive size={19} aria-hidden="true" /> : <Upload size={19} aria-hidden="true" />}
                </span>
                {packageFile
                  ? <><span className="block max-w-full truncate text-[13.5px] font-semibold text-[#0f172a]">{packageFile.name}</span><span className="text-xs text-[#5b6b7f]">{formatSize(packageFile.size)} · bấm để chọn tệp khác</span></>
                  : <><span className="text-[13.5px] font-semibold text-[#0f172a]">Kéo thả tệp .zip vào đây</span><span className="text-xs text-[#5b6b7f]">hoặc</span><span aria-hidden="true" className={buttonClass('secondary', 'sm')}>Chọn tệp bản đồ</span></>}
                <input id="map-package" aria-labelledby="map-package-label" aria-describedby="map-package-help" aria-invalid={Boolean(uploadErrors.package)} className="sr-only" required type="file" accept=".zip,application/zip" onChange={event => pickFile(event.target.files?.[0])} />
              </label>
              {uploadErrors.package && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{uploadErrors.package}</p>}
              <p id="map-package-help" className="mt-1 text-xs text-[#5b6b7f]">{mappingText.zipHint}</p>
            </div>
          ) : (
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
                            {assignedLabel && <span className="block text-xs text-[#64748b]">Đang gán {assignedLabel}</span>}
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
                        {eligibility === 'not_connected' && <span className="shrink-0 text-xs font-semibold text-[#64748b]">{mappingText.scanReason.not_connected}</span>}
                        {eligibility === 'in_tour' && <span className="shrink-0 text-xs font-semibold text-[#64748b]">{mappingText.scanReason.in_tour}</span>}
                        {eligibility === 'scanning' && <span className="shrink-0 text-xs font-semibold text-[#64748b]">{mappingText.scanReason.scanning}</span>}
                      </div>
                    )
                  })}
                </div>
              )}
            </fieldset>
          )}

          {source === 'upload' && uploadErrors.form && (
            <p role="alert" className="rounded-lg bg-[#fff4f2] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{uploadErrors.form}</p>
          )}
          {source === 'scan' && start.isError && !gateRefusal && (
            <p role="alert" className="rounded-lg bg-[#fff4f2] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{errorText(start.error)}</p>
          )}

          {/* Bước 3: Một nút hành động */}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#f1f5f9] pt-3.5">
            {source === 'scan' && startBlockText
              ? <p role="alert" className="mr-auto text-xs font-semibold text-[#b23e31]">{startBlockText}</p>
              : missing && <p className="mr-auto text-xs text-[#5b6b7f]">{missing}</p>}
            <button type="submit" className={buttonClass('primary')} disabled={!canSubmit}>
              {source === 'upload'
                ? (pending ? mappingText.uploadingAction : mappingText.uploadAction)
                : (pending ? mappingText.starting : mappingText.start)}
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
