import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Bot, CircleCheck, CircleX, Info, LoaderCircle, MapIcon, Radar, TriangleAlert, UserRound } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { LoadErrorPanel, LoadingPanel, PageHeader } from '../../components/ui/ConsolePrimitives'
import { Notice } from '../../components/ui/Notice'
import { formatDateTime, formatMinutesSeconds, formatTime } from '../../components/ui/date-time'
import type { StatusTone } from '../../components/ui/status-tone'
import { buttonClass } from '../../components/ui/ui-classes'
import { useNow } from '../../features/staff/use-now'
import { DeploymentCheckModal } from '../../features/technical/DeploymentCheckForm'
import { MapPreview } from '../../features/technical/MapVersionTable'
import { RobotMapAssignmentModal } from '../../features/technical/RobotMapAssignmentModal'
import { TechnicalPage, ToneBadge, TechPanelHead, techPanelClass } from '../../features/technical/TechnicalUi'
import type { MappingSessionView } from '../../features/technical/api/mapping-sessions'
import { apiErrorCode, errorText, mappingEndReasonText, mappingText } from '../../features/technical/technical-format'
import { isOpenMappingSession, useCancelMappingSession, useMappingPreview, useMappingSession, useStopMappingSession } from '../../features/technical/technical-hooks'
import { mappingStartPath } from '../../features/technical/technical-nav'
import { poseOnPreview, scanStatusLine, type ScanStatusLine } from '../../features/technical/scan-status'

/** How long a running scan may wait for its first picture before the page points at the robot side. */
const NO_PREVIEW_WARN_MS = 60_000
/** The tallest the map may grow on screen; a wide area is capped by the panel width instead. */
const MAP_MAX_HEIGHT_PX = 520

const stateTone: Record<MappingSessionView['state'], StatusTone> = { RUNNING: 'info', SAVING: 'info', COMPLETED: 'ok', CANCELLED: 'muted', FAILED: 'danger' }

/**
 * One robot scan (ADR-0092), read from the server on every load so a reload lands back here. While the scan is open the
 * map being built fills the panel, with the status and the clock floating over it and Kết thúc or Hủy at its foot. Once it
 * ended there is no picture left (the server keeps frames only while scanning), so the page shows one result card with
 * the next step instead. The robot is driven on the MiniPC; this page never moves it.
 */
export default function TechnicalMappingSessionPage() {
  const { sessionId = '' } = useParams()
  const session = useMappingSession(sessionId)
  const data = session.data
  return (
    <TechnicalPage>
      <PageHeader eyebrow="Chuẩn bị" title={data ? `Quét bản đồ ${data.areaName}` : 'Quét bản đồ'} back={{ to: '/technical/maps', label: 'Bản đồ' }}
        badge={data && <ToneBadge tone={stateTone[data.state]}>{mappingText.stateLabel[data.state]}</ToneBadge>}
        description={data ? <SessionMeta session={data} /> : undefined} />
      {session.isPending ? <LoadingPanel label="Đang tải phiên quét…" />
        : session.isError && !data ? <LoadErrorPanel title={errorText(session.error)} onRetry={() => void session.refetch()} />
          : data && <SessionBody session={data} />}
    </TechnicalPage>
  )
}

/** Robot, area and who started it, each once, under the title. */
function SessionMeta({ session }: { session: MappingSessionView }) {
  return (
    <span className="mt-0.5 flex flex-wrap gap-x-5 gap-y-1.5">
      <MetaItem icon={<Bot size={15} aria-hidden="true" />} label="Robot">
        <b className="font-semibold text-[#0f172a]">{session.robotDisplayName || session.robotCode}</b>
        {session.robotDisplayName && <span className="font-mono text-xs">{session.robotCode}</span>}
      </MetaItem>
      <MetaItem icon={<MapIcon size={15} aria-hidden="true" />} label="Khu vực">
        Khu vực <b className="font-semibold text-[#0f172a]">{session.areaName}</b><span className="font-mono text-xs">{session.areaKey}</span>
      </MetaItem>
      <MetaItem icon={<UserRound size={15} aria-hidden="true" />} label="Bắt đầu">
        Bắt đầu {formatDateTime(session.startedAt)}{session.startedByName && <> bởi <b className="font-semibold text-[#0f172a]">{session.startedByName}</b></>}
      </MetaItem>
    </span>
  )
}

