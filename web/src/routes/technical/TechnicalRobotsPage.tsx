import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeft, Bot, Check, ClipboardCheck, Copy, KeyRound, LoaderCircle, Map as MapIcon, Pencil, Plus, ShieldCheck } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { PageHeader, RefreshButton } from '../../components/ui/ConsolePrimitives'
import { Modal } from '../../components/ui/Drawer'
import { copyWithNotice } from '../../components/ui/clipboard'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { LiveDot, SetupSteps, SlidingSwitch, TechPanelHead, TechnicalPage, ToneBadge, techPanelClass, type SetupStep } from '../../features/technical/TechnicalUi'
import { techTable } from '../../features/technical/tech-table'
import { useActivateRobot, useAllMapVersions, useAllPhysicalRobots, useAssignRobotMap, useClearRobotMap, useDeactivateRobot, useMapAreas, useMapShortLabel, useMapVersions, usePoiProposals, usePoiVerificationQueue, useRegisterPhysicalRobot, useRefetchRobotMapData, useReleaseRobotInspection, useReloadRobotMap, useRenamePhysicalRobot, useRobotAffectedTours, useRobotCredential, useRobotCredentialChange, useRouteTestQueue, useSetRobotDispatch, useSubmittedRoutes } from '../../features/technical/technical-hooks'
import type { MapVersionItem, PhysicalRobotConnectionStatus, PhysicalRobotOption, PhysicalRobotRegistration, RobotAffectedTour, RobotCredentialSecret, RobotCredentialView, RobotReadinessNextStep } from '../../features/technical/api/technical'
import { apiErrorCode, isHostMoved, isStaleRobotMapAssignment, hostMovedText, robotMapReloadedText, connectionStatusLabel, credentialStatusLine, credentialText, deploymentStepText, dispatchText, errorText, mapLoadStatusText, mapLoadTooSlow, mappingText, releaseInspectionError, reportedMapText, returnStripText, robotNameHint, robotRegistrationText, robotRenameErrorText, runningTourText, setupText, wrongMapText } from '../../features/technical/technical-format'
import { mappingSessionPath, returnTarget, technicalReturnPath } from '../../features/technical/technical-nav'
import { formatDateTime, formatTime } from '../../components/ui/date-time'
import { useNow } from '../../features/staff/use-now'
import { EmptyState } from '../../components/ui/EmptyState'
import { areaLabel, duplicateAreaNames, mapCheckLabel, mapShortLabel } from '../../features/technical/poi-labels'
import { DeploymentCheckForm } from '../../features/technical/DeploymentCheckForm'
import { ReadinessBadge } from '../../features/technical/ReadinessBadge'
import { RobotCredentialPanel } from './RobotCredentialPanel'
import { CopyValue, KeyLeaveDialog, MiniPcSetupScript, type MiniPcSetup } from '../../features/technical/MiniPcSetupScript'
import { Notice } from '../../components/ui/Notice'

const connectionTone: Record<PhysicalRobotConnectionStatus, 'ok' | 'warn' | 'danger'> = {
  UNCONFIRMED: 'warn', CONNECTED: 'ok', DISCONNECTED: 'danger', AWAITING_DATA: 'warn', WRONG_MAP: 'warn',
}

function ConnectionBadge({ robot }: { robot: PhysicalRobotOption }) {
  const status = robot.connectionStatus in connectionTone ? robot.connectionStatus : 'UNCONFIRMED'
  return <ToneBadge tone={connectionTone[status]}>{connectionStatusLabel(status)}</ToneBadge>
}

/** The connection in the list: a breathing dot while the robot reports, the state in words, red only when lost (calm when the MiniPC moved). */
function ConnectionLine({ robot, allRobots }: { robot: PhysicalRobotOption; allRobots?: PhysicalRobotOption[] }) {
  if (isHostMoved(robot)) {
    return <span className="flex items-center gap-2 font-semibold text-[#475569]"><LiveDot live={false} />{hostMovedText(robot, allRobots)}</span>
  }
  const status = robot.connectionStatus in connectionTone ? robot.connectionStatus : 'UNCONFIRMED'
  return <span className={`flex items-center gap-2 font-semibold ${connectionTone[status] === 'danger' ? 'text-[#b23e31]' : 'text-[#2d3748]'}`}><LiveDot live={status === 'CONNECTED'} />{connectionStatusLabel(status)}</span>
}

/** WRONG_MAP: the robot is not silent, its reports name another map; said instead of "Mất kết nối". */
function WrongMapLine({ robot, className }: { robot: PhysicalRobotOption; className?: string }) {
  if (robot.connectionStatus !== 'WRONG_MAP' || !robot.lastRejectedReport) return null
  return <p className={className ?? 'mt-0.5 text-[11.5px] text-amber-800'}>{wrongMapText(robot.lastRejectedReport, robot.assignedMapKey)}</p>
}

const holdingTourEnded = (robot: PhysicalRobotOption) => !robot.currentTourId || robot.currentTourState === 'COMPLETED' || robot.currentTourState === 'CANCELLED'
/**
 * Held means waiting for an on-site release (ADR-0043 D13): flagged by End Early or Reconcile, or still claimed by a
 * Tour that has ended. Start also claims the robot, so a robot in a Tour that is still going is busy, not held.
 */
const isHeld = (robot: PhysicalRobotOption) => robot.needsInspection || (Boolean(robot.currentTourId) && holdingTourEnded(robot))
const isBusy = (robot: PhysicalRobotOption) => Boolean(robot.currentTourId) && !isHeld(robot)
const isReady = (robot: PhysicalRobotOption) => robot.readiness?.state === 'READY'
/**
 * The server's condition for refusing a map, activation or key change (round 6): the Tour holding the robot is RUNNING.
 * Unlike isBusy it stays true for a robot also waiting for inspection, as after a Reconcile until End Early.
 */
const runsTour = (robot: PhysicalRobotOption) => robot.currentTourState === 'RUNNING'
/**
 * Round 5 (W2): the server refuses a map change, deactivation and a new key while the robot runs a Tour; the line under
 * each refused button says so. Null when the robot is not running a Tour.
 */
const runningTourLine = (robot: PhysicalRobotOption) => runsTour(robot) ? runningTourText.blocked(robot.currentTourName) : null
/** Why a map cannot be assigned now: a running Tour, or a scan the robot is running (the server answers ROBOT_MAPPING). */
const mapBlockedLine = (robot: PhysicalRobotOption) => runningTourLine(robot) ?? (robot.activeMappingSession ? mappingText.assignLocked : null)

function RunningTourLine({ text }: { text: string | null }) {
  return text ? <p role="status" className="text-[13px] text-amber-800">{text}</p> : null
}

type Dialog = { view: 'detail' | 'map' | 'credential'; robotId: string; mapVersionId?: string }

/**
 * Registered robots: the table answers "is it connected, is it ready on its map"; everything else about one robot
 * lives in its setup dialog, which the map and key dialogs replace and then return to.
 */
