import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Check, ClipboardCheck, KeyRound, LoaderCircle, Map as MapIcon, Pencil, ShieldCheck } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { RefreshButton } from '../../components/ui/ConsolePrimitives'
import { formatDateTime, formatTime } from '../../components/ui/date-time'
import { Modal } from '../../components/ui/Drawer'
import { Notice } from '../../components/ui/Notice'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { useNow } from '../../components/ui/use-now'
import type { RobotCredentialSecret } from './api/technical'
import { DeploymentCheckForm, DeploymentCheckModal } from './DeploymentCheckForm'
import { CopyValue, KeyLeaveDialog, MiniPcSetupScript } from './MiniPcSetupScript'
import { ReadinessBadge } from './ReadinessBadge'
import { RobotCredentialPanel } from './RobotCredentialPanel'
import { AffectedTours, RobotMapAssignmentModal } from './RobotMapAssignmentModal'
import { RobotUnassignDialog } from './RobotUnassignDialog'
import { isAwaitingMap, mapBlockedLine } from './robot-readiness'
import {
  connectionTone,
  holdingTourEnded,
  isHeld,
  isReady,
  keyStatusOf,
  mainLineOf,
  miniPcSetupOf,
  nextStepOf,
  runningTourLine,
  runsTour,
  SETUP_REFRESH_MS,
  SETUP_STEP,
  type KeyStatus,
  type NextStep,
} from './robot-setup-helpers'
import { techTable } from './tech-table'
import { bridgeVersionLine, credentialStatusLine, credentialText, deploymentStepText, dispatchText, hostMovedText, isHostMoved, mapLoadStatusText, mapLoadTooSlow, mappingText, releaseInspectionError, reportedMapText, robotNameHint, robotRenameErrorText, setupText, wrongMapText, awaitingMapLabel } from './technical-format'
import { useActivateRobot, useDeactivateRobot, useReleaseRobotInspection, useReloadRobotMap, useRenamePhysicalRobot, useRobotAffectedTours, useRobotCredential, useRobotCredentialChange, useSetRobotDispatch } from './technical-hooks'
import { navErrorReason, useRobotNav } from './use-robot-nav'
import { useInitialPosePlacement } from './use-initial-pose-placement'
import { InitialPoseButton, RobotMapPose } from './RobotMapPose'
import { poseStatusText } from './robot-pose-status'
import { mappingSessionPath } from './technical-nav'
import { PillTabPanel, PillTabs } from './TechnicalDialogParts'
import { LiveDot, SetupSteps, type SetupStep } from './TechnicalUi'
import { apiErrorCode, errorText } from '../../api/error-text'
import { ToneBadge } from '../../components/ui/ToneBadge'
import type { PhysicalRobotOption, RobotCredentialView, RobotReadinessNextStep } from '../robots/api/robots'
import type { MapVersion } from '../maps/api/maps'
import { connectionStatusLabel } from '../robots/robot-labels'
import { useAllPhysicalRobots } from '../robots/hooks'
import { useAllMapVersions, useMapShortLabel } from '../maps/hooks'

