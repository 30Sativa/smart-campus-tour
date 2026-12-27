import { useState, type ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'
import { formatDateTime } from '../../components/ui/date-time'
import { Modal } from '../../components/ui/Drawer'
import { Notice } from '../../components/ui/Notice'
import { buttonClass } from '../../components/ui/ui-classes'
import { DeploymentCheckModal } from './DeploymentCheckForm'
import { KeyLeaveDialog } from './MiniPcSetupScript'
import { ReadinessBadge } from './ReadinessBadge'
import { RobotCredentialPanel } from './RobotCredentialPanel'
import { RobotMapAssignmentModal } from './RobotMapAssignmentModal'
import { isHeld, isReady, keyStatusOf, mainLineOf, nextStepOf, runsTour, SETUP_REFRESH_MS, SETUP_STEP } from './robot-setup-helpers'
import { setupText } from './robot-text'
import { PillTabPanel, PillTabs } from './TechnicalDialogParts'
import { errorText } from '../../api/error-text'
import type { PhysicalRobotOption } from '../robots/api/robots'
import { useAllPhysicalRobots } from '../robots/hooks'
import { useMapShortLabel } from '../maps/hooks'
import { useRobotCredential, useRobotCredentialChange } from './robot-hooks'
import { RobotNavControls } from './RobotNavControls'
import { RobotLifecycleSection, RobotDispatchSection, RobotInspectionSection } from './RobotOperationSections'
import { RobotNameSection } from './RobotNameSection'
import { RobotSetupSteps } from './RobotSetupSteps'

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
