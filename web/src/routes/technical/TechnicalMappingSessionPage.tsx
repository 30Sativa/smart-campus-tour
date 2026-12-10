import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { LoaderCircle } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { LoadErrorPanel, LoadingPanel, PageHeader } from '../../components/ui/ConsolePrimitives'
import { Notice } from '../../components/ui/Notice'
import { formatDateTime, formatMinutesSeconds, formatTime } from '../../components/ui/date-time'
import type { StatusTone } from '../../components/ui/status-tone'
import { buttonClass } from '../../components/ui/ui-classes'
import { useNow } from '../../features/staff/use-now'
import { MapPreview } from '../../features/technical/MapVersionTable'
import { RobotMapAssignmentModal } from '../../features/technical/RobotMapAssignmentModal'
import { DetailFact, TechPanelHead, TechnicalPage, ToneBadge, techPanelClass } from '../../features/technical/TechnicalUi'
import type { MappingSessionView } from '../../features/technical/api/mapping-sessions'
import { apiErrorCode, errorText, mappingEndReasonText, mappingText } from '../../features/technical/technical-format'
import { isOpenMappingSession, useCancelMappingSession, useMappingPreview, useMappingSession, useStopMappingSession } from '../../features/technical/technical-hooks'
import { mappingStartPath } from '../../features/technical/technical-nav'
import { poseOnPreview, scanStatusLine, type ScanStatusLine } from '../../features/technical/scan-status'

/** How long a running scan may wait for its first picture before the page points at the robot side. */
const NO_PREVIEW_WARN_MS = 60_000

const stateTone: Record<MappingSessionView['state'], StatusTone> = { RUNNING: 'info', SAVING: 'info', COMPLETED: 'ok', CANCELLED: 'muted', FAILED: 'danger' }

/**
 * One robot scan (ADR-0092), read from the server on every load so a reload lands back here: the map being built,
 * the time spent, and Kết thúc or Hủy. The robot is driven on the MiniPC; this page never moves it.
 */
export default function TechnicalMappingSessionPage() {
  const { sessionId = '' } = useParams()
  const session = useMappingSession(sessionId)
  const data = session.data
  return (
    <TechnicalPage>
      <PageHeader eyebrow="Chuẩn bị" title={data ? `Quét bản đồ ${data.areaName}` : 'Quét bản đồ'} back={{ to: '/technical/maps', label: 'Bản đồ' }}
        badge={data && <ToneBadge tone={stateTone[data.state]}>{mappingText.stateLabel[data.state]}</ToneBadge>}
        description={data ? `Robot ${data.robotDisplayName ? `${data.robotDisplayName} (${data.robotCode})` : data.robotCode} quét khu vực ${data.areaName}.` : undefined} />
      {session.isPending ? <LoadingPanel label="Đang tải phiên quét…" />
        : session.isError && !data ? <LoadErrorPanel title={errorText(session.error)} onRetry={() => void session.refetch()} />
          : data && <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <ScanPreview session={data} />
            <SessionPanel session={data} />
          </div>}
    </TechnicalPage>
  )
}

function ScanPreview({ session }: { session: MappingSessionView }) {
  if (session.state === 'COMPLETED' && session.resultMapVersionId) {
    return <SavedMapPreview session={session} mapVersionId={session.resultMapVersionId} />
  }
  return <LiveScanPreview session={session} />
}

function SavedMapPreview({ session, mapVersionId }: { session: MappingSessionView; mapVersionId: string }) {
  const label = session.resultVersionNumber ? `${session.areaName} · v${session.resultVersionNumber}` : session.areaName
  return (
    <section className={techPanelClass} aria-label="Bản đồ đã lưu">
      <TechPanelHead title="Bản đồ đã lưu" description={label} />
      <div className="px-[18px] pb-4">
        <MapPreview mapVersionId={mapVersionId} label={label} maxHeightClassName="max-h-[520px]" />
      </div>
    </section>
  )
}

/**
 * The newest frame, fetched with the signed-in client as a blob. The object URL is made and revoked by the effect that
 * puts it on the image, so a new frame (hub event or polled session) frees the old one and nothing leaks on leave.
 */