function MetaItem({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return <span data-meta={label} className="inline-flex min-w-0 flex-wrap items-center gap-1.5 text-[#64748b]"><span className="shrink-0 text-[#94a3b8]">{icon}</span>{children}</span>
}

function SessionBody({ session }: { session: MappingSessionView }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const stop = useStopMappingSession()
  const cancel = useCancelMappingSession()
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [modal, setModal] = useState<'assign' | 'deploy' | null>(null)
  const invalidatedCompleted = useRef<string | null>(null)
  useEffect(() => {
    if (session.state !== 'COMPLETED' || invalidatedCompleted.current === session.id) return
    invalidatedCompleted.current = session.id
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['technical', 'maps'] }),
      queryClient.invalidateQueries({ queryKey: ['technical', 'map-areas'] }),
      queryClient.invalidateQueries({ queryKey: ['technical', 'physical-robots'] }),
    ])
  }, [queryClient, session.id, session.state])
  const open = isOpenMappingSession(session)
  const now = useNow(open ? 1000 : 60_000)
  // The scan clock starts with the robot's first picture; until then the page counts the wait from the start instead.
  const firstPreviewAt = session.firstPreviewAt ?? null
  const waitingForRobot = session.state === 'RUNNING' && !firstPreviewAt
  const waitedMs = Math.max(0, now - Date.parse(session.startedAt))
  const scanned = firstPreviewAt ? Math.max(0, ((session.endedAt ? Date.parse(session.endedAt) : now) - Date.parse(firstPreviewAt)) / 1000) : null
  const rescan = () => navigate(mappingStartPath({ robotId: session.robotId, areaKey: session.areaKey }))
  return (
    // Keyed on open/ended so the switch from the live map to the result card settles in instead of jumping.
    <div key={open ? 'open' : 'ended'} className="ui-fade-in">
      {open
        ? <LiveScan session={session} stop={stop} cancelBusy={cancel.isPending} onCancel={() => setConfirmCancel(true)}
          statusLine={scanStatusLine(session, now)} waitingForRobot={waitingForRobot} waitedMs={waitedMs} scanned={scanned} />
        : <ScanResult
            session={session}
            scanned={scanned}
            onAssign={() => setModal('assign')}
            onDeployCheck={() => setModal('deploy')}
            onRescan={rescan}
          />}
      {modal === 'assign' && session.resultMapVersionId && (
        <RobotMapAssignmentModal
          initialMapVersionId={session.resultMapVersionId}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'deploy' && session.resultMapVersionId && (
        <DeploymentCheckModal
          robotCode={session.reassignedRobotCode || session.robotCode}
          mapVersionId={session.resultMapVersionId}
          onClose={() => setModal(null)}
        />
      )}
      {confirmCancel && <ConfirmationDialog open tone="danger" requireReason reasonLabel={mappingText.cancelReasonLabel} reasonPlaceholder="Ví dụ: lái sai đường, quét lại từ đầu."
        title={mappingText.cancelTitle(session.areaName)} description={mappingText.cancelDescription} confirmLabel={mappingText.cancel}
        busy={cancel.isPending} busyLabel="Đang hủy…" error={cancel.isError ? errorText(cancel.error) : undefined}
        onConfirm={reason => cancel.mutate({ id: session.id, reason }, { onSuccess: () => setConfirmCancel(false) })}
        onCancel={() => { setConfirmCancel(false); cancel.reset() }} />}
    </div>
  )
}

const hudCardClass = 'rounded-xl bg-white/[0.92] px-3.5 py-2.5 shadow-[0_4px_14px_rgba(15,23,42,0.08)] backdrop-blur-sm'

