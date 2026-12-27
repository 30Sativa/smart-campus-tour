import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeft, Bot, LoaderCircle, Plus } from 'lucide-react'
import { PageHeader } from '../../components/ui/ConsolePrimitives'
import { Modal } from '../../components/ui/Drawer'
import { EmptyState } from '../../components/ui/EmptyState'
import { Notice } from '../../components/ui/Notice'
import { CopyButton } from '../../components/ui/CopyButton'
import { formatDateTime } from '../../components/ui/date-time'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { RobotCredentialPanel } from '../../features/technical/RobotCredentialPanel'
import { RobotMapAssignmentModal } from '../../features/technical/RobotMapAssignmentModal'
import { DeploymentCheckModal } from '../../features/technical/DeploymentCheckForm'
import { RobotDetailModal } from '../../features/technical/RobotSetupModal'
import { onlineRobotsFirst } from '../../features/technical/robot-order'
import { isBusy, isHeld, isReady, runsTour, SETUP_REFRESH_MS, SETUP_STEP } from '../../features/technical/robot-setup-helpers'
import { techTable } from '../../features/technical/tech-table'
import { WizardPane, WizardSteps } from '../../features/technical/TechnicalDialogParts'
import { returnStripText, robotNameHint, robotRegistrationText } from '../../features/technical/robot-text'
import { mappingSessionPath, returnTarget, technicalReturnPath } from '../../features/technical/technical-nav'
import { SlidingSwitch, TechPanelHead, TechnicalPage, techGhostButtonClass, techLineButtonClass, techPanelClass } from '../../features/technical/TechnicalUi'
import { errorText } from '../../api/error-text'
import { ToneBadge } from '../../components/ui/ToneBadge'
import type { PhysicalRobotOption, PhysicalRobotRegistration } from '../../features/robots/api/robots'
import { useAllPhysicalRobots } from '../../features/robots/hooks'
import { useAllMapVersions, useMapShortLabel } from '../../features/maps/hooks'
import { usePoiProposals } from '../../features/pois/hooks'
import { useRegisterPhysicalRobot } from '../../features/technical/robot-hooks'
import { usePoiVerificationQueue } from '../../features/technical/poi-check-hooks'
import { useRouteTestQueue, useSubmittedRoutes } from '../../features/technical/route-test-hooks'
import { BridgeLine, ConnectionLine, RobotReadinessCell, WrongMapLine } from '../../features/technical/RobotStatusLines'

type RobotFilter = 'active' | 'deactivated' | 'all'
const filterCountText: Record<RobotFilter, string> = { active: 'đang dùng', deactivated: 'ngừng sử dụng', all: 'trong hệ thống' }

type Dialog =
  | { view: 'detail' | 'map' | 'credential'; robotId: string; mapVersionId?: string }
  | { view: 'deployCheck'; robotId: string; mapVersionId: string }
  | { view: 'pickRobotForMap'; mapVersionId: string }

/**
 * Registered robots: the table answers "is it connected, is it ready on its map"; everything else about one robot
 * lives in its setup dialog, which the map and key dialogs replace and then return to.
 */