function ConnectionBadge({ robot }: { robot: PhysicalRobotOption }) {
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

/** WRONG_MAP: the robot is not silent, its reports name another map; said instead of "Mất kết nối". */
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

export function WrongMapLine({ robot, className }: { robot: PhysicalRobotOption; className?: string }) {
  if (robot.connectionStatus !== 'WRONG_MAP' || !robot.lastRejectedReport) return null
  return <p className={className ?? 'mt-0.5 text-[11.5px] text-amber-800'}>{wrongMapText(robot.lastRejectedReport, robot.assignedMapKey)}</p>
}

function RunningTourLine({ text }: { text: string | null }) {
  return text ? <p role="status" className="text-[13px] text-amber-800">{text}</p> : null
}

function DetailSection({ title, subject, action, children }: { title: string; subject?: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg border border-[#e2e8f0] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[13px] font-semibold text-[#0f172a]">{title}{subject && <span className="font-normal text-[#64748b]"> · {subject}</span>}</h3>{action}</div>
      {children && <div className="mt-2">{children}</div>}
    </section>
  )
}

function Facts({ items }: { items: Array<[string, ReactNode]> }) {
  return <dl className="grid gap-x-3 gap-y-1 text-[13px] sm:grid-cols-[minmax(0,10rem)_1fr]">{items.map(([label, value]) => <div key={label} className="contents"><dt className="text-[#64748b]">{label}</dt><dd className="min-w-0 break-words text-[#334155]">{value}</dd></div>)}</dl>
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

/**
 * Self-contained robot setup modal used in place from `/technical/maps` so Technical Staff can inspect map loading,
 * trigger reload/refresh, record deployment checks, or change/unassign the map without leaving the Maps page.
 */
export function RobotSetupModal({ robotId, onClose }: { robotId: string; onClose: () => void }) {
  const [view, setView] = useState<'detail' | 'map' | 'credential' | { deployCheck: string }>('detail')
  const robots = useAllPhysicalRobots(view === 'detail' ? SETUP_REFRESH_MS : false)
  const selected = robots.data?.find(robot => robot.id === robotId)

  if (!selected) {
    return (
      <Modal
        open
        title="Thiết lập robot"
        onClose={onClose}
        footer={<div className="flex justify-end"><button type="button" className={buttonClass('secondary')} onClick={onClose}>Đóng</button></div>}
      >
        {robots.isPending ? (
          <p className="flex items-center justify-center gap-2 py-8 text-[13px] font-semibold text-[#5b6b7f]" role="status" aria-busy="true">
            <LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />
            Đang tải thông tin robot…
          </p>
        ) : robots.isError ? (
          <div role="alert" className="space-y-2 text-[13px] text-[#b23e31]">
            <p>{errorText(robots.error)}</p>
            <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void robots.refetch()}>Thử lại</button>
          </div>
        ) : (
          <p role="alert" className="text-sm text-[#b23e31]">Không tìm thấy robot.</p>
        )}
      </Modal>
    )
  }

  if (view === 'credential') {
    return (
      <RobotCredentialPanel
        robotCode={selected.robotCode}
        step={SETUP_STEP.identity}
        runningTour={runsTour(selected) ? { name: selected.currentTourName } : null}
        onClose={() => setView('detail')}
      />
    )
  }

  if (view === 'map') {
    return (
      <RobotMapAssignmentModal
        robot={selected}
        otherRobots={robots.data ?? []}
        stepNote={`${SETUP_STEP.map} trong thiết lập.`}
        onDeployCheck={(_robot, mapVersionId) => setView({ deployCheck: mapVersionId })}
        onClose={() => setView('detail')}
      />
    )
  }

  if (typeof view === 'object') {
    return <DeploymentCheckModal robotCode={selected.robotCode} mapVersionId={view.deployCheck} onClose={() => setView('detail')} />
  }

  return (
    <RobotDetailModal
      robot={selected}
      allRobots={robots.data}
      refreshing={robots.isFetching}
      onRefresh={() => void robots.refetch()}
      onAssignMap={() => setView('map')}
      onManageKey={() => setView('credential')}
      onClose={onClose}
    />
  )
}

export function RobotDetailModal({ robot, allRobots, strip, refreshing, onRefresh, onAssignMap, onManageKey, onClose }: {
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
  const releaseIsNext = next === 'release' && !keyChange.secret
  // Setup and daily operation are two tabs; the operation tab opens first when the robot waits for its release, or
  // when setup is finished and allowing dispatch is what is left to do.
  // Derived until the user picks a tab, so a robot that turns out held once its data loads still opens on Vận hành.
  const [chosenTab, setTab] = useState<'setup' | 'ops' | null>(null)
  const [tabBack, setTabBack] = useState(false)
  // Once setup is finished and allowing dispatch is what is left (on opening, or when the deployment check passes or a
  // refresh lands while the dialog is open), the dialog moves on to Vận hành once and stays there after dispatch is on;
  // the user can still go back to Thiết lập.
  const [dispatchWasNext, setDispatchWasNext] = useState(false)
  if (dispatchWasNext !== dispatchIsNext) {
    setDispatchWasNext(dispatchIsNext)
    if (dispatchIsNext) { setTab('ops'); setTabBack(false) }
  }
  const tab = chosenTab ?? (isHeld(robot) ? 'ops' : 'setup')
  // Lucian #185: the key a rotation replaced, shown struck out above the new one while the new one is on screen.
  const [revokedHint, setRevokedHint] = useState<string | null>(null)
  const idBase = `robot-detail-${robot.id}`
  const active = !robot.deactivatedAt
  const inspection = isHeld(robot) && <RobotInspectionSection robot={robot} isNext={releaseIsNext} confirming={releasing} onConfirming={setReleasing} />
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
        {active ? <>
          <PillTabs label="Phần của robot" idBase={idBase} value={tab} onChange={value => { setTabBack(value === 'setup'); setTab(value) }}
            tabs={[{ value: 'setup', label: 'Thiết lập' }, { value: 'ops', label: 'Vận hành', dot: dispatchIsNext || releaseIsNext ? 'có việc cần làm' : undefined }]} />
          {tab === 'setup'
            ? <PillTabPanel key="setup" idBase={idBase} value="setup" back={tabBack}>
              <RobotSetupSteps robot={robot} allRobots={allRobots} keyStatus={key} credential={credential.data} next={next} titled={Boolean(mainLine)} refreshing={refreshing} onRefresh={onRefresh}
                onAssignMap={() => guard(onAssignMap)} onManageKey={() => guard(onManageKey)}
                keyChange={{ secret: keyChange.secret, pending: keyChange.pending, error: keyChange.error, revokedHint: keyChange.secret ? revokedHint : null,
                  issue: () => { if (credential.data) { setRevokedHint(null); void keyChange.change('issue', credential.data) } },
                  rotate: () => { if (credential.data) { setRevokedHint(credential.data.hint ?? null); void keyChange.change('rotate', credential.data) } }, clear: keyChange.clear }} />
            </PillTabPanel>
            : <PillTabPanel key="ops" idBase={idBase} value="ops" back={tabBack}>
              {inspection}
              <section aria-label="Dẫn đường" className="rounded-lg border border-[#e2e8f0] p-3"><RobotNavControls robot={robot} /></section>
              <RobotDispatchSection robot={robot} isNext={dispatchIsNext} />
              {/* Taking the robot out of use sits last and apart, away from the daily controls. */}
              <div className="border-t border-[#e2e8f0] pt-3"><RobotLifecycleSection robot={robot} /></div>
            </PillTabPanel>}
        </> : <>
          {inspection}
          <div className="border-t border-[#e2e8f0] pt-4"><RobotLifecycleSection robot={robot} /></div>
        </>}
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
    rename.mutate({ id: robot.id, requestId: crypto.randomUUID(), expectedConfigVersion: robot.configVersion, displayName }, { onSuccess: () => setDraft(null) })
  }
  const stale = rename.isError && apiErrorCode(rename.error) === 'ROBOT_CONCURRENCY_CONFLICT'
  if (draft === null) return (
    <section aria-label="Tên robot" className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
      <p className="min-w-0 text-[#334155]"><span className="text-[#64748b]">Tên robot: </span><span className="font-semibold text-[#0f172a]">{current || '-'}</span></p>
      <button type="button" aria-label="Đổi tên" title="Đổi tên" onClick={() => setDraft(current)}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-[#475569] transition-colors duration-150 hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2d719e] motion-reduce:transition-none"><Pencil size={15} aria-hidden="true" /></button>
    </section>
  )
  return (
    <form aria-label="Đổi tên robot" className="space-y-2 rounded-lg border border-[#e2e8f0] p-3" onSubmit={submit}>
      <label className={labelClass} htmlFor={`robot-rename-${robot.id}`}>Tên robot</label>
      <input id={`robot-rename-${robot.id}`} className={inputClass} required maxLength={150} autoFocus disabled={rename.isPending} value={draft} placeholder="Ví dụ: Robot hướng dẫn 1"
        aria-describedby={`robot-rename-hint-${robot.id}`} onChange={event => { setDraft(event.target.value); if (!rename.isPending && !stale) rename.reset() }} />
      <p id={`robot-rename-hint-${robot.id}`} className="text-xs text-[#64748b]">{robotNameHint}</p>
      {rename.isError && <Notice tone="danger" action={stale && <RefreshButton refreshing={refreshing} onClick={() => { rename.reset(); onRefresh() }} label="Tải lại" busyLabel="Đang tải…" />}>
        {robotRenameErrorText(rename.error)}
      </Notice>}
      <div className="flex justify-end gap-2">
        <button type="button" className={buttonClass('secondary', 'sm')} disabled={rename.isPending} onClick={stop}>Hủy</button>
        <button type="submit" className={buttonClass('primary', 'sm')} disabled={rename.isPending || !draft.trim() || draft.trim() === current.trim()}>{rename.isPending ? 'Đang lưu…' : 'Lưu'}</button>
      </div>
    </form>
  )
}

/**
 * Where each step sits in the one list; the step `nextStepOf` names is the open one: register (1), the key (2), the
 * connection (3), the map (4) and the deployment check (5).
 */
const stepIndex: Partial<Record<Exclude<NextStep, null>, number>> = { key: 1, connect: 2, map: 3, scanning: 3, minipc: 3, deploy: 4 }
/** The server steps that mean the MiniPC has not yet reported on the assigned map (the Map step not done). */
const connectSteps: ReadonlyArray<RobotReadinessNextStep> = ['ASSIGN_MAP', 'CONFIRM_CONNECTION', 'CONFIGURE_MINIPC']
const IDENTITY_STEP = 1
const MAP_STEP = 3
const DEPLOY_STEP = 4

/** The one-time key the setup dialog owns while it is on screen, and issuing it. */
type KeyChange = { secret: RobotCredentialSecret | null; pending: boolean; error: string | null
  /** The hint of the key the rotation on screen revoked, or null. */
  revokedHint: string | null
  issue: () => void; rotate: () => void; clear: () => void }

/**
 * One list, each job in one step with its own content and button: register, MiniPC identity (key issued right there),
 * the connection with that key, which needs no map (ADR-0092), the map (assign, change, clear, load status) and the
 * deployment check, locked while the robot scans a map. While a new key is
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
  const [confirmUnassign, setConfirmUnassign] = useState(false)
  const secret = keyChange.secret
  const current = secret ? IDENTITY_STEP : next ? stepIndex[next] ?? null : null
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
  const stepKind = (index: number) => buttonClass(index === current ? 'primary' : 'secondary', 'sm')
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
        {miniPc === 'issue' && <button type="button" className={stepKind(IDENTITY_STEP)} disabled={keyChange.pending || Boolean(runningLine)} onClick={keyChange.issue}><KeyRound size={13} aria-hidden="true" />{keyChange.pending ? setupText.issuingKey : setupText.issueKey}</button>}
        {miniPc === 'install' && secret && <>
          {keyChange.revokedHint && <p className="tdlg-key-old is-revoked flex flex-wrap items-center gap-2 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs text-[#64748b]">
            <span>Khóa cũ <span className="font-mono line-through">{keyChange.revokedHint}</span></span>
            <span className="rounded-full bg-[#fff1ef] px-2 py-0.5 font-semibold text-[#b23e31]">Đã thu hồi</span>
          </p>}
          <div className="tdlg-key-new"><MiniPcSetupScript robotCode={robot.robotCode} secret={secret.secret} onDone={keyChange.clear} /></div>
        </>}
        {(miniPc === 'issue' || miniPc === 'installed') && keyChange.error && <p role="alert" className="text-[#b23e31]">{keyChange.error}</p>}
        {miniPc === 'installed' && <>
          <p className="text-[#334155]">{identityLine ?? setupText.keyUnknown}</p>
          {hostMoved && <p className="text-xs text-[#475569]">{hostMovedText(robot, allRobots)}</p>}
          <BridgeLine robot={robot} />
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
        <div className="rounded-lg border border-[#e2e8f0] p-2.5">{map ? <RobotMapNavPose robot={robot} map={map} /> : <RobotNavControls robot={robot} />}</div>
        {keyStatus !== 'missing' && <ConnectionDetails robot={robot} />}
      </>,
    action: !assigned
      ? (!noUsableMaps && <button type="button" className={stepKind(MAP_STEP)} disabled={Boolean(mapBlocked)} onClick={onAssignMap}><MapIcon size={13} aria-hidden="true" />Gán bản đồ</button>)
      : <>
        <button type="button" className={buttonClass('secondary', 'sm')} disabled={Boolean(mapBlocked)} onClick={onAssignMap}><MapIcon size={13} aria-hidden="true" />Đổi bản đồ</button>
        <button type="button" className={buttonClass('danger', 'sm')} disabled={Boolean(mapBlocked)} onClick={() => setConfirmUnassign(true)}>Gỡ gán</button>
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
    action: assigned && !checking && <button type="button" className={stepKind(DEPLOY_STEP)} onClick={() => setChecking(true)}><ClipboardCheck size={13} aria-hidden="true" />{previous ? 'Kiểm tra lại' : 'Kiểm tra triển khai'}</button> }

  const steps: SetupStep[] = [{ label: setupText.steps.register, done: true, hint: '' }, identityStep, connectStep, mapStep, deployStep]
  return <>
    <SetupSteps title={setupText.setupTitle} steps={steps} current={current} currentTitled={titled && current !== null}
      note={scanning && <Notice role="none" tone="info" action={<Link to={mappingSessionPath(scanning.id)} className={buttonClass('secondary', 'sm')}>{mappingText.openSession}</Link>}>
        {mappingText.robotScanning(scanning.areaName, formatTime(scanning.startedAt))}
      </Notice>} />
    {confirmRotate && <ConfirmationDialog open tone="warn" withReason={false} title={`Cấp lại khóa của ${robot.robotCode}?`} description={credentialText.rotateWarning}
      confirmLabel="Cấp lại khóa" onConfirm={() => { setConfirmRotate(false); keyChange.rotate() }} onCancel={() => setConfirmRotate(false)} />}
    {confirmUnassign && <RobotUnassignDialog robot={robot} onDone={() => setConfirmUnassign(false)} onCancel={() => setConfirmUnassign(false)} />}
  </>
}

/** A1/A2/B3 (ADR-0100 update): the Map section's navigation line also says whether the robot has a pose, and places it. */
function RobotMapNavPose({ robot, map }: { robot: PhysicalRobotOption; map: MapVersion }) {
  const placement = useInitialPosePlacement(robot)
  const detail = placement.diagnostics.data
  const pose = !detail?.assignedMapKey || detail.assignedMapKey === map.mapKey ? detail?.pose : null
  return (
    <RobotNavControls robot={robot} poseText={robot.navActive ? poseStatusText(robot, pose, Boolean(detail?.telemetryFresh)) : undefined}
      poseAction={<InitialPoseButton robot={robot} placement={placement} />}>
      <RobotMapPose robot={robot} map={map} placement={placement} />
    </RobotNavControls>
  )
}

function RobotNavControls({ robot, poseText, poseAction, children }: { robot: PhysicalRobotOption; poseText?: string; poseAction?: ReactNode; children?: ReactNode }) {
  const { setNav, active409, disabledReason, busy, error, startNav, stopNav } = useRobotNav(robot)
  const [confirmStop, setConfirmStop] = useState(false)

  const hasNewerError = Boolean(robot.lastNavErrorCode) && (
    !robot.navChangedAt
    || !robot.lastNavErrorAt
    || Date.parse(robot.lastNavErrorAt) >= Date.parse(robot.navChangedAt)
  )
  const errorLines = robot.lastNavErrorMessage?.trim().split(/\r?\n/) ?? []
  const hasMultilineLog = errorLines.length > 1

  let statusText = 'Tắt'
  if (robot.openNavCommandKind === 'StartNav') statusText = 'Đang bật...'
  else if (robot.openNavCommandKind === 'StopNav') statusText = 'Đang tắt...'
  // A2: beside the pose status the line reads "Đang chạy · Vị trí: …"; alone it keeps the start time.
  else if (robot.navActive) statusText = robot.navChangedAt && !poseText ? `Đang chạy từ ${formatTime(robot.navChangedAt)}` : 'Đang chạy'
  else if (hasNewerError) statusText = `Bật thất bại: ${navErrorReason(robot.lastNavErrorCode, robot.lastNavErrorMessage)}`

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-[#334155]">
          <span className="font-medium text-[#0f172a]">Dẫn đường: </span>
          <span className={hasNewerError && !robot.navActive && !robot.openNavCommandKind ? 'font-medium text-[#b23e31]' : undefined}>{statusText}</span>
          {poseText && <span data-testid="nav-pose-status"> · {poseText}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-2">
        {poseAction}
        {robot.navActive ? (
          <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={() => setConfirmStop(true)}>
            Tắt dẫn đường
          </button>
        ) : (
          <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy || Boolean(disabledReason)} onClick={startNav}>
            Bật dẫn đường
          </button>
        )}
        </div>
      </div>
      {disabledReason && <p className="text-xs text-[#64748b]">{disabledReason}</p>}
      {children}
      {hasNewerError && !robot.navActive && !robot.openNavCommandKind && hasMultilineLog && (
        <details className="rounded-lg border border-[#f5c8c2] bg-[#fff4f2] px-2.5 py-1.5 text-xs text-[#b23e31]">
          <summary className="cursor-pointer font-medium">Xem chi tiết lỗi</summary>
          <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-[#334155]">{robot.lastNavErrorMessage}</pre>
        </details>
      )}
      {error && !active409 && !confirmStop && <p role="alert" className="text-xs text-[#b23e31]">{error}</p>}
      {confirmStop && (
        <ConfirmationDialog
          open
          tone="danger"
          withReason={false}
          title={`Tắt dẫn đường ${robot.robotCode}?`}
          description="Robot sẽ dừng hệ thống dẫn đường trên bản đồ hiện tại. Khi cần chạy lại, bật dẫn đường lại tại đây."
          confirmLabel="Tắt dẫn đường"
          busy={setNav.isPending}
          busyLabel="Đang gửi…"
          error={setNav.isError ? errorText(setNav.error) : undefined}
          onConfirm={() => stopNav(() => setConfirmStop(false))}
          onCancel={() => { setConfirmStop(false); setNav.reset() }}
        />
      )}
    </div>
  )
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

function RobotLifecycleSection({ robot }: { robot: PhysicalRobotOption }) {
  const deactivate = useDeactivateRobot()
  const activate = useActivateRobot()
  const [confirming, setConfirming] = useState(false)
  const tours = useRobotAffectedTours(robot.id, undefined, confirming && !robot.deactivatedAt)
  const input = { id: robot.id, requestId: crypto.randomUUID(), expectedConfigVersion: robot.configVersion }
  const runningLine = robot.deactivatedAt ? null : runningTourLine(robot)
  return <>
    <DetailSection title="Trạng thái sử dụng" subject={robot.deactivatedAt ? 'Ngừng sử dụng' : 'Đang sử dụng'}
      action={robot.deactivatedAt
        ? <button type="button" className={buttonClass('secondary', 'sm')} disabled={activate.isPending} onClick={() => activate.mutate(input)}>Kích hoạt lại</button>
        : <button type="button" className={buttonClass('danger', 'sm')} disabled={Boolean(runningLine)} onClick={() => setConfirming(true)}>Ngừng sử dụng</button>}>
      <RunningTourLine text={runningLine} />
      {activate.isError && <p role="alert" className="text-sm text-[#b23e31]">{errorText(activate.error)}</p>}
    </DetailSection>
    {confirming && <ConfirmationDialog open tone="danger" requireReason reasonLabel="Lý do ngừng sử dụng" reasonPlaceholder="Ví dụ: Robot hỏng bánh xe, đưa đi sửa" title={`Ngừng sử dụng ${robot.robotCode}?`}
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
    const key = `${robot.configVersion}:${on}:${note}`
    const requestId = attempt?.key === key ? attempt.requestId : crypto.randomUUID()
    if (attempt?.key !== key) setAttempt({ key, requestId })
    setDispatch.mutate({ id: robot.id, robotCode: robot.robotCode, requestId, expectedConfigVersion: robot.configVersion, enabled: on,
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
    {confirming && <ConfirmationDialog open requireReason tone="warn"
      reasonLabel={confirming === 'on' ? dispatchText.evidenceLabel : 'Lý do tắt'} reasonNote={confirming === 'on' ? dispatchText.evidenceNote : undefined}
      reasonPlaceholder={confirming === 'on' ? 'Ví dụ: Đã chạy thử có người giám sát, khu vực thông thoáng' : 'Ví dụ: Kết thúc buổi chạy thử'}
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
    const key = `${robot.configVersion}:${reason}`
    const requestId = attempt?.key === key ? attempt.requestId : crypto.randomUUID()
    if (attempt?.key !== key) setAttempt({ key, requestId })
    release.mutate({ id: robot.id, robotCode: robot.robotCode, requestId, expectedConfigVersion: robot.configVersion, reason },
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
    {confirming && <ConfirmationDialog open requireReason reasonLabel="Đã kiểm tra gì tại chỗ" reasonPlaceholder="Ví dụ: Robot đứng yên, không vật cản, pin đủ"
      title={`Trả ${robot.robotCode} về sử dụng?`}
      description="Chỉ xác nhận khi bạn đang ở bên robot và đã thấy robot đứng yên, an toàn. Trang web không phải nút dừng khẩn cấp: nếu robot còn chạy, dùng nút dừng trên robot."
      confirmLabel="Trả robot" busy={release.isPending} busyLabel="Đang lưu…" error={release.isError ? releaseInspectionError(release.error) : undefined}
      onConfirm={confirm} onCancel={() => { setConfirming(false); release.reset() }} />}
  </>
}