export default function TechnicalRobotsPage() {
  const mapLabelOf = useMapShortLabel()
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [registering, setRegistering] = useState(false)
  // `?robot=<id>` opens that robot's setup; with `&map=<version>` it opens the map step with that version chosen,
  // so the map page and the POI and route forms can send someone straight to the one place a map is changed.
  const [searchParams, setSearchParams] = useSearchParams()
  const [dialog, setDialog] = useState<Dialog | null>(() => {
    const robotId = searchParams.get('robot')
    const mapVersionId = searchParams.get('map') ?? undefined
    return robotId ? { view: mapVersionId ? 'map' : 'detail', robotId, mapVersionId } : null
  })
  // No realtime channel carries robot status: while a setup is open it refreshes every 5 s, so the MiniPC connecting
  // with its key (step 3) and the map loading (map section) show up without pressing Cập nhật trạng thái.
  const robots = useAllPhysicalRobots(dialog?.view === 'detail' ? SETUP_REFRESH_MS : false)
  // `&returnTo=` (a Technical path only) is the POI check or route test this robot is being prepared for. It stays
  // while the setup and map dialogs replace each other, and goes when the robot's dialogs close.
  const [returnTo, setReturnTo] = useState(() => technicalReturnPath(searchParams.get('returnTo')))
  // The link has done its job once its dialog closes; left in the URL, a reload would open the map step again.
  const clearLink = () => {
    if (!searchParams.has('robot') && !searchParams.has('map') && !searchParams.has('returnTo')) return
    setSearchParams(current => { const next = new URLSearchParams(current); next.delete('robot'); next.delete('map'); next.delete('returnTo'); return next }, { replace: true })
  }
  // By id, so an open dialog follows refetches (row version, assignment, connection).
  const selected = robots.data?.find(robot => robot.id === dialog?.robotId)
  const showDetail = () => { clearLink(); setDialog(current => current && { view: 'detail', robotId: current.robotId }) }
  const closeDialog = () => { clearLink(); setReturnTo(null); setDialog(null) }
  const strip = selected && returnTo ? <ReturnStrip returnTo={returnTo} robot={selected} /> : undefined
  const visibleRobots = robots.data?.filter(robot => Boolean(robot.deactivatedAt) === showDeactivated)
  const deactivatedCount = robots.data?.filter(robot => robot.deactivatedAt).length ?? 0
  const heldCount = robots.data?.filter(robot => !robot.deactivatedAt && isHeld(robot)).length ?? 0

  return (
    <TechnicalPage>
      <PageHeader eyebrow="Giám sát" title="Robot" description="Đăng ký robot, cài Danh tính MiniPC, gán bản đồ và kiểm tra triển khai. Bấm Giám sát để xem số liệu của robot, Thiết lập để làm các bước còn thiếu."
        action={<button type="button" className={buttonClass('primary')} onClick={() => setRegistering(true)}><Plus size={15} aria-hidden="true" />Đăng ký robot</button>} />
      {heldCount > 0 && !showDeactivated && <div className="mb-3"><Notice role="none" tone="warn">{heldCount} robot đang chờ kiểm tra tại chỗ sau khi Tour kết thúc sớm hoặc lệnh được đối soát. Đến bên robot, kiểm tra, rồi bấm Thiết lập để trả robot.</Notice></div>}
      <section className={techPanelClass} aria-label="Danh sách robot vật lý">
        <TechPanelHead title="Robot vật lý"
          description={visibleRobots ? `${visibleRobots.length} robot ${showDeactivated ? 'ngừng sử dụng' : 'đang sử dụng'}` : undefined}
          action={<>
            <SlidingSwitch<'active' | 'deactivated'> label="Lọc robot" value={showDeactivated ? 'deactivated' : 'active'} onChange={value => setShowDeactivated(value === 'deactivated')}
              options={[{ value: 'active', label: 'Đang sử dụng' }, { value: 'deactivated', label: `Ngừng sử dụng (${deactivatedCount})` }]} />
            {!robots.isPending && !robots.isError && <RefreshButton refreshing={robots.isFetching} onClick={() => void robots.refetch()} />}
          </>} />
        {robots.isPending ? <p className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#64748b]" role="status" aria-busy="true"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải danh sách robot…</p> : robots.isError ? <div role="alert" className="space-y-2 p-4 text-[13px] text-[#b23e31]"><p>{errorText(robots.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void robots.refetch()}>Tải lại danh sách robot</button></div> : (
          <div className="relative overflow-x-auto"><table className={techTable.table}>
            <thead className={techTable.head}><tr><th className={techTable.th}>Robot</th><th className={techTable.th}>Kết nối</th><th className={techTable.th}>Sẵn sàng</th><th className={`${techTable.th} text-right`}>Thao tác</th></tr></thead>
            <tbody className={techTable.body}>
              {visibleRobots?.map(robot => <tr key={robot.id} className={techTable.row}>
                <td className={techTable.td}><span className={`${techTable.name} whitespace-nowrap`}>{robot.displayName || '-'}</span><p className={`font-mono whitespace-nowrap ${techTable.sub}`}>{robot.robotCode}</p>{isHeld(robot) && <p className="mt-1"><ToneBadge tone="warn">Chờ kiểm tra tại chỗ</ToneBadge></p>}{robot.isDispatchEnabled && <p className="mt-1">{isReady(robot) ? <ToneBadge tone="info">Đã cho phép điều phối</ToneBadge> : <ToneBadge tone="warn">Cho phép điều phối · chưa sẵn sàng</ToneBadge>}</p>}{isBusy(robot) && <p className="mt-1"><ToneBadge tone="info">{robot.currentTourName ? `Đang chạy Tour ${robot.currentTourName}` : 'Đang chạy Tour'}</ToneBadge></p>}{robot.activeMappingSession && <p className="mt-1"><Link to={mappingSessionPath(robot.activeMappingSession.id)} className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]"><ToneBadge tone="info">Đang quét bản đồ {robot.activeMappingSession.areaName}</ToneBadge></Link></p>}</td>
                <td className={techTable.td}><ConnectionLine robot={robot} allRobots={robots.data} />{!robot.hostMovedToRobotId && robot.lastHostname?.trim() && <p className={`mt-0.5 ${techTable.sub}`}>MiniPC: {robot.lastHostname.trim()}</p>}<WrongMapLine robot={robot} /><p className={`mt-0.5 ${techTable.sub}`}>Dữ liệu gần nhất: {formatDateTime(robot.lastSyncReceivedAt)}</p></td>
                <td className={techTable.td}>{robot.readiness ? <RobotReadinessCell robot={robot} mapText={mapLabelOf(robot.readiness.mapVersionId)} /> : <span className="text-[13px] text-[#5b6b7f]">-</span>}</td>
                <td className={techTable.td}><div className="flex flex-wrap items-center gap-2 md:justify-end">
                  <Link to={`/technical/monitoring?robot=${encodeURIComponent(robot.robotCode)}`} aria-label={`Giám sát ${robot.robotCode}`} className={buttonClass('secondary', 'sm')}>Giám sát</Link>
                  <button type="button" aria-label={`Thiết lập ${robot.robotCode}`} className={buttonClass('secondary', 'sm')} onClick={() => setDialog({ view: 'detail', robotId: robot.id })}>Thiết lập</button>
                </div></td>
              </tr>)}
              {showDeactivated && !visibleRobots?.length && <tr><td colSpan={4}><EmptyState variant="empty" title="Chưa có robot ngừng sử dụng" /></td></tr>}
              {!showDeactivated && !visibleRobots?.length && <tr><td colSpan={4}><EmptyState variant="empty" icon={Bot} title="Chưa có robot vật lý được đăng ký." /></td></tr>}
            </tbody>
          </table></div>
        )}
      </section>
      <RegisterRobotModal open={registering} onClose={() => setRegistering(false)}
        onOpenSetup={robotId => { setRegistering(false); setShowDeactivated(false); setDialog({ view: 'detail', robotId }) }} />
      {selected && dialog?.view === 'detail' && <RobotDetailModal robot={selected} allRobots={robots.data} strip={strip} refreshing={robots.isFetching} onRefresh={() => void robots.refetch()} onAssignMap={() => setDialog({ view: 'map', robotId: selected.id })} onManageKey={() => setDialog({ view: 'credential', robotId: selected.id })} onClose={closeDialog} />}
      {selected && dialog?.view === 'credential' && <RobotCredentialPanel robotCode={selected.robotCode} step={SETUP_STEP.identity} runningTour={runsTour(selected) ? { name: selected.currentTourName } : null} onClose={showDetail} />}
      {selected && dialog?.view === 'map' && <RobotMapAssignmentModal robot={selected} strip={strip} otherRobots={robots.data ?? []} initialMapVersionId={dialog.mapVersionId} onClose={showDetail} />}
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

function DetailSection({ title, subject, action, children }: { title: string; subject?: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg border border-[#e2e8f0] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[13px] font-semibold text-[#0f172a]">{title}{subject && <span className="font-normal text-[#64748b]"> · {subject}</span>}</h3>{action}</div>
      {children && <div className="mt-2">{children}</div>}
    </section>
  )
}

/** A group under the setup list (Vận hành): a heading and its sections. */
function DetailGroup({ title, children }: { title: string; children: ReactNode }) {
  return <section aria-label={title} className="space-y-2"><h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#64748b]">{title}</h3>{children}</section>
}

function Facts({ items }: { items: Array<[string, ReactNode]> }) {
  return <dl className="grid gap-x-3 gap-y-1 text-[13px] sm:grid-cols-[minmax(0,10rem)_1fr]">{items.map(([label, value]) => <div key={label} className="contents"><dt className="text-[#64748b]">{label}</dt><dd className="min-w-0 break-words text-[#334155]">{value}</dd></div>)}</dl>
}


// Where the key and map dialogs sit in the setup dialog, said at their top so the setup keeps its place.
const SETUP_STEP = { identity: 'Bước 2/3', map: 'Mục Bản đồ của robot' } as const

/** The assigned map as the MiniPC needs it; null without a map. */
const miniPcSetupOf = (robot: PhysicalRobotOption, maps: MapVersionItem[] | undefined): MiniPcSetup | null =>
  robot.assignedMapVersionId && robot.assignedMapKey && robot.assignedFrameId
    ? { mapKey: robot.assignedMapKey, frameId: robot.assignedFrameId, mapVersionId: robot.assignedMapVersionId,
      ...packageOf(maps?.find(item => item.map.id === robot.assignedMapVersionId)?.map) }
    : null

/** The assigned map's ZIP and its SHA256, lowercase as the robot reports it. */
const packageOf = (map: MapVersionItem['map'] | undefined) =>
  ({ packageFileName: map?.packageFileName ?? null, packageSha256: map?.packageSha256.toLowerCase() ?? null })

type NextStep = 'key' | 'map' | 'scanning' | 'connect' | 'minipc' | 'deploy' | 'release' | null
const SETUP_REFRESH_MS = 5000

const serverStep: Record<RobotReadinessNextStep, Exclude<NextStep, null>> = {
  ASSIGN_MAP: 'map', CONFIRM_CONNECTION: 'connect', CONFIGURE_MINIPC: 'minipc', DEPLOYMENT_CHECK: 'deploy',
}

/**
 * The MiniPC key as the setup reads it. `checking` is the first load: the MiniPC step is neither done nor next until it
 * is known, so the checklist does not jump to it and back (1.5). `unknown` is a failed load.
 */
type KeyStatus = 'active' | 'missing' | 'checking' | 'unknown'
const keyStatusOf = (credential: { data?: RobotCredentialView; isPending: boolean }): KeyStatus =>
  credential.data ? (credential.data.status === 'ACTIVE' ? 'active' : 'missing') : credential.isPending ? 'checking' : 'unknown'

/**
 * The one thing to do next. Identity and connection come first: issuing a key, running robot fleet setup and the first
 * connection need no map (ADR-0092). While the key is still loading, nothing is next so the checklist does not jump to
 * map and back (1.5). Once connected (or the key failed to load), an unassigned robot goes to the Map step (matching the
 * server's ASSIGN_MAP), or waits for its scan; otherwise follow the server's `readiness.nextStep`, then the release.
 */
function nextStepOf(robot: PhysicalRobotOption, key: KeyStatus): NextStep {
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
const mainLineOf = (next: NextStep, mapText: string | null): string | null =>
  next === null ? null : next === 'deploy' ? setupText.mainLine.deploy(mapText) : setupText.mainLine[next]

/** The list's "Sẵn sàng" cell: the chip, the step to do when it is the key or the map, the server's reason under it. */
/**
 * The readiness column kept tidy: a short chip on one line, the map in grey, then the step to do and the server's
 * reason in plain text. Amber is left to the chip, so a long reason does not paint the column; the full reason stays
 * in the setup dialog.
 */
function RobotReadinessCell({ robot, mapText }: { robot: PhysicalRobotOption; mapText: string | null }) {
  const credential = useRobotCredential(robot.robotCode, !robot.deactivatedAt)
  const readiness = robot.readiness
  const map = mapText ?? readiness.mapLabel ?? null
  const mainLine = mainLineOf(nextStepOf(robot, keyStatusOf(credential)), map)
  return (
    <div className="min-w-[180px] max-w-[260px]">
      <ReadinessBadge readiness={readiness} mapText="" />
      {map && <p className={`mt-0.5 truncate ${techTable.sub}`} title={map}>{map}</p>}
      {mainLine && <p className="mt-1 text-[12.5px] font-semibold text-[#2d3748]">{mainLine}</p>}
      {readiness.state !== 'READY' && readiness.reason && <p className={`mt-0.5 line-clamp-2 ${techTable.sub}`} title={readiness.reason}>{readiness.reason}</p>}
    </div>
  )
}

function RobotDetailModal({ robot, allRobots, strip, refreshing, onRefresh, onAssignMap, onManageKey, onClose }: {
  robot: PhysicalRobotOption; allRobots?: PhysicalRobotOption[]; strip?: ReactNode; refreshing: boolean; onRefresh: () => void; onAssignMap: () => void; onManageKey: () => void; onClose: () => void
}) {
  const credential = useRobotCredential(robot.robotCode, !robot.deactivatedAt)
  const keyChange = useRobotCredentialChange(robot.robotCode)
  const mapLabelOf = useMapShortLabel()
  const [releasing, setReleasing] = useState(false)
  // What was about to happen when the one-time key would have been lost: closing, or replacing this dialog.
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  const guard = (action: () => void) => {
    if (leaving) return
    if (keyChange.secret) setLeaving(() => action)
    else action()
  }
  const close = () => guard(onClose)
  const key = keyStatusOf(credential)
  const next = nextStepOf(robot, key)
  const mainLine = mainLineOf(next, robot.readiness ? mapLabelOf(robot.readiness.mapVersionId) ?? robot.readiness.mapLabel : null)
  // The top only says where the robot stands; every button that moves the setup on lives in its step below.
  // Allowing dispatch is the next step only once setup is finished and nothing else is waiting; otherwise it stays secondary.
  // While a new key is on screen, its install is the only main button.
  const dispatchIsNext = next === null && !keyChange.secret && key !== 'checking' && isReady(robot) && !robot.isDispatchEnabled && !isHeld(robot)
  return (
    <><Modal open size="lg" title={robot.displayName || robot.robotCode} description={`Mã robot ${robot.robotCode}.`} onClose={close}
      footer={<div className="flex justify-end"><button type="button" className={buttonClass('secondary')} onClick={close}>Đóng</button></div>}>
      {strip}
      <div className="space-y-4">
        <RobotNameSection robot={robot} refreshing={refreshing} onRefresh={onRefresh} />
        {robot.deactivatedAt && <Notice role="none" tone="warn">{setupText.deactivated(formatDateTime(robot.deactivatedAt), robot.deactivationReason)}</Notice>}
        {!robot.deactivatedAt && (robot.readiness || isHeld(robot)) && <section aria-label="Trạng thái sẵn sàng" className="space-y-1 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
          {robot.readiness && <div><ReadinessBadge readiness={robot.readiness} mapText={mapLabelOf(robot.readiness.mapVersionId)} />
            {mainLine && <p className="mt-1 text-[14px] font-semibold text-[#0f172a]">{mainLine}</p>}
            {robot.readiness.state !== 'READY' && robot.readiness.reason && <p className={mainLine ? 'mt-0.5 text-xs text-[#64748b]' : 'mt-1 text-[13px] text-[#334155]'}>{robot.readiness.reason}</p>}
            {robot.readiness.state !== 'READY' && robot.readiness.detail && <p className="mt-0.5 text-xs text-[#64748b]">{robot.readiness.detail}</p>}</div>}
          {isHeld(robot) && <p className="text-[13px] font-semibold text-amber-800">{setupText.held}</p>}
        </section>}
        {!robot.deactivatedAt && <RobotSetupSteps robot={robot} allRobots={allRobots} keyStatus={key} credential={credential.data} next={next} titled={Boolean(mainLine)} refreshing={refreshing} onRefresh={onRefresh}
          onAssignMap={() => guard(onAssignMap)} onManageKey={() => guard(onManageKey)}
          keyChange={{ secret: keyChange.secret, pending: keyChange.pending, error: keyChange.error,
            issue: () => { if (credential.data) void keyChange.change('issue', credential.data) },
            rotate: () => { if (credential.data) void keyChange.change('rotate', credential.data) }, clear: keyChange.clear }} />}
        {(isHeld(robot) || !robot.deactivatedAt) && <DetailGroup title="Vận hành">
          {isHeld(robot) && <RobotInspectionSection robot={robot} isNext={next === 'release' && !keyChange.secret} confirming={releasing} onConfirming={setReleasing} />}
          {!robot.deactivatedAt && <RobotDispatchSection robot={robot} isNext={dispatchIsNext} />}
        </DetailGroup>}
        {/* Taking the robot out of use sits last and apart, away from the setup steps. */}
        <div className="border-t border-[#e2e8f0] pt-4"><RobotLifecycleSection robot={robot} /></div>
      </div>
    </Modal>
    {leaving && <KeyLeaveDialog robotCode={robot.robotCode} onConfirm={() => { const action = leaving; setLeaving(null); keyChange.clear(); action() }} onCancel={() => setLeaving(null)} />}
    </>
  )
}

/**
 * ADR-0085: the name is display only and changes in any state, out of use or in a Tour included; the code under the
 * title never changes. The form stays inside the setup dialog, and a stale version keeps what was typed for the retry.
 */
function RobotNameSection({ robot, refreshing, onRefresh }: { robot: PhysicalRobotOption; refreshing: boolean; onRefresh: () => void }) {
  const rename = useRenamePhysicalRobot()
  const [draft, setDraft] = useState<string | null>(null)
  const current = robot.displayName ?? ''
  const stop = () => { setDraft(null); rename.reset() }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const displayName = draft?.trim() ?? ''
    if (!displayName || rename.isPending) return
    rename.mutate({ id: robot.id, requestId: crypto.randomUUID(), expectedRowVersion: robot.rowVersion, displayName }, { onSuccess: () => setDraft(null) })
  }
  const stale = rename.isError && apiErrorCode(rename.error) === 'ROBOT_CONCURRENCY_CONFLICT'
  if (draft === null) return (
    <section aria-label="Tên robot" className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
      <p className="min-w-0 text-[#334155]"><span className="text-[#64748b]">Tên robot: </span><span className="font-semibold text-[#0f172a]">{current || '-'}</span></p>
      <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setDraft(current)}><Pencil size={13} aria-hidden="true" />Đổi tên</button>
    </section>
  )
  return (
    <form aria-label="Đổi tên robot" className="space-y-2 rounded-lg border border-[#e2e8f0] p-3" onSubmit={submit}>
      <label className={labelClass} htmlFor={`robot-rename-${robot.id}`}>Tên robot</label>
      <input id={`robot-rename-${robot.id}`} className={inputClass} required maxLength={150} autoFocus disabled={rename.isPending} value={draft}
        aria-describedby={`robot-rename-hint-${robot.id}`} onChange={event => { setDraft(event.target.value); if (!rename.isPending && !stale) rename.reset() }} />
      <p id={`robot-rename-hint-${robot.id}`} className="text-xs text-[#64748b]">{robotNameHint}</p>
      {rename.isError && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">
        <span>{robotRenameErrorText(rename.error)}</span>
        {stale && <RefreshButton refreshing={refreshing} onClick={() => { rename.reset(); onRefresh() }} label="Tải lại" busyLabel="Đang tải…" />}
      </div>}
      <div className="flex justify-end gap-2">
        <button type="button" className={buttonClass('secondary', 'sm')} disabled={rename.isPending} onClick={stop}>Hủy</button>
        <button type="submit" className={buttonClass('primary', 'sm')} disabled={rename.isPending || !draft.trim() || draft.trim() === current.trim()}>{rename.isPending ? 'Đang lưu…' : 'Lưu'}</button>
      </div>
    </form>
  )
}

/**
 * Where each step sits; the step `nextStepOf` names is the open one. The setup box holds the key (2) and the connection
 * (3); the map box holds the map (1) and the deployment check (2). At most one of the two boxes has a step to do.
 */
const setupIndex: Partial<Record<Exclude<NextStep, null>, number>> = { key: 1, connect: 2 }
const mapIndex: Partial<Record<Exclude<NextStep, null>, number>> = { map: 0, scanning: 0, minipc: 0, deploy: 1 }
/** The server steps that mean the MiniPC has not yet reported on the assigned map (the Map step not done). */
const connectSteps: ReadonlyArray<RobotReadinessNextStep> = ['ASSIGN_MAP', 'CONFIRM_CONNECTION', 'CONFIGURE_MINIPC']
const IDENTITY_STEP = 1
const MAP_STEP = 0
const DEPLOY_STEP = 1

/** The one-time key the setup dialog owns while it is on screen, and issuing it. */
type KeyChange = { secret: RobotCredentialSecret | null; pending: boolean; error: string | null; issue: () => void; rotate: () => void; clear: () => void }

/**
 * Two boxes, each job in one step with its own content and button. "Thiết lập robot": register, MiniPC identity (key
 * issued right there) and the connection with that key, which needs no map (ADR-0092). "Bản đồ của robot": the map
 * (assign, change, clear, load status) and the deployment check, locked while the robot scans a map. While a new key is
 * on screen the Identity step stays open whatever the server says, so the key is never folded away. Done steps open on
 * demand to change or check again.
 */
function RobotSetupSteps({ robot, allRobots, keyStatus, credential, next, titled, refreshing, onRefresh, onAssignMap, onManageKey, keyChange }: {
  robot: PhysicalRobotOption; allRobots?: PhysicalRobotOption[]; keyStatus: KeyStatus; credential?: RobotCredentialView; next: NextStep
  /** The top of the dialog already titles the step to do, so the open step starts with its instruction instead. */
  titled: boolean; refreshing: boolean
  onRefresh: () => void; onAssignMap: () => void; onManageKey: () => void; keyChange: KeyChange
}) {
  const maps = useAllMapVersions()
  const mapLabelOf = useMapShortLabel()
  const reloadMap = useReloadRobotMap()
  const [checking, setChecking] = useState(false)
  const [confirmRotate, setConfirmRotate] = useState(false)
  const secret = keyChange.secret
  const setupCurrent = secret ? IDENTITY_STEP : next ? setupIndex[next] ?? null : null
  const mapCurrent = secret ? null : next ? mapIndex[next] ?? null : null
  const assigned = Boolean(robot.assignedMapVersionId)
  const map = maps.data?.find(item => item.map.id === robot.assignedMapVersionId)?.map
  const noUsableMaps = maps.isSuccess && maps.data.every(item => item.map.status === 'RETIRED')
  const setup = miniPcSetupOf(robot, maps.data)
  const mapText = assigned ? mapLabelOf(robot.assignedMapVersionId) ?? `${robot.assignedAreaName} · v${robot.assignedVersionNumber}` : null
  // The robot's latest check, when it was on the assigned map; a check on another map is explained by the reason above.
  const previous = assigned && robot.latestDeploymentPassed !== null && robot.latestDeployedMapKey === robot.assignedMapKey
    ? { passed: robot.latestDeploymentPassed, at: robot.readiness?.deploymentCheckedAt ?? null } : null
  // Round 5: a PASS from before the current assignment no longer counts. An older server still sends its time; the new
  // one sends none for it (deploymentCheckedAt is the counted check only), so a PASS on this map without a time is it.
  const beforeAssignment = Boolean(previous?.passed && robot.mapAssignedAt && robot.readiness?.state !== 'READY' &&
    (previous.at ? Date.parse(previous.at) < Date.parse(robot.mapAssignedAt) : true))
  const previousText = previous && (beforeAssignment
    ? deploymentStepText.beforeAssignment(previous.at ? formatDateTime(previous.at) : null, formatDateTime(robot.mapAssignedAt))
    : deploymentStepText.previous(previous.passed, previous.at ? formatDateTime(previous.at) : null))
  // The Map step is done once it has a key, an assigned map, and the server's next step is past it: it reports on the assigned map.
  const nextServerStep = robot.readiness?.nextStep
  const mapReporting = assigned && keyStatus !== 'missing' && Boolean(robot.readiness) && !(nextServerStep && connectSteps.includes(nextServerStep))
  const runningLine = runningTourLine(robot)
  // ADR-0092: a robot scanning a map holds no map, and the server refuses an assignment until the scan ends.
  const scanning = robot.activeMappingSession ?? null
  const mapBlocked = mapBlockedLine(robot)
  // Re-read every 30 s so "Nạp quá lâu" appears 10 minutes after delivery without a refresh.
  const now = useNow(30_000)
  const loadStatusText = mapLoadStatusText(robot, formatTime, now)
  const loadState = robot.mapLoad?.state
  const loadTooSlow = mapLoadTooSlow(robot, now)
  const setupKind = (index: number) => buttonClass(index === setupCurrent ? 'primary' : 'secondary', 'sm')
  const mapKind = (index: number) => buttonClass(index === mapCurrent ? 'primary' : 'secondary', 'sm')
  // What the Identity step shows: issue a key, install the key just issued, or the MiniPC that has one.
  const miniPc = secret ? 'install' : keyStatus === 'missing' ? 'issue' : 'installed'

  const changeMap = next === 'minipc'
  // Step 2 is done once a key is issued and its install is off the screen; step 3 only once the MiniPC connected with
  // the CURRENT key (BR-23c): the server clears the first connection whenever a key is issued, rotated or revoked.
  const identityDone = miniPc === 'installed' && keyStatus === 'active'
  const connectDone = identityDone && Boolean(robot.firstAcceptedSyncAt)
  const hostMoved = isHostMoved(robot)
  const hostRunningLine = connectDone && credential?.status === 'ACTIVE' && robot.lastHostname?.trim() && !robot.hostMovedToRobotId
    ? setupText.identityRunningOnHost(credential.hint, robot.lastHostname.trim())
    : null
  const identityLine = hostRunningLine ?? (credential ? credentialStatusLine(credential) : null)
  const connectedLine = connectDone && setupText.identityConnected(credential?.hint ?? null, formatDateTime(robot.firstAcceptedSyncAt))
  const waitingLine = miniPc === 'installed' && !connectDone && credential?.status === 'ACTIVE' &&
    setupText.identityWaiting(credential.hint, credential.issuedAt ? formatTime(credential.issuedAt) : null, credential.issuedByName)

  const identityStep: SetupStep = keyStatus === 'checking' && !secret
    ? { label: setupText.steps.identity, done: false, pending: true, hint: setupText.keyChecking }
    : { label: setupText.steps.identity, done: identityDone, canOpenEarly: true,
      hint: miniPc === 'issue' ? setupText.identityNoKey : miniPc === 'install' ? setupText.keyHint : '',
      summary: identityDone && identityLine ? identityLine : undefined,
      content: <div className="space-y-2 text-[13px]">
        {miniPc === 'issue' && <button type="button" className={setupKind(IDENTITY_STEP)} disabled={keyChange.pending || Boolean(runningLine)} onClick={keyChange.issue}><KeyRound size={13} aria-hidden="true" />{keyChange.pending ? setupText.issuingKey : setupText.issueKey}</button>}
        {miniPc === 'install' && secret && <MiniPcSetupScript robotCode={robot.robotCode} secret={secret.secret} onDone={keyChange.clear} />}
        {(miniPc === 'issue' || miniPc === 'installed') && keyChange.error && <p role="alert" className="text-[#b23e31]">{keyChange.error}</p>}
        {miniPc === 'installed' && <>
          <p className="text-[#334155]">{identityLine ?? setupText.keyUnknown}</p>
          {hostMoved && <p className="text-xs text-[#475569]">{hostMovedText(robot, allRobots)}</p>}
          {identityDone && !hostMoved && <p className="text-xs text-[#64748b]">{setupText.identityIssued}</p>}
          {/* Not connected yet: the one "Cấp lại khóa" in step 3 is the only way in, so the dialog link would be a second one. */}
          {robot.firstAcceptedSyncAt && <button type="button" className="text-xs font-semibold text-[#285c7d] underline-offset-2 hover:underline" onClick={onManageKey}>{setupText.lostKey}</button>}
        </>}
      </div> }

  const connectStep: SetupStep = {
    label: setupText.steps.connect,
    done: connectDone,
    hint: setupText.connectHintWaiting,
    summary: connectedLine || waitingLine || undefined,
    content: miniPc === 'issue'
      ? <p className="text-[13px] text-[#334155]">{setupText.connectNeedsKey}</p>
      : miniPc === 'installed' && <div className="space-y-2 text-[13px]">
        {connectedLine ? <p className="flex items-center gap-1.5 font-medium text-[#166534]"><Check size={14} aria-hidden="true" />{connectedLine}</p>
          : waitingLine && <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="flex items-center gap-1.5 text-[#334155]"><span aria-hidden="true" className="size-2 shrink-0 animate-pulse rounded-full bg-amber-500" />{waitingLine}</p>
            <RefreshButton refreshing={refreshing} onClick={onRefresh} label="Cập nhật trạng thái" busyLabel="Đang cập nhật…" />
          </div>}
        {!assigned && connectDone && <p className="text-[#334155]">{setupText.identityDoneNoMap}</p>}
        {/* A key that never connected may never have been typed in; the key is shown only once, so offer a new one. */}
        {!robot.firstAcceptedSyncAt && <Notice role="none" tone="warn"
          action={<button type="button" className={buttonClass('secondary', 'sm')} disabled={keyChange.pending || Boolean(runningLine)} onClick={() => setConfirmRotate(true)}><KeyRound size={13} aria-hidden="true" />{setupText.rotateKey}</button>}>
          {setupText.neverConnected}
        </Notice>}
      </div>,
  }

  const mapStep: SetupStep = {
    label: setupText.steps.map,
    done: mapReporting,
    canOpenEarly: true,
    hint: !assigned ? (noUsableMaps || scanning ? '' : setupText.mapHint) : !connectDone ? '' : changeMap ? setupText.configureHint : setupText.connectHint,
    summary: assigned
      ? `${mapText}${robot.mapAssignedAt ? `, gán lúc ${formatDateTime(robot.mapAssignedAt)}` : ''}${mapReporting ? ' · Robot đã báo về theo bản đồ này.' : ''}`
      : undefined,
    content: !assigned
      ? (noUsableMaps
        ? <div className="space-y-2"><p className="text-[13px] text-[#334155]">{setupText.noMapsAvailable}{' '}<Link to="/technical/maps" className="font-semibold text-[#285c7d] underline-offset-2 hover:underline">{setupText.openMapsPage}</Link></p><RunningTourLine text={mapBlocked} /></div>
        : <div className="space-y-2"><p className="text-[13px] text-[#64748b]">{loadStatusText}</p><RunningTourLine text={mapBlocked} /></div>)
      : <>
        {mapText && <p className="text-[13px] font-semibold text-[#0f172a]">{mapText}</p>}
        {robot.mapAssignedAt && <p className="text-xs text-[#64748b]">Gán lúc {formatDateTime(robot.mapAssignedAt)}{robot.mapAssignedByName ? ` bởi ${robot.mapAssignedByName}` : ''}.</p>}
        <RunningTourLine text={mapBlocked} />
        <div role="status" className={`rounded-lg border px-3 py-2 text-[13px] ${loadState === 'FAILED' ? 'border-red-200 bg-[#fff1ef] text-[#b23e31]' : loadState === 'LOADED' ? 'border-emerald-200 bg-emerald-50 text-[#166534]' : 'border-[#e2e8f0] bg-[#f8fafc] text-[#334155]'}`}>
          <p className="font-medium">{connectDone || !mapText ? loadStatusText : setupText.mapWaitsForKey(mapText)}</p>
          {reloadMap.isError && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{errorText(reloadMap.error)}</p>}
        </div>
        {setup && <Facts items={[
          ['MapKey', <CopyValue key="map" label="MapKey" value={setup.mapKey} />],
          ['FrameId', <CopyValue key="frame" label="FrameId" value={setup.frameId} />],
        ]} />}
        {keyStatus !== 'missing' && <ConnectionDetails robot={robot} />}
      </>,
    action: !assigned
      ? (!noUsableMaps && <button type="button" className={mapKind(MAP_STEP)} disabled={Boolean(mapBlocked)} onClick={onAssignMap}><MapIcon size={13} aria-hidden="true" />Gán bản đồ</button>)
      : <>
        <button type="button" className={buttonClass('secondary', 'sm')} disabled={Boolean(mapBlocked)} onClick={onAssignMap}><MapIcon size={13} aria-hidden="true" />Đổi bản đồ</button>
        <button type="button" className={buttonClass(loadState === 'FAILED' || loadTooSlow ? 'primary' : 'secondary', 'sm')} disabled={Boolean(runningLine) || reloadMap.isPending} onClick={() => reloadMap.mutate({ id: robot.id, robotCode: robot.robotCode })}>{reloadMap.isPending ? 'Đang gửi…' : 'Nạp lại'}</button>
        {keyStatus !== 'missing' && <RefreshButton refreshing={refreshing} onClick={onRefresh} label="Cập nhật trạng thái" busyLabel="Đang cập nhật…" />}
      </>,
  }

  const deployStep: SetupStep = { label: setupText.steps.deploy, done: isReady(robot), hint: setupText.deployHint,
    summary: previousText ?? undefined,
    content: assigned && (previousText || checking) && <>
      {previousText && <p className={`text-[13px] ${beforeAssignment ? 'text-amber-800' : 'text-[#334155]'}`}>{previousText}</p>}
      {checking && (map
        ? <DeploymentCheckForm key={map.id} robot={robot} map={map} onDone={() => setChecking(false)} onCancel={() => setChecking(false)} />
        : maps.isError ? <p role="alert" className="text-[13px] text-[#b23e31]">{errorText(maps.error)}</p>
          : <p role="status" className="text-[13px] text-[#64748b]">Đang tải bản đồ…</p>)}
    </>,
    action: assigned && !checking && <button type="button" className={mapKind(DEPLOY_STEP)} onClick={() => setChecking(true)}><ClipboardCheck size={13} aria-hidden="true" />{previous ? 'Kiểm tra lại' : 'Kiểm tra triển khai'}</button> }

  const setupSteps: SetupStep[] = [{ label: setupText.steps.register, done: true, hint: '' }, identityStep, connectStep]
  return <>
    <SetupSteps title={setupText.setupTitle} steps={setupSteps} current={setupCurrent} currentTitled={titled && setupCurrent !== null} />
    <SetupSteps title={setupText.mapTitle} steps={[mapStep, deployStep]} current={mapCurrent} currentTitled={titled && mapCurrent !== null}
      note={scanning && <Notice role="none" tone="info" action={<Link to={mappingSessionPath(scanning.id)} className={buttonClass('secondary', 'sm')}>{mappingText.openSession}</Link>}>
        {mappingText.robotScanning(scanning.areaName, formatTime(scanning.startedAt))}
      </Notice>} />
    {confirmRotate && <ConfirmationDialog open tone="danger" withReason={false} title={`Cấp lại khóa của ${robot.robotCode}?`} description={credentialText.rotateWarning}
      confirmLabel="Cấp lại khóa" onConfirm={() => { setConfirmRotate(false); keyChange.rotate() }} onCancel={() => setConfirmRotate(false)} />}
  </>
}

/**
 * The robot's connection as the server last saw it, folded inside the Map step: it explains a refusal, it is not a step.
 * The map row is the newest report, not the first connection (that stays in the database and audit); a map that differs
 * from the assigned one is warned on that row, and the box opens by itself so the warning is seen.
 */
function ConnectionDetails({ robot }: { robot: PhysicalRobotOption }) {
  const reported = reportedMapText(robot)
  return (
    <details open={Boolean(reported.warning)} className="rounded-lg border border-[#e2e8f0] px-3 py-2">
      <summary className="cursor-pointer text-[13px] font-semibold text-[#0f172a]">Chi tiết kết nối</summary>
      <div className="mt-2">
        <Facts items={[
          ['Trạng thái', <ConnectionBadge key="status" robot={robot} />],
          ['Nhận dữ liệu gần nhất', formatDateTime(robot.lastSyncReceivedAt)],
          ['Kết nối từ', formatDateTime(robot.firstAcceptedSyncAt)],
          ['Bản đồ đang báo về', <span key="reported">
            <span className={reported.known ? 'font-mono' : undefined}>{reported.value}</span>
            {reported.warning && <span role="status" className="mt-0.5 block text-xs text-amber-800">{reported.warning}</span>}
          </span>],
        ]} />
        {robot.connectionStatus === 'AWAITING_DATA' && <p className="mt-2 text-xs text-[#64748b]">Chưa nhận dữ liệu sau khi hệ thống khởi động.</p>}
      </div>
    </details>
  )
}

function AffectedTours({ title, tours }: { title: string; tours: { isPending: boolean; isError: boolean; error: unknown; data?: RobotAffectedTour[] } }) {
  if (tours.isPending) return <p role="status" className="text-sm text-[#64748b]">Đang kiểm tra Tour đã xếp lịch…</p>
  if (tours.isError) return <p role="alert" className="text-sm text-[#b23e31]">{errorText(tours.error)}</p>
  if (!tours.data?.length) return null
  return <div role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><p className="font-medium">{title}</p>
    <ul className="mt-1 list-inside list-disc">{tours.data.map(tour => <li key={tour.tourId}>{tour.name} · {formatDateTime(tour.scheduledStartAt)}</li>)}</ul>
    <p className="mt-1 text-xs">Các Tour này không bị tự hủy.</p></div>
}

function RobotLifecycleSection({ robot }: { robot: PhysicalRobotOption }) {
  const deactivate = useDeactivateRobot()
  const activate = useActivateRobot()
  const [confirming, setConfirming] = useState(false)
  const tours = useRobotAffectedTours(robot.id, undefined, confirming && !robot.deactivatedAt)
  const input = { id: robot.id, requestId: crypto.randomUUID(), expectedRowVersion: robot.rowVersion }
  const runningLine = robot.deactivatedAt ? null : runningTourLine(robot)
  return <>
    <DetailSection title="Trạng thái sử dụng" subject={robot.deactivatedAt ? 'Ngừng sử dụng' : 'Đang sử dụng'}
      action={robot.deactivatedAt
        ? <button type="button" className={buttonClass('secondary', 'sm')} disabled={activate.isPending} onClick={() => activate.mutate(input)}>Kích hoạt lại</button>
        : <button type="button" className={buttonClass('danger', 'sm')} disabled={Boolean(runningLine)} onClick={() => setConfirming(true)}>Ngừng sử dụng</button>}>
      <RunningTourLine text={runningLine} />
      {activate.isError && <p role="alert" className="text-sm text-[#b23e31]">{errorText(activate.error)}</p>}
    </DetailSection>
    {confirming && <ConfirmationDialog open tone="danger" requireReason reasonLabel="Lý do ngừng sử dụng" title={`Ngừng sử dụng ${robot.robotCode}?`}
      description="Khóa kết nối bị thu hồi, bản đồ được gỡ gán và robot biến mất khỏi mọi danh sách chọn. Lịch sử vẫn được giữ."
      confirmLabel="Ngừng sử dụng" busy={deactivate.isPending} busyLabel="Đang lưu…" error={deactivate.isError ? errorText(deactivate.error) : undefined}
      onConfirm={reason => deactivate.mutate({ ...input, reason }, { onSuccess: () => setConfirming(false) })}
      onCancel={() => { setConfirming(false); deactivate.reset() }}>
      <AffectedTours title="Các Tour sau đang giữ robot này:" tours={tours} />
    </ConfirmationDialog>}
  </>
}

/**
 * Whether Tours started on the web may send commands to this robot (ADR-0049 Decision 8). Technical Staff switch it
 * per test session; the server still checks key, map and deployment, and command sending must be on in the backend.
 * Turning it off always works and never stops a robot that is already moving.
 */
function RobotDispatchSection({ robot, isNext }: { robot: PhysicalRobotOption; isNext: boolean }) {
  const setDispatch = useSetRobotDispatch()
  const [confirming, setConfirming] = useState<'on' | 'off' | null>(null)
  // A retry with the same note on the same robot version replays the first attempt instead of acting twice.
  const [attempt, setAttempt] = useState<{ key: string; requestId: string } | null>(null)
  const enabled = robot.isDispatchEnabled
  const confirm = (note: string) => {
    const on = confirming === 'on'
    const key = `${robot.rowVersion}:${on}:${note}`
    const requestId = attempt?.key === key ? attempt.requestId : crypto.randomUUID()
    if (attempt?.key !== key) setAttempt({ key, requestId })
    setDispatch.mutate({ id: robot.id, robotCode: robot.robotCode, requestId, expectedRowVersion: robot.rowVersion, enabled: on,
      reason: note, evidenceRef: on ? note.slice(0, 500) : undefined },
    { onSuccess: () => { setConfirming(null); setAttempt(null) } })
  }
  const close = () => { setConfirming(null); setDispatch.reset() }
  return <>
    <DetailSection title="Điều phối Tour" subject={enabled ? 'Đang cho phép' : 'Đang tắt'}
      action={enabled
        ? <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setConfirming('off')}>Tắt điều phối</button>
        : <button type="button" className={buttonClass(isNext ? 'primary' : 'secondary', 'sm')} disabled={!isReady(robot)} aria-describedby={isReady(robot) ? undefined : `dispatch-not-ready-${robot.id}`} onClick={() => setConfirming('on')}>Cho phép điều phối</button>}>
      <p className="text-[13px] text-[#475569]">{enabled
        ? 'Tour bắt đầu trên web có thể gửi lệnh di chuyển cho robot này, khi máy chủ đã bật gửi lệnh và robot chạy fleet_bridge có nhận lệnh.'
        : dispatchText.offHint}</p>
      {!enabled && !isReady(robot) && <p id={`dispatch-not-ready-${robot.id}`} className="mt-1 text-[13px] text-amber-800">{dispatchText.notReady}</p>}
      {enabled && !isReady(robot) && <p role="status" className="mt-1 text-[13px] text-amber-800">Đang cho phép, nhưng robot chưa sẵn sàng nên Tour chưa bắt đầu được.</p>}
    </DetailSection>
    {confirming && <ConfirmationDialog open requireReason tone={confirming === 'on' ? 'default' : 'danger'}
      reasonLabel={confirming === 'on' ? dispatchText.evidenceLabel : 'Lý do tắt'} reasonNote={confirming === 'on' ? dispatchText.evidenceNote : undefined}
      reasonPlaceholder={confirming === 'on' ? 'Ví dụ: demo đồ án 12/11, khu vực trống, có người đứng ở nút dừng khẩn.' : 'Ví dụ: xong buổi demo.'}
      title={confirming === 'on' ? `Cho phép điều phối ${robot.robotCode}?` : `Tắt điều phối ${robot.robotCode}?`}
      description={confirming === 'on'
        ? 'Sau khi bật, bấm "Bắt đầu Tour" sẽ làm robot di chuyển. Luôn có người đứng cạnh robot, sẵn sàng bấm nút dừng khẩn trên robot.'
        : 'Tour mới không gửi lệnh cho robot nữa. Lệnh đang chạy không bị dừng: nếu robot còn chạy, dùng nút dừng trên robot.'}
      confirmLabel={confirming === 'on' ? 'Cho phép' : 'Tắt điều phối'} busy={setDispatch.isPending} busyLabel="Đang lưu…"
      error={setDispatch.isError ? errorText(setDispatch.error) : undefined}
      onConfirm={confirm} onCancel={close} />}
  </>
}