export default function TechnicalRobotsPage() {
  const mapLabelOf = useMapShortLabel()
  const [filter, setFilter] = useState<RobotFilter>('active')
  const showDeactivated = filter === 'deactivated'
  const [registering, setRegistering] = useState(false)
  // `?robot=<id or code>` opens that robot's setup; with `&mapVersion=<version>` (or the older `&map=`) it opens the map
  // dialog with that version chosen. With only `&mapVersion=<version>`, it opens the robot picker with that version chosen.
  const [searchParams, setSearchParams] = useSearchParams()
  const [dialog, setDialog] = useState<Dialog | null>(() => {
    const robotId = searchParams.get('robot')
    const mapVersionId = searchParams.get('mapVersion') ?? searchParams.get('map') ?? undefined
    if (robotId) return { view: mapVersionId ? 'map' : 'detail', robotId, mapVersionId }
    if (mapVersionId) return { view: 'pickRobotForMap', mapVersionId }
    return null
  })
  // No realtime channel carries robot status: while a setup is open it refreshes every 5 s, so the MiniPC connecting
  // with its key (step 3) and the map loading (map section) show up without pressing Cập nhật trạng thái.
  const robots = useAllPhysicalRobots(dialog?.view === 'detail' ? SETUP_REFRESH_MS : false)
  // `&returnTo=` (a Technical path only) is the POI check or route test this robot is being prepared for. It stays
  // while the setup and map dialogs replace each other, and goes when the robot's dialogs close.
  const [returnTo, setReturnTo] = useState(() => technicalReturnPath(searchParams.get('returnTo')))
  // The link has done its job once its dialog closes; left in the URL, a reload would open the map step again.
  const clearLink = () => {
    if (!searchParams.has('robot') && !searchParams.has('map') && !searchParams.has('mapVersion') && !searchParams.has('returnTo')) return
    setSearchParams(current => { const next = new URLSearchParams(current); next.delete('robot'); next.delete('map'); next.delete('mapVersion'); next.delete('returnTo'); return next }, { replace: true })
  }
  // By id (or the code a link carried), so an open dialog follows refetches (row version, assignment, connection).
  const selected = dialog && 'robotId' in dialog
    ? (robots.data?.find(robot => robot.id === dialog.robotId) ?? robots.data?.find(robot => robot.robotCode === dialog.robotId))
    : undefined
  const showDetail = () => { clearLink(); setDialog(current => current && 'robotId' in current ? { view: 'detail', robotId: current.robotId } : null) }
  const closeDialog = () => { clearLink(); setReturnTo(null); setDialog(null) }
  const strip = selected && returnTo ? <ReturnStrip returnTo={returnTo} robot={selected} /> : undefined
  // Online robots first, sorted within what the filter kept; robots in the same connection state keep the server's order.
  const visibleRobots = robots.data && onlineRobotsFirst(robots.data.filter(robot => filter === 'all' || Boolean(robot.deactivatedAt) === showDeactivated))
  const heldCount = robots.data?.filter(robot => !robot.deactivatedAt && isHeld(robot)).length ?? 0

  return (
    <TechnicalPage>
      <PageHeader eyebrow="Giám sát" title="Robot" description="Bấm Thiết lập ở robot cần dùng → mục Bản đồ để gán, bật dẫn đường và kiểm tra triển khai."
        action={<button type="button" className={buttonClass('primary')} onClick={() => setRegistering(true)}><Plus size={15} aria-hidden="true" />Đăng ký robot</button>} />
      {heldCount > 0 && !showDeactivated && <div className="mb-3"><Notice role="none" tone="warn">{heldCount} robot đang chờ kiểm tra tại chỗ sau khi Tour kết thúc sớm hoặc lệnh được đối soát. Đến bên robot, kiểm tra, rồi bấm Thiết lập để trả robot.</Notice></div>}
      <section className={techPanelClass} aria-label="Danh sách robot vật lý">
        <TechPanelHead title="Robot vật lý"
          description={visibleRobots ? `${visibleRobots.length} robot ${filterCountText[filter]}` : undefined}
          action={<SlidingSwitch<RobotFilter> label="Lọc robot" value={filter} onChange={setFilter}
            options={[{ value: 'active', label: 'Đang dùng' }, { value: 'deactivated', label: 'Ngừng sử dụng' }, { value: 'all', label: 'Tất cả' }]} />} />
        {robots.isPending ? <p className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#64748b]" role="status" aria-busy="true"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải danh sách robot…</p> : robots.isError ? <div role="alert" className="space-y-2 p-4 text-[13px] text-[#b23e31]"><p>{errorText(robots.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void robots.refetch()}>Tải lại danh sách robot</button></div> : (
          <div className="relative overflow-x-auto"><table className={techTable.table}>
            <thead className={techTable.head}><tr><th className={techTable.th}>Robot</th><th className={techTable.th}>Kết nối</th><th className={techTable.th}>Sẵn sàng</th><th className={`${techTable.th} text-right`}><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody className={techTable.body}>
              {visibleRobots?.map(robot => <tr key={robot.id} className={techTable.row}>
                <td className={techTable.td}><span className={`${techTable.name} whitespace-nowrap`}>{robot.displayName || '-'}</span><p className={`font-mono whitespace-nowrap ${techTable.sub}`}>{robot.robotCode}</p>{filter === 'all' && robot.deactivatedAt && <p className="mt-1"><ToneBadge tone="muted">Ngừng sử dụng</ToneBadge></p>}{isHeld(robot) && <p className="mt-1"><ToneBadge tone="warn">Chờ kiểm tra tại chỗ</ToneBadge></p>}{robot.isDispatchEnabled && <p className="mt-1">{isReady(robot) ? <ToneBadge tone="info">Đã cho phép điều phối</ToneBadge> : <ToneBadge tone="warn">Cho phép điều phối · chưa sẵn sàng</ToneBadge>}</p>}{isBusy(robot) && <p className="mt-1"><ToneBadge tone="info">{robot.currentTourName ? `Đang chạy Tour ${robot.currentTourName}` : 'Đang chạy Tour'}</ToneBadge></p>}{robot.activeMappingSession && <p className="mt-1"><Link to={mappingSessionPath(robot.activeMappingSession.id)} className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]"><ToneBadge tone="info">Đang quét bản đồ {robot.activeMappingSession.areaName}</ToneBadge></Link></p>}</td>
                <td className={techTable.td}><ConnectionLine robot={robot} allRobots={robots.data} />{!robot.hostMovedToRobotId && robot.lastHostname?.trim() && <p className={`mt-0.5 ${techTable.sub}`}>MiniPC: {robot.lastHostname.trim()}</p>}<BridgeLine robot={robot} /><WrongMapLine robot={robot} /><p className={`mt-0.5 ${techTable.sub}`}>{robot.lastSyncReceivedAt ? `Dữ liệu gần nhất lúc ${formatDateTime(robot.lastSyncReceivedAt)}` : 'Chưa nhận dữ liệu'}</p></td>
                <td className={techTable.td}>{robot.readiness ? <RobotReadinessCell robot={robot} mapText={mapLabelOf(robot.readiness.mapVersionId)} /> : <span className="text-[13px] text-[#5b6b7f]">-</span>}</td>
                <td className={techTable.td}><div className="flex flex-wrap items-center gap-1 md:justify-end md:whitespace-nowrap">
                  <Link to={`/technical/monitoring?robot=${encodeURIComponent(robot.robotCode)}`} aria-label={`Giám sát ${robot.robotCode}`} className={techGhostButtonClass}>Giám sát</Link>
                  <button type="button" aria-label={`Thiết lập · Bản đồ ${robot.robotCode}`} className={techLineButtonClass} onClick={() => setDialog({ view: 'detail', robotId: robot.id })}>Thiết lập · Bản đồ</button>
                </div></td>
              </tr>)}
              {showDeactivated && !visibleRobots?.length && <tr><td colSpan={4}><EmptyState variant="empty" title="Không có robot ngừng sử dụng" /></td></tr>}
              {!showDeactivated && !visibleRobots?.length && <tr><td colSpan={4}><EmptyState variant="empty" icon={Bot} title="Chưa có robot vật lý được đăng ký." /></td></tr>}
            </tbody>
          </table></div>
        )}
      </section>
      <RegisterRobotModal open={registering} onClose={() => setRegistering(false)}
        onOpenSetup={robotId => { setRegistering(false); setFilter('active'); setDialog({ view: 'detail', robotId }) }} />
      {selected && dialog?.view === 'detail' && <RobotDetailModal robot={selected} allRobots={robots.data} strip={strip} refreshing={robots.isFetching} onRefresh={() => void robots.refetch()} onAssignMap={() => setDialog({ view: 'map', robotId: selected.id })} onManageKey={() => setDialog({ view: 'credential', robotId: selected.id })} onClose={closeDialog} />}
      {selected && dialog?.view === 'credential' && <RobotCredentialPanel robotCode={selected.robotCode} step={SETUP_STEP.identity} runningTour={runsTour(selected) ? { name: selected.currentTourName } : null} onClose={showDetail} />}
      {selected && dialog?.view === 'map' && <RobotMapAssignmentModal robot={selected} strip={strip} otherRobots={robots.data ?? []} initialMapVersionId={dialog.mapVersionId} stepNote={`${SETUP_STEP.map} trong thiết lập.`} onDeployCheck={(robot, mapVersionId) => setDialog({ view: 'deployCheck', robotId: robot.id, mapVersionId })} onClose={showDetail} />}
      {dialog?.view === 'pickRobotForMap' && <RobotMapAssignmentModal otherRobots={robots.data ?? []} initialMapVersionId={dialog.mapVersionId} onAssigned={robotId => { clearLink(); setDialog({ view: 'detail', robotId }) }} onDeployCheck={(robot, mapVersionId) => { clearLink(); setDialog({ view: 'deployCheck', robotId: robot.id, mapVersionId }) }} onClose={closeDialog} />}
      {selected && dialog?.view === 'deployCheck' && <DeploymentCheckModal robotCode={selected.robotCode} mapVersionId={dialog.mapVersionId} onClose={showDetail} />}
    </TechnicalPage>
  )
}