/**
 * An open scan: the map as the panel's background. From the small breakpoint up the status, the clock and the action bar
 * float over the map's edges; on a phone they stack above and below it so nothing covers the picture.
 */
function LiveScan({ session, stop, cancelBusy, onCancel, statusLine, waitingForRobot, waitedMs, scanned }: {
  session: MappingSessionView
  stop: ReturnType<typeof useStopMappingSession>
  cancelBusy: boolean
  onCancel: () => void
  statusLine: ScanStatusLine | null
  waitingForRobot: boolean
  waitedMs: number
  scanned: number | null
}) {
  const running = session.state === 'RUNNING'
  const preview = useMappingPreview(session)
  const hasImage = Boolean(preview.data)
  // The wait counter turns to the warning colour with the status line's own one-minute hint.
  const waitedTooLong = waitingForRobot && waitedMs >= NO_PREVIEW_WARN_MS
  const stopCode = stop.isError ? apiErrorCode(stop.error) : null
  return (
    <section className={techPanelClass} aria-label="Phiên quét">
      <div className="relative flex flex-col gap-3 bg-[#e9eef3] p-3 sm:grid sm:min-h-[420px] sm:place-items-center sm:px-5 sm:pt-14 sm:pb-[76px]">
        <div className="flex flex-wrap items-start justify-between gap-2.5 sm:pointer-events-none sm:absolute sm:inset-x-3.5 sm:top-3.5">
          <div className={`${hudCardClass} min-w-0 max-w-[460px] flex-1 sm:pointer-events-auto sm:flex-none`}>
            <span className="sr-only">Trạng thái</span>
            <div className="flex items-start gap-2 text-sm">
              <span className="relative mt-[5px] flex size-2.5 shrink-0" aria-hidden="true">
                <span className="absolute inset-0 animate-ping rounded-full bg-[#2d719e] opacity-50 motion-reduce:hidden" />
                <span className="relative size-2.5 rounded-full bg-[#2d719e]" />
              </span>
              <div className="min-w-0 font-semibold">{statusLine ? <StatusLine line={statusLine} /> : mappingText.stateLabel[session.state]}</div>
            </div>
          </div>
          <div className={`${hudCardClass} shrink-0 text-right sm:pointer-events-auto`}>
            {waitingForRobot
              ? <><span className="block text-xs text-[#64748b]">{mappingText.waitingForRobot}</span>
                <b className={`block text-[22px] leading-tight font-bold tabular-nums ${waitedTooLong ? 'text-amber-800' : 'text-[#0f172a]'}`}>{formatMinutesSeconds(waitedMs / 1000)}</b></>
              : <><span className="block text-xs text-[#64748b]">{mappingText.scanTime}</span>
                <b className="block text-[22px] leading-tight font-bold text-[#0f172a] tabular-nums">{scanned === null ? '-' : formatMinutesSeconds(scanned)}</b></>}
          </div>
        </div>

        <ScanPicture session={session} preview={preview} waiting={running && !session.robotMapRunning} />

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-[14px] bg-white py-2.5 pr-3 pl-4 shadow-[0_6px_18px_rgba(15,23,42,0.1)] sm:absolute sm:inset-x-3.5 sm:bottom-3.5">
          <p className="min-w-0 flex-1 basis-64 text-[13px] text-[#475569]">{running ? mappingText.guide : mappingText.savingDetail}</p>
          <div className="flex flex-wrap items-center gap-2">
            {running && <button type="button" className={buttonClass('primary')} disabled={!session.robotMapRunning || stop.isPending} aria-describedby={session.robotMapRunning ? undefined : 'scan-finish-hint'}
              onClick={() => { stop.reset(); stop.mutate(session.id) }}>{stop.isPending ? mappingText.finishing : mappingText.finish}</button>}
            <button type="button" className={buttonClass('danger')} disabled={cancelBusy} onClick={onCancel}>{mappingText.cancel}</button>
          </div>
          {running && !session.robotMapRunning && <p id="scan-finish-hint" className="w-full text-xs text-[#64748b]">{mappingText.finishNeedsStart}</p>}
        </div>
      </div>

      {running && stop.isError && <div className="px-[18px] pt-3">
        <Notice role="alert" tone="danger"
          action={<button type="button" className={buttonClass('secondary', 'sm')} disabled={stop.isPending} onClick={() => stop.mutate(session.id)}>{mappingText.retry}</button>}>
          {stopCode && <p>{mappingText.codeLabel}: <span className="font-mono">{stopCode}</span></p>}
          <p>{errorText(stop.error)}</p>
          {session.robotMapRunning && <p className="mt-0.5 text-xs">{mappingText.retryStop}</p>}
        </Notice>
      </div>}
      {hasImage && session.lastPreviewAt && <p className="px-[18px] py-3 text-[13px] text-[#64748b]">{mappingText.lastPreview(formatTime(session.lastPreviewAt))}</p>}
    </section>
  )
}