/**
 * The last step of Tour recovery (ADR-0043 D13): Technical Staff, standing at the robot, record what they checked and
 * release it. The server re-checks the holding Tour and open commands; this page never stops the robot.
 */
function RobotInspectionSection({ robot, isNext, confirming, onConfirming: setConfirming }: { robot: PhysicalRobotOption; isNext: boolean; confirming: boolean; onConfirming: (open: boolean) => void }) {
  const release = useReleaseRobotInspection()
  // A retry of the same reason on the same robot version replays the first attempt instead of acting twice.
  const [attempt, setAttempt] = useState<{ key: string; requestId: string } | null>(null)
  const tourEnded = holdingTourEnded(robot)
  const confirm = (reason: string) => {
    const key = `${robot.rowVersion}:${reason}`
    const requestId = attempt?.key === key ? attempt.requestId : crypto.randomUUID()
    if (attempt?.key !== key) setAttempt({ key, requestId })
    release.mutate({ id: robot.id, robotCode: robot.robotCode, requestId, expectedRowVersion: robot.rowVersion, reason },
      { onSuccess: () => { setConfirming(false); setAttempt(null) } })
  }
  return <>
    <DetailSection title="Kiểm tra tại chỗ" subject={robot.currentTourName ? `Đang chờ, giữ bởi Tour ${robot.currentTourName}` : 'Đang chờ'}
      action={<button type="button" className={buttonClass(isNext ? 'primary' : 'secondary', 'sm')} disabled={!tourEnded} onClick={() => setConfirming(true)}><ShieldCheck size={13} aria-hidden="true" />Trả robot</button>}>
      <div className="space-y-2">
        <Notice role="none" tone="warn">Robot đang bị giữ sau khi Tour kết thúc sớm hoặc lệnh được đối soát. Robot không bắt đầu Tour được cho đến khi Technical Staff kiểm tra tại chỗ và trả robot. Tour đã tạo vẫn giữ chỗ.</Notice>
        {!tourEnded && <p role="status" className="text-[13px] text-amber-800">{robot.currentTourName ? `Tour ${robot.currentTourName}` : 'Tour'} đang giữ robot chưa kết thúc. Người vận hành cần kết thúc Tour trước, sau đó bấm Cập nhật trạng thái.</p>}
      </div>
    </DetailSection>
    {confirming && <ConfirmationDialog open requireReason reasonLabel="Đã kiểm tra gì tại chỗ" reasonPlaceholder="Ví dụ: robot đứng yên ở sảnh A, không vật cản, pin 80%, localization đúng."
      title={`Trả ${robot.robotCode} về sử dụng?`}
      description="Chỉ xác nhận khi bạn đang ở bên robot và đã thấy robot đứng yên, an toàn. Trang web không phải nút dừng khẩn cấp: nếu robot còn chạy, dùng nút dừng trên robot."
      confirmLabel="Trả robot" busy={release.isPending} busyLabel="Đang lưu…" error={release.isError ? releaseInspectionError(release.error) : undefined}
      onConfirm={confirm} onCancel={() => { setConfirming(false); release.reset() }} />}
  </>
}

