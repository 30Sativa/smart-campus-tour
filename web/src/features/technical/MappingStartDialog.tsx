import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { areaKeyFrom, areaLabel, duplicateAreaNames, sameAreaName } from './poi-labels'
import { errorText, mappingText } from './technical-format'
import { useMapAreas, usePhysicalRobots, useStartMappingSession } from './technical-hooks'
import { mappingSessionPath } from './technical-nav'
import { scanEligibility } from './robot-readiness'

const NEW_AREA = '__new__'

/** "Quét bằng robot": an area (existing or new) and a robot, then the session screen. */
export function MappingStartDialog({ initialRobotId, initialAreaKey, onClose }: { initialRobotId?: string; initialAreaKey?: string; onClose: () => void }) {
  const navigate = useNavigate()
  const areas = useMapAreas()
  const robots = usePhysicalRobots()
  const start = useStartMappingSession()
  const [areaChoice, setAreaChoice] = useState(initialAreaKey ?? '')
  const [newName, setNewName] = useState('')
  const [newKey, setNewKey] = useState('')
  const [keyEdited, setKeyEdited] = useState(false)
  const [robotId, setRobotId] = useState(initialRobotId ?? '')
  // One request per filled form: a retry of the same choice replays it, a changed field is a new request.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const listed = (robots.data ?? []).map(robot => ({ robot, eligibility: scanEligibility(robot) })).filter(item => item.eligibility !== null)
  const eligible = listed.filter(item => item.eligibility === 'eligible')
  const chosenRobot = eligible.find(item => item.robot.id === robotId)?.robot
  const isNew = areaChoice === NEW_AREA
  const duplicates = duplicateAreaNames((areas.data ?? []).map(area => ({ areaKey: area.areaKey, name: area.displayName })))
  const takenName = isNew && newName.trim() ? areas.data?.find(area => sameAreaName(area.displayName, newName)) : undefined
  const takenKey = isNew && newKey ? areas.data?.find(area => area.areaKey === newKey) : undefined
  const areaReady = isNew ? Boolean(newName.trim() && newKey && !takenName && !takenKey) : Boolean(areas.data?.some(area => area.areaKey === areaChoice))
  const changed = () => { start.reset(); setRequestId(crypto.randomUUID()) }
  const close = () => { if (!start.isPending) onClose() }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!chosenRobot || !areaReady || start.isPending) return
    const input = isNew
      ? { requestId, robotId: chosenRobot.id, newArea: { areaKey: newKey, displayName: newName.trim() } }
      : { requestId, robotId: chosenRobot.id, areaKey: areaChoice }
    start.mutate(input, { onSuccess: session => navigate(mappingSessionPath(session.id)) })
  }
  return (
    <Modal open title={mappingText.startTitle} description={mappingText.startDescription} onClose={close}
      footer={<div className="flex justify-end gap-2">
        <button type="button" className={buttonClass('secondary')} onClick={close}>Quay lại</button>
        <button type="submit" form="mapping-start-form" className={buttonClass('primary')} disabled={!chosenRobot || !areaReady || start.isPending}>{start.isPending ? mappingText.starting : mappingText.start}</button>
      </div>}>
      <form id="mapping-start-form" className="space-y-4" onSubmit={submit}>
        <div>
          <label className={labelClass} htmlFor="scan-area">Khu vực</label>
          <select title="" id="scan-area" className={`${inputClass} mt-1`} required value={areaChoice} disabled={areas.isPending}
            onChange={event => { setAreaChoice(event.target.value); changed() }}>
            <option value="">Chọn khu vực</option>
            {(areas.data ?? []).map(area => <option key={area.areaKey} value={area.areaKey}>{areaLabel(area.displayName, area.areaKey, duplicates)}</option>)}
            <option value={NEW_AREA}>{mappingText.newArea}</option>
          </select>
          {areas.isError && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{errorText(areas.error)}</p>}
          {!isNew && areaChoice && <p className="mt-1 text-xs text-[#64748b]">Bản đồ quét xong thành phiên bản mới của khu vực này.</p>}
        </div>
        {isNew && <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
          <div><label className={labelClass} htmlFor="scan-area-name">Tên khu vực</label>
            <input id="scan-area-name" className={`${inputClass} mt-1`} required maxLength={150} value={newName} placeholder="Thư viện tầng 1" aria-invalid={Boolean(takenName)}
              onChange={event => { setNewName(event.target.value); if (!keyEdited) setNewKey(areaKeyFrom(event.target.value)); changed() }} />
            {takenName && <p role="alert" className="mt-1 text-xs text-[#b23e31]">Đã có khu vực tên {takenName.displayName} ({takenName.areaKey}). Chọn khu vực đó trong danh sách hoặc đặt tên khác.</p>}</div>
          <div><label className={labelClass} htmlFor="scan-area-key">Mã khu vực</label>
            <input id="scan-area-key" className={`${inputClass} mt-1 font-mono`} required maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={newKey} placeholder="thu-vien-tang-1" aria-invalid={Boolean(takenKey)}
              onChange={event => { setNewKey(event.target.value); setKeyEdited(true); changed() }} />
            <p className="mt-1 text-xs text-[#64748b]">Tự tạo từ tên, có thể sửa.</p></div>
          {takenKey && takenKey !== takenName && <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">Mã khu vực đã tồn tại: {takenKey.displayName} · {takenKey.areaKey}.</p>}
        </div>}
        <fieldset>
          <legend className={labelClass}>Robot</legend>
          <p className="text-xs text-[#64748b]">{mappingText.robotHint}</p>
          {robots.isPending ? <p role="status" className="mt-2 text-[13px] text-[#64748b]">Đang tải danh sách robot…</p>
            : robots.isError ? <p role="alert" className="mt-2 text-[13px] text-[#b23e31]">{errorText(robots.error)}</p>
              : <div className="mt-2 space-y-1.5">
                {!eligible.length && <p role="status" className="text-[13px] text-[#334155]">{mappingText.noEligibleRobot}</p>}
                {listed.map(({ robot, eligibility }) => {
                  const disabled = eligibility !== 'eligible'
                  return (
                    <label key={robot.id} className={`flex min-h-10 items-center gap-2.5 rounded-lg border px-3 text-[13px] ${disabled ? 'cursor-not-allowed border-[#e2e8f0] bg-[#f8fafc] text-[#64748b]' : 'cursor-pointer border-[#e2e8f0] text-[#334155] hover:bg-[#fafcfe] has-[:checked]:border-[#2563eb] has-[:checked]:bg-[#eff6ff]'}`}>
                      <input type="radio" name="scan-robot" value={robot.id} disabled={disabled} checked={robotId === robot.id} className="size-4 accent-[#2563eb]"
                        onChange={() => { setRobotId(robot.id); changed() }} />
                      <span className="min-w-0 flex-1"><span className="font-semibold">{robot.displayName || robot.robotCode}</span> <span className="font-mono text-xs">{robot.robotCode}</span></span>
                      {eligibility === 'assigned' && <span className="text-xs font-semibold text-[#64748b]">{mappingText.unassignFirst}</span>}
                    </label>
                  )
                })}
              </div>}
        </fieldset>
        {start.isError && <p role="alert" className="rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{errorText(start.error)}</p>}
      </form>
    </Modal>
  )
}
