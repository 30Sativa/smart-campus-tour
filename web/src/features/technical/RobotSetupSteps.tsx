import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Check, ClipboardCheck, KeyRound, Map as MapIcon } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { RefreshButton } from '../../components/ui/ConsolePrimitives'
import { formatDateTime, formatTime } from '../../components/ui/date-time'
import { Notice } from '../../components/ui/Notice'
import { buttonClass } from '../../components/ui/ui-classes'
import { useNow } from '../../components/ui/use-now'
import { DeploymentCheckForm } from './DeploymentCheckForm'
import { CopyValue, MiniPcSetupScript } from './MiniPcSetupScript'
import { RobotUnassignDialog } from './RobotUnassignDialog'
import { mapBlockedLine } from './robot-readiness'
import { isReady, miniPcSetupOf, runningTourLine, type KeyStatus, type NextStep } from './robot-setup-helpers'
import { hostMovedText, isHostMoved, reportedMapText, setupText } from './robot-text'
import { useInitialPosePlacement } from './use-initial-pose-placement'
import { InitialPoseButton, RobotMapPose } from './RobotMapPose'
import { poseStatusText } from './robot-pose-status'
import { mappingSessionPath } from './technical-nav'
import { SetupSteps, type SetupStep } from './TechnicalUi'
import { errorText } from '../../api/error-text'
import type { PhysicalRobotOption, RobotCredentialView, RobotReadinessNextStep } from '../robots/api/robots'
import type { MapVersion } from '../maps/api/maps'
import { useAllMapVersions, useMapShortLabel } from '../maps/hooks'
import type { RobotCredentialSecret } from './api/robot-admin'
import { useReloadRobotMap } from './robot-hooks'
import { mappingText } from './mapping-text'
import { credentialStatusLine, credentialText } from './robot-key-text'
import { deploymentStepText, mapLoadStatusText, mapLoadTooSlow } from './deployment-text'
import { ConnectionBadge, BridgeLine, RunningTourLine } from './RobotStatusLines'
import { RobotNavControls } from './RobotNavControls'

function Facts({ items }: { items: Array<[string, ReactNode]> }) {
  return <dl className="grid gap-x-3 gap-y-1 text-[13px] sm:grid-cols-[minmax(0,10rem)_1fr]">{items.map(([label, value]) => <div key={label} className="contents"><dt className="text-[#64748b]">{label}</dt><dd className="min-w-0 break-words text-[#334155]">{value}</dd></div>)}</dl>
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
export function RobotSetupSteps({ robot, allRobots, keyStatus, credential, next, titled, refreshing, onRefresh, onAssignMap, onManageKey, keyChange }: {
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