function RobotMapAssignmentModal({ robot, strip, otherRobots, initialMapVersionId, onClose }: {
  robot: PhysicalRobotOption; strip?: ReactNode; otherRobots: PhysicalRobotOption[]
  /** Opened from a POI check or route test with a suggested robot: that version starts chosen, and its area with it. */
  initialMapVersionId?: string
  onClose: () => void
}) {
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
  const areaMaps = useMemo(() => (maps.data ?? []).filter(item => item.map.areaKey === areaKey).sort((a, b) => b.map.versionNumber - a.map.versionNumber), [maps.data, areaKey])
  const selected = areaMaps.find(item => item.map.id === mapVersionId)
  // One area holds one robot; naming the holder in the list saves a refused save (MAP_AREA_ALREADY_ASSIGNED).
  const holderOf = (key: string) => otherRobots.find(other => other.id !== robot.id && !other.deactivatedAt
    && maps.data?.some(item => item.map.areaKey === key && item.map.id === other.assignedMapVersionId))
  const chooseArea = (key: string) => {
    setAreaKey(key)
    // The newest version is almost always the one wanted, so it starts selected.
    const newest = (maps.data ?? []).filter(item => item.map.areaKey === key).sort((a, b) => b.map.versionNumber - a.map.versionNumber)[0]
    setMapVersionId(newest?.map.id ?? '')
  }
  const tours = useRobotAffectedTours(robot.id, confirming === 'assign' ? mapVersionId : undefined, Boolean(confirming))
  // Changing or clearing the assignment turns dispatch off on the server; re-saving the same version changes nothing.
  const dispatchTurnsOff = robot.isDispatchEnabled && (confirming === 'clear' || mapVersionId !== robot.assignedMapVersionId)
  const dispatchLine = dispatchTurnsOff ? ' Điều phối Tour của robot sẽ tự tắt.' : ''
  // Reached from a link or the checklist too, so the refused changes are locked here as well as on the setup dialog.
  const runningLine = mapBlockedLine(robot)
  // Escape reaches both overlays; while the confirmation is up it only closes that.
  const close = () => { if (!assign.isPending && !clear.isPending && !confirming) onClose() }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (selected && !runningLine && !reloadBlocks && !assign.isPending && !clear.isPending) setConfirming('assign')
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
    : robot.deactivatedAt ? robotMapReloadedText.deactivated
    : mapVersionId && maps.data && !selected ? robotMapReloadedText.versionGone
    : robotMapReloadedText.reloaded
  // After a reload that invalidated the choice, Lưu stays off until the user picks again.
  const reloadBlocks = Boolean(reloadedLine) && reloadedLine !== robotMapReloadedText.reloaded
  const confirm = () => {
    const input = { id: robot.id, requestId: crypto.randomUUID(), expectedRowVersion: robot.rowVersion }
    setReloaded(false)
    if (confirming === 'assign') assign.mutate({ ...input, mapVersionId }, { onSuccess: onClose, onError: error => onSaveError(error, assign.reset) })
    else clear.mutate(input, { onSuccess: onClose, onError: error => onSaveError(error, clear.reset) })
    setConfirming(null)
  }
  return <><Modal open onClose={close} title={`Bản đồ của ${robot.robotCode}`} description={`${SETUP_STEP.map} trong thiết lập. Chọn khu vực và phiên bản bản đồ robot sẽ dùng. Có thể gán trước khi bản đồ có kiểm tra triển khai đạt, nhưng robot chỉ sẵn sàng nhận Tour khi đã kiểm tra triển khai đạt trên đúng phiên bản này.`} footer={<div className="flex flex-wrap items-center justify-between gap-2"><div>{robot.assignedMapVersionId && <button type="button" className={buttonClass('danger')} onClick={() => setConfirming('clear')} disabled={Boolean(runningLine) || clear.isPending || assign.isPending}>{clear.isPending ? 'Đang gỡ…' : 'Gỡ gán bản đồ'}</button>}</div><div className="ml-auto flex flex-wrap gap-2"><button type="button" className={buttonClass('secondary')} onClick={close}>Đóng</button><button type="submit" form="robot-map-assignment-form" className={buttonClass('primary')} disabled={!mapVersionId || Boolean(runningLine) || assign.isPending || clear.isPending || reloading || reloadBlocks}>{assign.isPending ? 'Đang lưu…' : reloading ? 'Đang tải lại…' : 'Lưu bản đồ'}</button></div></div>}>
    {strip}
    <form id="robot-map-assignment-form" className="space-y-3.5" onSubmit={submit}>
      <RunningTourLine text={runningLine} />
      <div><label className={labelClass} htmlFor="robot-map-area">Khu vực</label><select title="" id="robot-map-area" className={`${inputClass} mt-1`} value={areaKey} onChange={event => { setReloaded(false); chooseArea(event.target.value) }}><option value="">Chọn khu vực</option>{(areas.data ?? []).map(area => {
        const holder = holderOf(area.areaKey)
        return <option key={area.areaKey} value={area.areaKey} disabled={Boolean(holder)}>{areaLabel(area.displayName, area.areaKey, duplicateAreas)}{holder ? ` (robot ${holder.robotCode} đang dùng)` : ''}</option>
      })}</select>{areaKey && <p className="mt-1 text-xs text-[#64748b]">Mã khu vực: <span className="font-mono">{areaKey}</span></p>}</div>
      <div><label className={labelClass} htmlFor="robot-map-version">Phiên bản bản đồ</label><select title="" id="robot-map-version" className={`${inputClass} mt-1`} value={mapVersionId} onChange={event => { setReloaded(false); setMapVersionId(event.target.value) }} disabled={!areaKey}><option value="">Chọn phiên bản</option>{areaMaps.map((item, index) => <option key={item.map.id} value={item.map.id}>
        Phiên bản {item.map.versionNumber}{index === 0 ? ' (mới nhất)' : ''} · tải lên {formatDateTime(item.map.uploadedAt)} · {mapCheckLabel(item.technicalCheckStatus)}{item.map.id === robot.assignedMapVersionId ? ' · đang gán' : ''}
      </option>)}</select></div>
      {selected
        ? <div className="rounded-lg bg-[#eff6ff] p-3 text-sm"><p>Sau khi lưu, robot sẽ tự tải gói bản đồ, kiểm checksum và khởi động lại điều hướng.</p><p className="mt-1">MapKey <span className="font-mono font-semibold">{selected.map.mapKey}</span> · FrameId <span className="font-mono font-semibold">{selected.map.frameId}</span></p></div>
        : <p className="rounded-lg bg-[#eff6ff] p-3 text-sm">Chọn khu vực và phiên bản bản đồ để gán cho robot.</p>}
      {reloadedLine && <Notice tone={reloadedLine === robotMapReloadedText.reloaded ? 'info' : 'warn'}>{reloadedLine}</Notice>}
      {(maps.isError || areas.isError || assign.isError || clear.isError) && <p role="alert" className="text-sm text-[#b23e31]">{errorText(assign.error ?? clear.error ?? maps.error ?? areas.error)}</p>}
    </form>
  </Modal>
  {confirming && <ConfirmationDialog open withReason={false} tone={confirming === 'clear' ? 'danger' : 'default'}
    title={confirming === 'clear' ? `Gỡ bản đồ khỏi ${robot.robotCode}?` : `Gán bản đồ cho ${robot.robotCode}?`}
    description={confirming === 'clear' ? `Robot sẽ dừng điều hướng bản đồ hiện tại và Fleet Sync sẽ từ chối báo cáo cho đến khi được gán lại bản đồ.${dispatchLine}` : `Gán ${selected ? mapShortLabel(selected.map, duplicateAreas) : ''}. Robot sẽ tự tải gói và nạp bản đồ mới. Sau khi nạp xong cần kiểm tra triển khai lại trên bản đồ này.${dispatchLine}`}
    confirmLabel={confirming === 'clear' ? 'Gỡ gán' : 'Gán bản đồ'} onConfirm={confirm} onCancel={() => setConfirming(null)}>
    <AffectedTours title="Các Tour sau sẽ không chạy được với bản đồ mới:" tours={tours} />
  </ConfirmationDialog>}
  </>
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

  if (registered) {
    const copy = () => copyWithNotice(registered.robotCode, { title: 'Đã sao chép mã robot', detail: registered.robotCode })
    return <Modal open={open} title={robotRegistrationText.doneTitle} description={registered.displayName ? `Robot ${registered.displayName}.` : undefined} onClose={close}
      footer={<div className="flex justify-end gap-2"><button type="button" className={buttonClass('secondary')} onClick={close}>Đóng</button><button type="button" className={buttonClass('primary')} onClick={() => openSetup(registered.id)}>Mở thiết lập</button></div>}>
      <div className="space-y-3">
        <section aria-label="Mã robot" className="flex flex-col items-center gap-2 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
          <p className="text-[12px] font-medium text-[#64748b]">Mã robot</p>
          <p className="break-all font-mono text-[28px] font-semibold leading-tight text-[#0f172a]">{registered.robotCode}</p>
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void copy()}><Copy size={13} aria-hidden="true" />Sao chép mã</button>
        </section>
        <p className="text-[13px] text-[#334155]">{robotRegistrationText.doneNext}</p>
      </div>
    </Modal>
  }

  return <Modal open={open} title="Đăng ký robot" description="Tạo danh tính robot vật lý trong hệ thống." onClose={close}
    footer={<div className="flex justify-end gap-2"><button type="button" className={buttonClass('secondary')} onClick={close}>Quay lại</button><button type="submit" form="physical-robot-form" className={buttonClass('primary')} disabled={register.isPending || !displayName.trim()}>{register.isPending ? 'Đang đăng ký…' : 'Đăng ký robot'}</button></div>}>
    <form id="physical-robot-form" className="space-y-3.5" onSubmit={submit}>
      <p className="text-[13px] text-[#334155]">{robotRegistrationText.codeNote}</p>
      <div><label className={labelClass} htmlFor="physical-robot-name">Tên robot</label><input id="physical-robot-name" className={`${inputClass} mt-1`} required maxLength={150} disabled={register.isPending} value={displayName} onChange={event => { setDisplayName(event.target.value); if (!register.isPending) register.reset() }} placeholder="Robot vỏ xanh" aria-describedby="physical-robot-name-hint" /><p id="physical-robot-name-hint" className="mt-1 text-xs text-[#64748b]">{robotNameHint}</p></div>
      {register.error && <p role="alert" className="rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{errorText(register.error)}</p>}
      <p className="text-[12.5px] leading-5 text-[#64748b]">Đăng ký tạo danh tính robot trong hệ thống. Thiết lập kết nối ROS 2 được thực hiện riêng trên robot.</p>
    </form>
  </Modal>
}