/**
 * The top of the setup and map dialogs when the robot page was opened from a POI check or a route test: what the robot
 * is being prepared for and the way back, which becomes the main button once the server calls the robot ready on the
 * map of that POI or route. Ready on another map is said as such: it is usually the map this dialog is about to leave.
 */
function ReturnStrip({ returnTo, robot }: { returnTo: string; robot: PhysicalRobotOption }) {
  const target = returnTarget(returnTo)
  const found = useReturnTarget(target)
  const maps = useAllMapVersions()
  const mapLabelOf = useMapShortLabel()
  const labelled = target ? { kind: target.kind, name: found?.name ?? null } : null
  const readyOn = robot.readiness?.state === 'READY' ? robot.readiness.mapVersionId : null
  const ready = Boolean(found && readyOn && readyOn === found.mapVersionId)
  const targetMap = found && maps.data?.find(item => item.map.id === found.mapVersionId)?.map
  const otherMap = target && found && readyOn && !ready
    ? returnStripText.otherMap({ kind: target.kind, name: found.name }, robot.robotCode, targetMap ? mapLabelOf(targetMap.id) : null, mapLabelOf(readyOn) ?? robot.readiness?.mapLabel ?? 'bản đồ khác')
    : null
  return (
    <div role="note" aria-label="Quay lại" className={`mb-3 flex flex-wrap items-center gap-x-1 gap-y-2 rounded-lg px-3 py-2 text-[13px] ${ready ? 'bg-[#f0fdf4] text-[#166534]' : 'bg-[#eff6ff] text-[#1e293b]'}`}>
      {ready
        ? <Link to={returnTo} className={buttonClass('secondary', 'sm')}><ArrowLeft size={13} aria-hidden="true" />{returnStripText.ready(labelled)}</Link>
        : <><span>{otherMap ?? returnStripText.preparing(labelled)} ·</span> <Link to={returnTo} className="font-semibold text-[#285c7d] underline-offset-2 hover:underline">{returnStripText.back(labelled)}</Link></>}
    </div>
  )
}