function LiveScanPreview({ session }: { session: MappingSessionView }) {
  const preview = useMappingPreview(session)
  const image = useRef<HTMLImageElement>(null)
  const blob = preview.data ?? null
  useEffect(() => {
    if (!blob || !image.current) return
    const url = URL.createObjectURL(blob)
    image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [blob])
  const waiting = session.state === 'RUNNING' && !session.robotMapRunning
  const pose = poseOnPreview(session)
  return (
    <section className={techPanelClass} aria-label="Bản đồ đang dựng">
      <TechPanelHead title="Bản đồ đang dựng" description={session.lastPreviewAt ? `Ảnh mới nhất lúc ${formatTime(session.lastPreviewAt)}` : undefined} />
      <div className="px-[18px] pb-4">
        {blob
          ? <div className="relative mx-auto w-fit max-w-full">
            <img ref={image} alt={mappingText.previewAlt(session.areaName)} className="block h-auto max-h-[520px] w-auto max-w-full rounded-xl border border-[#e2e8f0] bg-[#eef2f6]" style={{ imageRendering: 'pixelated' }} />
            {pose && <RobotMarker {...pose} />}
          </div>
          : preview.isError ? <div role="alert" className="flex flex-col items-center gap-2 rounded-xl bg-[#fff6f4] px-4 py-8 text-center text-[13px] text-[#b23e18]"><p>{errorText(preview.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void preview.refetch()}>Tải lại ảnh</button></div>
            : <p role="status" className="flex h-64 items-center justify-center rounded-xl bg-[#f1f5f9] px-4 text-center text-[13px] text-[#64748b]">{preview.isPending ? 'Đang tải ảnh…' : waiting ? mappingText.waitingStart : mappingText.noPreview}</p>}
      </div>
    </section>
  )
}

/** The robot on the picture: a dot at its position and an arrow for where it faces (east is 0°, turning left is positive). */
function RobotMarker({ left, top, rotate }: { left: number; top: number; rotate: number }) {
  return (
    <svg data-testid="robot-pose" role="img" aria-label="Vị trí robot" viewBox="-12 -12 24 24" width="24" height="24"
      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 overflow-visible"
      style={{ left: `${left}%`, top: `${top}%` }}>
      <g transform={`rotate(${rotate})`}>
        <path d="M5 0 L14 0 M10 -4 L14 0 L10 4" fill="none" stroke="#dc2626" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <circle r="5" fill="#dc2626" stroke="#fff" strokeWidth="2" />
    </svg>
  )
}

const lineTone = { info: 'text-[#0f172a]', warn: 'font-semibold text-amber-800', danger: 'font-semibold text-[#b23e31]' }

/** The scan's one status line; a bad status carries what to do under it. */
function StatusLine({ line }: { line: ScanStatusLine }) {
  return <>
    <span data-status={line.kind} className={lineTone[line.tone]}>{line.text}</span>
    {line.hint && <span role="alert" className={`mt-1 block rounded-lg px-2.5 py-1.5 text-xs ${line.tone === 'danger' ? 'bg-[#fff4f2] text-[#b23e31]' : 'bg-amber-50 text-amber-800'}`}>
      {line.hint.before}{line.hint.command && <> <code className="rounded bg-white px-1 font-mono">{line.hint.command}</code></>}{line.hint.after && ` ${line.hint.after}`}
    </span>}
  </>
}

function SessionPanel({ session }: { session: MappingSessionView }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const stop = useStopMappingSession()
  const cancel = useCancelMappingSession()
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [assigning, setAssigning] = useState(false)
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
  const running = session.state === 'RUNNING'
  // The scan clock starts with the robot's first picture; until then the page counts the wait from the start instead.
  const firstPreviewAt = session.firstPreviewAt ?? null
  const waitingForRobot = running && !firstPreviewAt
  const waitedMs = Math.max(0, now - Date.parse(session.startedAt))
  const statusLine = scanStatusLine(session, now)
  // The wait counter turns to the warning colour with the status line's own one-minute hint.
  const waitedTooLong = waitingForRobot && waitedMs >= NO_PREVIEW_WARN_MS
  const scanned = firstPreviewAt ? Math.max(0, ((session.endedAt ? Date.parse(session.endedAt) : now) - Date.parse(firstPreviewAt)) / 1000) : null
  const stopCode = stop.isError ? apiErrorCode(stop.error) : null
  const retryNewSession = () => navigate(mappingStartPath({ robotId: session.robotId, areaKey: session.areaKey }))
  return (
    <section className={techPanelClass} aria-label="Phiên quét">
      <TechPanelHead title="Phiên quét" />
      <div className="space-y-3 px-[18px] pb-4">
        <dl className="divide-y divide-[#f1f5f9]">
          <DetailFact label="Robot">{session.robotDisplayName ? `${session.robotDisplayName} (${session.robotCode})` : session.robotCode}</DetailFact>
          <DetailFact label="Khu vực">{session.areaName} <span className="font-mono text-xs text-[#64748b]">{session.areaKey}</span></DetailFact>
          {statusLine && <DetailFact label="Trạng thái"><StatusLine line={statusLine} /></DetailFact>}
          {waitingForRobot
            ? <DetailFact label={mappingText.waitingForRobot}>
              <span className={`tabular-nums ${waitedTooLong ? 'font-semibold text-amber-800' : ''}`}>{formatMinutesSeconds(waitedMs / 1000)}</span>
            </DetailFact>
            : <DetailFact label={mappingText.scanTime}>{scanned === null ? '-' : <span className="tabular-nums">{formatMinutesSeconds(scanned)}</span>}</DetailFact>}
          <DetailFact label="Bắt đầu">{formatDateTime(session.startedAt)}{session.startedByName ? ` bởi ${session.startedByName}` : ''}</DetailFact>
          {session.endedAt && <DetailFact label="Kết thúc">{formatDateTime(session.endedAt)}</DetailFact>}
        </dl>

        {running && <Notice role="none" tone="info">{mappingText.guide}</Notice>}
        {session.state === 'SAVING' && <Notice role="status" tone="info">
          <p className="flex items-center gap-1.5 font-semibold"><LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{mappingText.saving}</p>
          <p className="mt-0.5">{mappingText.savingDetail}</p>
        </Notice>}
        {session.state === 'COMPLETED' && <Notice role="status" tone="ok">
          <p className="font-semibold">{mappingText.done(session.areaName, session.resultVersionNumber)}</p>
          {session.resultMapVersionId && <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button type="button" className={buttonClass('primary', 'sm')} onClick={() => setAssigning(true)}>{mappingText.assignToCheck}</button>
            <Link to={`/technical/maps?map=${encodeURIComponent(session.resultMapVersionId)}`} className={buttonClass('secondary', 'sm')}>{mappingText.openVersion}</Link>
          </div>}
        </Notice>}
        {session.state === 'CANCELLED' && <Notice role="status" tone="muted">
          <p className="font-semibold">{mappingText.cancelled}</p>
          {session.endNote && <p className="mt-0.5">Lý do: {session.endNote}</p>}
          <p className="mt-0.5">{mappingText.noVersion}</p>
        </Notice>}
        {session.state === 'FAILED' && <Notice role="alert" tone="danger" action={<button type="button" className={buttonClass('secondary', 'sm')} onClick={retryNewSession}>{mappingText.retry}</button>}>
          <p className="font-semibold">{mappingText.failed}</p>
          <p className="mt-0.5">{mappingText.codeLabel}: <span className="font-mono">{session.endReason ?? '-'}</span>. {mappingEndReasonText(session.endReason)}</p>
          <p className="mt-0.5">{mappingText.noVersion}</p>
          {session.robotMapRunning && <p className="mt-0.5">{mappingText.stillRunning}</p>}
          <p className="mt-0.5 text-xs">{mappingText.retryNewSession}</p>
        </Notice>}
        {running && stop.isError && <Notice role="alert" tone="danger"
          action={<button type="button" className={buttonClass('secondary', 'sm')} disabled={stop.isPending} onClick={() => stop.mutate(session.id)}>{mappingText.retry}</button>}>
          {stopCode && <p>{mappingText.codeLabel}: <span className="font-mono">{stopCode}</span></p>}
          <p>{errorText(stop.error)}</p>
          {session.robotMapRunning && <p className="mt-0.5 text-xs">{mappingText.retryStop}</p>}
        </Notice>}

        {open && <div className="flex flex-wrap items-center gap-2 border-t border-[#f1f5f9] pt-3">
          {running && <button type="button" className={buttonClass('primary')} disabled={!session.robotMapRunning || stop.isPending} aria-describedby={session.robotMapRunning ? undefined : 'scan-finish-hint'}
            onClick={() => { stop.reset(); stop.mutate(session.id) }}>{stop.isPending ? mappingText.finishing : mappingText.finish}</button>}
          <button type="button" className={buttonClass('danger')} disabled={cancel.isPending} onClick={() => setConfirmCancel(true)}>{mappingText.cancel}</button>
          {running && !session.robotMapRunning && <p id="scan-finish-hint" className="w-full text-xs text-[#64748b]">{mappingText.finishNeedsStart}</p>}
        </div>}
      </div>
      {confirmCancel && <ConfirmationDialog open tone="danger" requireReason reasonLabel={mappingText.cancelReasonLabel} reasonPlaceholder="Ví dụ: lái sai đường, quét lại từ đầu."
        title={mappingText.cancelTitle(session.areaName)} description={mappingText.cancelDescription} confirmLabel={mappingText.cancel}
        busy={cancel.isPending} busyLabel="Đang hủy…" error={cancel.isError ? errorText(cancel.error) : undefined}
        onConfirm={reason => cancel.mutate({ id: session.id, reason }, { onSuccess: () => setConfirmCancel(false) })}
        onCancel={() => { setConfirmCancel(false); cancel.reset() }} />}
      {assigning && session.resultMapVersionId && (
        <RobotMapAssignmentModal
          robotId={session.robotId}
          fallbackRobotCode={session.robotCode}
          initialMapVersionId={session.resultMapVersionId}
          onClose={() => setAssigning(false)}
        />
      )}
    </section>
  )
}