/**
 * The newest frame, fetched with the signed-in client as a blob. The object URL is made and revoked by the effect that
 * puts it on the image, so a new frame (hub event or polled session) frees the old one and nothing leaks on leave.
 * Before the first frame the area is a short note, not a large empty box.
 */
function ScanPicture({ session, preview, waiting }: { session: MappingSessionView; preview: ReturnType<typeof useMappingPreview>; waiting: boolean }) {
  const image = useRef<HTMLImageElement>(null)
  const blob = preview.data ?? null
  const [ratio, setRatio] = useState<number | null>(null)
  useEffect(() => {
    if (!blob || !image.current) return
    const url = URL.createObjectURL(blob)
    image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [blob])
  const saving = session.state === 'SAVING'
  const pose = poseOnPreview(session)
  const knownRatio = ratio ?? (session.previewImage && session.previewImage.height > 0 ? session.previewImage.width / session.previewImage.height : null)
  if (blob) {
    return (
      // Sized from the picture's own shape so the robot marker (placed in percent) stays on the right cell.
      <div className="relative mx-auto w-full max-w-[720px]" style={knownRatio ? { width: `min(100%, 720px, ${Math.round(MAP_MAX_HEIGHT_PX * knownRatio)}px)` } : undefined}>
        <img ref={image} alt={mappingText.previewAlt(session.areaName)}
          onLoad={event => { const img = event.currentTarget; if (img.naturalWidth && img.naturalHeight) setRatio(img.naturalWidth / img.naturalHeight) }}
          className={`block h-auto w-full rounded-xl border border-[#e2e8f0] bg-[#cdcdcd] transition-opacity duration-200 motion-reduce:transition-none ${saving ? 'opacity-60 saturate-50' : ''}`}
          style={{ imageRendering: 'pixelated' }} />
        {pose && !saving && <RobotMarker {...pose} />}
        {saving && <div className="absolute inset-0 grid place-items-center">
          <span role="status" className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-[13px] font-semibold text-[#1f5379] shadow-[0_6px_18px_rgba(15,23,42,0.12)]">
            <LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{mappingText.saving}
          </span>
        </div>}
      </div>
    )
  }
  if (preview.isError) {
    return (
      <div role="alert" className="mx-auto flex w-full max-w-[520px] flex-col items-center gap-2 rounded-xl bg-white px-4 py-8 text-center text-[13px] text-[#b23e18]">
        <p>{errorText(preview.error)}</p>
        <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void preview.refetch()}>Tải lại ảnh</button>
      </div>
    )
  }
  const firstFrameDue = waiting || !session.firstPreviewAt
  return (
    <div role="status" className="mx-auto flex min-h-[220px] w-full max-w-[520px] flex-col items-center justify-center gap-2.5 rounded-xl bg-[repeating-linear-gradient(45deg,#f6f9fc_0_10px,#f1f5f9_10px_20px)] p-6 text-center">
      <span className="relative grid size-[52px] place-items-center rounded-full bg-white text-[#2d719e] shadow-[0_1px_3px_rgba(0,0,0,0.06)]" aria-hidden="true">
        {!preview.isPending && !saving && <span className="absolute inset-0 animate-ping rounded-full border-2 border-[#2d719e] opacity-30 [animation-duration:2.2s] motion-reduce:hidden" />}
        {preview.isPending || saving ? <LoaderCircle size={22} className="animate-spin motion-reduce:animate-none" /> : <Radar size={22} />}
      </span>
      <b className="text-sm font-semibold text-[#0f172a]">{preview.isPending ? 'Đang tải ảnh…' : saving ? mappingText.saving : firstFrameDue ? mappingText.waitingFirstImage : mappingText.noPreview}</b>
      {!preview.isPending && !saving && firstFrameDue && <p className="max-w-[340px] text-[13px] text-[#475569]">{mappingText.waitingFirstImageDetail}</p>}
    </div>
  )
}

/** The robot on the picture: a dot at its position and an arrow for where it faces (east is 0°, turning left is positive). */
function RobotMarker({ left, top, rotate }: { left: number; top: number; rotate: number }) {
  return (
    <svg data-testid="robot-pose" role="img" aria-label="Vị trí robot" viewBox="-12 -12 24 24" width="26" height="26"
      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 overflow-visible"
      style={{ left: `${left}%`, top: `${top}%` }}>
      <g transform={`rotate(${rotate})`}>
        <path d="M5 0 L13 0 M9 -4 L13 0 L9 4" fill="none" stroke="#2d719e" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <circle r="5.5" fill="#2d719e" stroke="#fff" strokeWidth="2" />
    </svg>
  )
}

const lineTone = { info: 'text-[#0f172a]', warn: 'text-amber-800', danger: 'text-[#b23e31]' }

/** The scan's one status line; a bad status carries what to do under it. */
function StatusLine({ line }: { line: ScanStatusLine }) {
  return <>
    <span data-status={line.kind} className={lineTone[line.tone]}>{line.text}</span>
    {line.hint && <span role="alert" className={`mt-1.5 block rounded-lg px-2.5 py-1.5 text-xs font-normal ${line.tone === 'danger' ? 'bg-[#fff4f2] text-[#b23e31]' : 'bg-amber-50 text-amber-800'}`}>
      {line.hint.before}{line.hint.command && <> <code className="rounded bg-white px-1 font-mono">{line.hint.command}</code></>}{line.hint.after && ` ${line.hint.after}`}
    </span>}
  </>
}

/** A finished session: one card that says how it ended and what to do next, then the facts. */
function ScanResult({ session, scanned, onAssign, onDeployCheck, onRescan }: { session: MappingSessionView; scanned: number | null; onAssign: () => void; onDeployCheck: () => void; onRescan: () => void }) {
  const completed = session.state === 'COMPLETED'
  const failed = session.state === 'FAILED'
  const autoReassigned = Boolean(session.reassignedRobotCode || session.reassignRobotAfterSave)
  const icon = completed ? <CircleCheck size={24} /> : failed ? <TriangleAlert size={24} /> : <CircleX size={24} />
  const iconTone = completed ? 'bg-emerald-50 text-emerald-700' : failed ? 'bg-[#fff4f2] text-[#b23e31]' : 'bg-[#eef2f6] text-[#5d7085]'
  return (
    <>
      <section className={`${techPanelClass} mx-auto max-w-[720px]`} aria-label="Kết quả phiên quét">
        <div className="flex flex-col items-center gap-3 px-6 pt-7 pb-5 text-center">
          <span className={`grid size-12 place-items-center rounded-[14px] ${iconTone}`} aria-hidden="true">{icon}</span>
          <div role={failed ? 'alert' : 'status'} className="flex flex-col items-center gap-1.5">
            {completed && <>
              <h2 className="text-xl font-bold text-[#0f172a]">{mappingText.done(session.areaName, session.resultVersionNumber)}</h2>
              <p className="max-w-[520px] text-sm leading-relaxed text-[#475569]">
                {autoReassigned && session.replacedVersionNumber != null
                  ? `v${session.resultVersionNumber} đã thay v${session.replacedVersionNumber} (chưa kiểm). ${session.reassignedRobotCode || session.robotCode} đang nạp v${session.resultVersionNumber}.`
                  : mappingText.doneNext}
              </p>
            </>}
            {session.state === 'CANCELLED' && <>
              <h2 className="text-xl font-bold text-[#0f172a]">{mappingText.cancelled}</h2>
              <p className="max-w-[520px] text-sm leading-relaxed text-[#475569]">{session.endNote && <>{mappingText.cancelledReason(session.endNote)} </>}{mappingText.noVersion}</p>
            </>}
            {failed && <>
              <h2 className="text-xl font-bold text-[#0f172a]">{mappingText.failed}</h2>
              <p className="max-w-[520px] text-sm leading-relaxed text-[#475569]">{mappingEndReasonText(session.endReason)} {mappingText.noVersion}</p>
              {session.robotMapRunning && <p className="max-w-[520px] text-sm leading-relaxed text-[#475569]">{mappingText.stillRunning}</p>}
              <p className="text-sm text-[#475569]">{mappingText.codeLabel}: <span className="font-mono text-[#b23e31]">{session.endReason ?? '-'}</span></p>
            </>}
          </div>
          <div className="mt-1.5 flex flex-wrap justify-center gap-2">
            {completed
              ? session.resultMapVersionId && <>
                {autoReassigned
                  ? <button type="button" className={buttonClass('primary')} onClick={onDeployCheck}>Kiểm tra triển khai</button>
                  : <button type="button" className={buttonClass('primary')} onClick={onAssign}>Gán robot</button>}
                <Link to="/technical/maps" className={buttonClass('secondary')}>{mappingText.backToMaps}</Link>
              </>
              : <>
                <button type="button" className={buttonClass('primary')} onClick={onRescan}>{mappingText.rescanArea(session.areaName)}</button>
                <Link to="/technical/maps" className={buttonClass('secondary')}>{mappingText.backToMaps}</Link>
              </>}
          </div>
        </div>
        <dl className="grid gap-x-6 border-t border-[#f1f5f9] px-6 pt-1 pb-[18px] sm:grid-cols-2">
          <ResultFact label={mappingText.scanTime}>{scanned === null ? '-' : <span className="tabular-nums">{formatMinutesSeconds(scanned)}</span>}</ResultFact>
          <ResultFact label={mappingText.versionFact}>{completed ? mappingText.versionUnchecked(session.resultVersionNumber) : mappingText.versionNone}</ResultFact>
          <ResultFact label="Bắt đầu">{formatDateTime(session.startedAt)}{session.startedByName ? ` bởi ${session.startedByName}` : ''}</ResultFact>
          <ResultFact label="Kết thúc">{session.endedAt ? formatDateTime(session.endedAt) : '-'}</ResultFact>
        </dl>
      </section>
      {completed && session.resultMapVersionId ? (
        <section className={`${techPanelClass} mx-auto mt-4 max-w-[720px]`} aria-label="Bản đồ đã lưu">
          <TechPanelHead
            title="Bản đồ đã lưu"
            description={session.resultVersionNumber ? `${session.areaName} · v${session.resultVersionNumber}` : session.areaName}
          />
          <div className="px-[18px] pb-4">
            <MapPreview
              mapVersionId={session.resultMapVersionId}
              label={session.resultVersionNumber ? `${session.areaName} · v${session.resultVersionNumber}` : session.areaName}
              maxHeightClassName="max-h-[520px]"
            />
          </div>
        </section>
      ) : (
        <p className="mx-auto mt-3 flex max-w-[720px] items-start justify-center gap-1.5 text-center text-[12.5px] text-[#64748b]">
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />{mappingText.noImageAfterEnd}
        </p>
      )}
    </>
  )
}

function ResultFact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="pt-3"><dt className="text-[12.5px] text-[#64748b]">{label}</dt><dd className="mt-0.5 text-sm font-semibold text-[#0f172a]">{children}</dd></div>
}