/** The POI or route and its map version, from the lists the POI and route-test pages already load; null when it is not found. */
function useReturnTarget(target: { kind: 'poi' | 'route'; id: string } | null): { name: string; mapVersionId: string } | null {
  const poiQueue = usePoiVerificationQueue()
  const poiProposals = usePoiProposals()
  const routeQueue = useRouteTestQueue()
  const routes = useSubmittedRoutes()
  if (!target) return null
  if (target.kind === 'poi') {
    const revision = poiQueue.data?.find(item => item.proposalId === target.id)?.revision ?? poiProposals.data?.find(item => item.id === target.id)?.revision
    return revision ? { name: revision.name, mapVersionId: revision.mapVersionId } : null
  }
  const route = routeQueue.data?.find(item => item.revisionId === target.id) ?? routes.data?.data.find(item => item.revisionId === target.id)
  return route ? { name: route.name, mapVersionId: route.mapVersionId } : null
}

/**
 * ADR-0085: Technical Staff give the name only; the server allocates the code. After saving, the dialog shows that code
 * to copy and label on the robot, and opens the new robot's setup from there.
 */
function RegisterRobotModal({ open, onClose, onOpenSetup }: { open: boolean; onClose: () => void; onOpenSetup: (robotId: string) => void }) {
  const register = useRegisterPhysicalRobot()
  const [displayName, setDisplayName] = useState('')
  const [registered, setRegistered] = useState<PhysicalRobotRegistration | null>(null)
  const reset = () => {
    register.reset()
    setDisplayName('')
    setRegistered(null)
  }
  const close = () => {
    if (register.isPending) return
    reset()
    onClose()
  }
  const openSetup = (robotId: string) => {
    reset()
    onOpenSetup(robotId)
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (register.isPending) return
    register.mutate({ displayName: displayName.trim() }, { onSuccess: setRegistered })
  }

  // Lucian #042: two steps in one dialog, the name and then the code the server allocated; the line fills as it moves on.
  const steps = <WizardSteps label="Các bước đăng ký" steps={['Đặt tên', 'Nhận mã']} current={registered ? 1 : 0} />
  if (registered) {
    return <Modal open={open} title={robotRegistrationText.doneTitle} description={registered.displayName ? `Robot ${registered.displayName}.` : undefined} onClose={close}
      footer={<div className="flex justify-end gap-2"><button type="button" className={buttonClass('secondary')} onClick={close}>Đóng</button><button type="button" className={buttonClass('primary')} onClick={() => openSetup(registered.id)}>Mở thiết lập</button></div>}>
      <div className="space-y-3">
        {steps}
        <WizardPane>
          <div className="space-y-3">
            <section aria-label="Mã robot" className="flex flex-col items-center gap-2 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
              <p className="text-[12px] font-medium text-[#64748b]">Mã robot</p>
              <p className="break-all font-mono text-[28px] font-semibold leading-tight text-[#0f172a]">{registered.robotCode}</p>
              <CopyButton text={registered.robotCode} label="Sao chép mã" />
            </section>
            <p className="text-[13px] text-[#334155]">{robotRegistrationText.doneNext}</p>
          </div>
        </WizardPane>
      </div>
    </Modal>
  }

  return <Modal open={open} title="Đăng ký robot" description="Tạo danh tính robot vật lý trong hệ thống." onClose={close}
    footer={<div className="flex justify-end gap-2"><button type="button" className={buttonClass('secondary')} onClick={close}>Quay lại</button><button type="submit" form="physical-robot-form" className={buttonClass('primary')} disabled={register.isPending || !displayName.trim()}>{register.isPending ? 'Đang đăng ký…' : 'Đăng ký robot'}</button></div>}>
    <div className="space-y-3.5">
      {steps}
      <form id="physical-robot-form" className="space-y-3.5" onSubmit={submit}>
        <p className="text-[13px] text-[#334155]">{robotRegistrationText.codeNote}</p>
        <div><label className={labelClass} htmlFor="physical-robot-name">Tên robot</label><input id="physical-robot-name" className={`${inputClass} mt-1`} required maxLength={150} disabled={register.isPending} value={displayName} onChange={event => { setDisplayName(event.target.value); if (!register.isPending) register.reset() }} placeholder="Ví dụ: Robot hướng dẫn 1" aria-describedby="physical-robot-name-hint" /><p id="physical-robot-name-hint" className="mt-1 text-xs text-[#64748b]">{robotNameHint}</p></div>
        {register.error && <Notice tone="danger">{errorText(register.error)}</Notice>}
        <p className="text-[12.5px] leading-5 text-[#64748b]">Đăng ký tạo danh tính robot trong hệ thống. Thiết lập kết nối ROS 2 được thực hiện riêng trên robot.</p>
      </form>
    </div>
  </Modal>
}
