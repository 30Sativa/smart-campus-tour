import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Bot, Info, LoaderCircle, MapIcon, Radar, UserRound } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Drawer } from '../../components/ui/Drawer'
import { LoadErrorPanel, LoadingPanel, PageHeader } from '../../components/ui/ConsolePrimitives'
import { Notice } from '../../components/ui/Notice'
import { formatDateTime, formatMinutesSeconds, formatTime } from '../../components/ui/date-time'
import type { StatusTone } from '../../components/ui/status-tone'
import { buttonClass } from '../../components/ui/ui-classes'
import { useNow } from '../../features/staff/use-now'
import { DeploymentCheckModal } from '../../features/technical/DeploymentCheckForm'
import { MapPreview } from '../../features/technical/MapVersionTable'
import { MapPackageDownloadButton } from '../../features/technical/MapPackageDownloadButton'
import { RobotMapAssignmentModal } from '../../features/technical/RobotMapAssignmentModal'
import { DetailFact, TechnicalPage, ToneBadge, TechPanelHead, techPanelClass } from '../../features/technical/TechnicalUi'
import type { MappingSessionView } from '../../features/technical/api/mapping-sessions'
import { apiErrorCode, errorText, mapCheckStatus, mapSourceLabel, mapText, mappingEndReasonText, mappingText } from '../../features/technical/technical-format'
import { isOpenMappingSession, useCancelMappingSession, useMapVersions, useMappingPreview, useMappingSession, useStopMappingSession } from '../../features/technical/technical-hooks'
import { mappingStartPath } from '../../features/technical/technical-nav'
import { poseOnPreview, scanStatusLine, type ScanStatusLine } from '../../features/technical/scan-status'
import { ScanSteps } from '../../features/technical/ScanSteps'
import { scanSteps } from '../../features/technical/scan-steps'

/** How long a running scan may wait for its first picture before the page points at the robot side. */
const NO_PREVIEW_WARN_MS = 60_000
/**
 * How tall the map may grow: what the screen has left under the title and the map's caption, never under 300 px nor over
 * 680 px. A wide area is capped by the panel width instead.
 */
const MAP_MAX_HEIGHT = 'clamp(300px, 100dvh - 320px, 680px)'
/** The SVG filter that repaints the robot's grey picture in the page's colours (see ScanPalette). */
const SCAN_PALETTE_ID = 'scan-map-palette'

const stateTone: Record<MappingSessionView['state'], StatusTone> = { RUNNING: 'info', SAVING: 'info', COMPLETED: 'ok', CANCELLED: 'muted', FAILED: 'danger' }

/**
 * One robot scan (ADR-0092), read from the server on every load so a reload lands back here. The map is on the left and a
 * column on the right walks the scan's stages, with the clock and Kết thúc or Hủy under them. Once it ended the live
 * picture is gone (the server keeps frames only while scanning), so the left shows the saved version and the column
 * finishes its stages with the result and the next step. The robot is driven on the MiniPC; this page never moves it.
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

/** The live map and the saved map sit on the left; the stages, the clock and the actions keep one column on the right. */
const sessionGridClass = 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start'

/**
 * An open scan: the map being built on the left, and on the right the scan's stages, the clock and the two actions in one
 * column that keeps its place for the whole scan. On a phone the column drops under the map.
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
    <section aria-label="Phiên quét" className={sessionGridClass}>
      <div className={`${techPanelClass} min-w-0`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-[18px] py-3">
          <h2 className="text-[15px] font-semibold text-[#0f172a]">Bản đồ đang dựng</h2>
          {/* "Đang quét · ảnh mới … trước" already dates the picture; the clock time is printed only when the line says something else. */}
          {hasImage && session.lastPreviewAt && statusLine?.kind !== 'scanning' && <p className="text-[12.5px] text-[#64748b]">{mappingText.lastPreview(formatTime(session.lastPreviewAt))}</p>}
        </div>
        <div className="grid min-h-[240px] place-items-center bg-[#e9eef3] p-3 sm:p-5 lg:min-h-[420px]">
          <ScanPicture session={session} preview={preview} waiting={running && !session.robotMapRunning} />
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <ScanSteps steps={scanSteps(session)} footerIcon="live" footer={<>
          <span className="sr-only">Trạng thái</span>
          <div className="font-semibold">{statusLine ? <StatusLine line={statusLine} /> : mappingText.stateLabel[session.state]}</div>
        </>} />
        <div className="rounded-2xl bg-white px-4 py-3 shadow-[0_0_0_1px_#e2e8f0]">
          {waitingForRobot
            ? <><span className="block text-xs text-[#64748b]">{mappingText.waitingForRobot}</span>
              <b className={`block text-[26px] leading-tight font-bold tabular-nums ${waitedTooLong ? 'text-amber-800' : 'text-[#0f172a]'}`}>{formatMinutesSeconds(waitedMs / 1000)}</b></>
            : <><span className="block text-xs text-[#64748b]">{mappingText.scanTime}</span>
              <b className="block text-[26px] leading-tight font-bold text-[#0f172a] tabular-nums">{scanned === null ? '-' : formatMinutesSeconds(scanned)}</b></>}
        </div>
        <p className="px-1 text-[13px] leading-relaxed text-[#475569]">{running ? mappingText.guide : mappingText.savingDetail}</p>
        <div className="flex flex-col gap-2">
          {running && <button type="button" className={`${buttonClass('primary')} w-full`} disabled={!session.robotMapRunning || stop.isPending} aria-describedby={session.robotMapRunning ? undefined : 'scan-finish-hint'}
            onClick={() => { stop.reset(); stop.mutate(session.id) }}>{stop.isPending ? mappingText.finishing : mappingText.finish}</button>}
          {running && !session.robotMapRunning && <p id="scan-finish-hint" className="px-1 text-xs text-[#64748b]">{mappingText.finishNeedsStart}</p>}
          <button type="button" className={`${buttonClass('danger')} w-full`} disabled={cancelBusy} onClick={onCancel}>{mappingText.cancel}</button>
        </div>
        {running && stop.isError && <Notice role="alert" tone="danger"
          action={<button type="button" className={buttonClass('secondary', 'sm')} disabled={stop.isPending} onClick={() => stop.mutate(session.id)}>{mappingText.retry}</button>}>
          {stopCode && <p>{mappingText.codeLabel}: <span className="font-mono">{stopCode}</span></p>}
          <p>{errorText(stop.error)}</p>
          {session.robotMapRunning && <p className="mt-0.5 text-xs">{mappingText.retryStop}</p>}
        </Notice>}
      </div>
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
      <div className="relative mx-auto w-full max-w-[960px]" style={knownRatio ? { width: `min(100%, calc(${MAP_MAX_HEIGHT} * ${knownRatio.toFixed(4)}))`, maxWidth: 'none' } : undefined}>
        <ScanPalette />
        <img ref={image} alt={mappingText.previewAlt(session.areaName)}
          onLoad={event => { const img = event.currentTarget; if (img.naturalWidth && img.naturalHeight) setRatio(img.naturalWidth / img.naturalHeight) }}
          className={`block h-auto w-full rounded-xl border border-[#cbd5e1] bg-[#d5dee8] transition-opacity duration-200 motion-reduce:transition-none ${saving ? 'opacity-60' : ''}`}
          style={{ imageRendering: 'pixelated', filter: `url(#${SCAN_PALETTE_ID})` }} />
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

/**
 * The robot's grey picture (ROS: black occupied, white free, mid grey unknown) in the page's colours: walls dark navy,
 * free floor white, unknown a light blue grey, so the scanned room stands out instead of sitting in a heavy grey box.
 * Both unknown greys robots send (128 and 205) land on the light tone; the filter works in sRGB so the table is exact.
 */
function ScanPalette() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      <filter id={SCAN_PALETTE_ID} colorInterpolationFilters="sRGB">
        <feComponentTransfer>
          <feFuncR type="table" tableValues="0.090 0.463 0.835 0.835 1" />
          <feFuncG type="table" tableValues="0.169 0.520 0.871 0.871 1" />
          <feFuncB type="table" tableValues="0.251 0.580 0.910 0.910 1" />
        </feComponentTransfer>
      </filter>
    </svg>
  )
}

/**
 * The robot on the picture, seen from above: a rounded body with its two drive wheels and the lidar on top, the nose
 * pointing where it faces (east is 0°, turning left is positive), on a soft halo so it reads over the scan's speckles.
 */
function RobotMarker({ left, top, rotate }: { left: number; top: number; rotate: number }) {
  return (
    <svg data-testid="robot-pose" role="img" aria-label="Vị trí robot" viewBox="-18 -18 36 36" width="44" height="44"
      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 overflow-visible drop-shadow-[0_2px_4px_rgba(15,23,42,0.25)]"
      style={{ left: `${left}%`, top: `${top}%` }}>
      <circle r="16" fill="#2d719e" fillOpacity="0.16" stroke="#2d719e" strokeOpacity="0.35" strokeWidth="1" />
      <g transform={`rotate(${rotate})`}>
        <rect x="-6.5" y="-11.5" width="10" height="4" rx="1.6" fill="#0f2a40" stroke="#fff" strokeWidth="1.2" />
        <rect x="-6.5" y="7.5" width="10" height="4" rx="1.6" fill="#0f2a40" stroke="#fff" strokeWidth="1.2" />
        <path d="M8 -4.5 L15 0 L8 4.5 Z" fill="#1f5379" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
        <rect x="-10" y="-8.5" width="19" height="17" rx="5.5" fill="#2d719e" stroke="#fff" strokeWidth="2" />
        <rect x="5" y="-5" width="2" height="10" rx="1" fill="#fff" fillOpacity="0.85" />
        <circle cx="-1.5" r="3.4" fill="#fff" />
        <circle cx="-1.5" r="1.5" fill="#1f5379" />
      </g>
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

/**
 * A finished session in the same two columns as the live scan: the saved map stays on the left, and the stage column on
 * the right only completes (or stops at the stage it ended on) with the result and the next step under it.
 */
function ScanResult({ session, scanned, onAssign, onDeployCheck, onRescan }: { session: MappingSessionView; scanned: number | null; onAssign: () => void; onDeployCheck: () => void; onRescan: () => void }) {
  const completed = session.state === 'COMPLETED'
  const failed = session.state === 'FAILED'
  const autoReassigned = Boolean(session.reassignedRobotCode || session.reassignRobotAfterSave)
  // The robot already loads the new version when it replaced an unchecked one, so the next step is its check, not a new assignment.
  const next = autoReassigned ? { label: 'Kiểm tra triển khai', run: onDeployCheck } : { label: 'Gán robot', run: onAssign }
  // "Xem phiên bản" opens the version over this page instead of leaving for Bản đồ, so the scan's flow stays in one place.
  const [viewing, setViewing] = useState(false)
  const label = session.resultVersionNumber ? `${session.areaName} · v${session.resultVersionNumber}` : session.areaName
  return (
    <>
      {viewing && session.resultMapVersionId && <ScanVersionDialog session={session} mapVersionId={session.resultMapVersionId} next={next} onClose={() => setViewing(false)} />}
      <div className={sessionGridClass}>
        {completed && session.resultMapVersionId ? (
          <section className={`${techPanelClass} min-w-0`} aria-label="Bản đồ đã lưu">
            <TechPanelHead title="Bản đồ đã lưu" description={label} />
            {/* Stretched to the panel like the version dialog (a saved picture is often only a few hundred cells wide). */}
            <div className="px-[18px] pb-4 [&_img]:w-full [&_img]:object-contain">
              <MapPreview mapVersionId={session.resultMapVersionId} label={label} maxHeightClassName="max-h-[min(70dvh,640px)]" />
            </div>
          </section>
        ) : (
          <div className={`${techPanelClass} grid min-h-[260px] min-w-0 place-items-center bg-[repeating-linear-gradient(45deg,#f6f9fc_0_10px,#f1f5f9_10px_20px)] p-6`}>
            <p className="flex max-w-[420px] items-start gap-1.5 text-center text-[13px] text-[#64748b]">
              <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />{mappingText.noImageAfterEnd}
            </p>
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-3">
          <ScanSteps steps={scanSteps(session)} footerIcon={completed ? 'ok' : 'stopped'} stoppedTone={failed ? 'danger' : 'muted'}
            footer={<span className="text-[#475569]">{session.endedAt ? `Kết thúc lúc ${formatDateTime(session.endedAt)}` : mappingText.stateLabel[session.state]}</span>} />
          <section className={`${techPanelClass} p-4`} aria-label="Kết quả phiên quét">
            <div role={failed ? 'alert' : 'status'} className="flex flex-col gap-1.5">
              {completed && <>
                <h2 className="text-[17px] leading-snug font-bold text-[#0f172a]">{mappingText.done(session.areaName, session.resultVersionNumber)}</h2>
                <p className="text-[13.5px] leading-relaxed text-[#475569]">
                  {autoReassigned && session.replacedVersionNumber != null
                    ? `v${session.resultVersionNumber} đã thay v${session.replacedVersionNumber} (chưa kiểm). ${session.reassignedRobotCode || session.robotCode} đang nạp v${session.resultVersionNumber}.`
                    : mappingText.doneNext}
                </p>
              </>}
              {session.state === 'CANCELLED' && <>
                <h2 className="text-[17px] leading-snug font-bold text-[#0f172a]">{mappingText.cancelled}</h2>
                <p className="text-[13.5px] leading-relaxed text-[#475569]">{session.endNote && <>{mappingText.cancelledReason(session.endNote)} </>}{mappingText.noVersion}</p>
              </>}
              {failed && <>
                <h2 className="text-[17px] leading-snug font-bold text-[#0f172a]">{mappingText.failed}</h2>
                <p className="text-[13.5px] leading-relaxed text-[#475569]">{mappingEndReasonText(session.endReason)} {mappingText.noVersion}</p>
                {session.robotMapRunning && <p className="text-[13.5px] leading-relaxed text-[#475569]">{mappingText.stillRunning}</p>}
                <p className="text-[13.5px] text-[#475569]">{mappingText.codeLabel}: <span className="font-mono text-[#b23e31]">{session.endReason ?? '-'}</span></p>
              </>}
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 border-t border-[#f1f5f9]">
              <ResultFact label={mappingText.scanTime}>{scanned === null ? '-' : <span className="tabular-nums">{formatMinutesSeconds(scanned)}</span>}</ResultFact>
              <ResultFact label={mappingText.versionFact}>{completed ? mappingText.versionUnchecked(session.resultVersionNumber) : mappingText.versionNone}</ResultFact>
            </dl>
            <div className="mt-4 flex flex-col gap-2">
              {completed
                ? session.resultMapVersionId && <>
                  <button type="button" className={`${buttonClass('primary')} w-full`} onClick={next.run}>{next.label}</button>
                  <button type="button" className={`${buttonClass('secondary')} w-full`} onClick={() => setViewing(true)}>{mappingText.openVersion(session.resultVersionNumber)}</button>
                  <Link to="/technical/maps" className={`${buttonClass('ghost')} w-full text-center`}>{mappingText.backToMaps}</Link>
                </>
                : <>
                  <button type="button" className={`${buttonClass('primary')} w-full`} onClick={onRescan}>{mappingText.rescanArea(session.areaName)}</button>
                  <Link to="/technical/maps" className={`${buttonClass('secondary')} w-full text-center`}>{mappingText.backToMaps}</Link>
                </>}
            </div>
          </section>
        </div>
      </div>
    </>
  )
}

/**
 * The version this scan saved, over the result page: the map at full size and the few facts the Bản đồ page shows for
 * it, with the two things to do next (download it to edit, or hand it to a robot for the deployment check).
 */
function ScanVersionDialog({ session, mapVersionId, next, onClose }: { session: MappingSessionView; mapVersionId: string; next: { label: string; run: () => void }; onClose: () => void }) {
  const versions = useMapVersions()
  const item = versions.data?.find(version => version.map.id === mapVersionId)
  const label = session.resultVersionNumber ? `${session.areaName} · v${session.resultVersionNumber}` : session.areaName
  const status = item ? mapCheckStatus(item) : null
  return (
    <Drawer open wide="xl" title={mappingText.openVersion(session.resultVersionNumber)} description={label} onClose={onClose}
      footer={<div className="flex flex-wrap items-center justify-end gap-2">
        {item && <MapPackageDownloadButton mapVersionId={mapVersionId} fileName={item.map.packageFileName} label={mapText.downloadToEdit} className="inline-block sm:mr-auto" />}
        <button type="button" className={buttonClass('secondary')} onClick={onClose}>Đóng</button>
        <button type="button" className={buttonClass('primary')} onClick={() => { onClose(); next.run() }}>{next.label}</button>
      </div>}>
      {/* Stretched to the dialog's width (the saved picture is often a few hundred cells wide), letterboxed when tall. */}
      <div className="[&_img]:w-full [&_img]:object-contain">
        <MapPreview mapVersionId={mapVersionId} label={`${label} (phóng to)`} maxHeightClassName="max-h-[min(60dvh,560px)]" />
      </div>
      {item && status && <dl className="mt-3 divide-y divide-[#f1f5f9]">
        <DetailFact label="Trạng thái"><ToneBadge tone={status.tone}>{status.label}</ToneBadge></DetailFact>
        <DetailFact label="Nguồn">{mapSourceLabel(item.map)}</DetailFact>
        <DetailFact label="Thông số bản đồ">{item.map.imageWidth}×{item.map.imageHeight} · {item.map.resolution} m/ô</DetailFact>
        <DetailFact label="Tệp"><span className="break-all">{item.map.packageFileName}</span></DetailFact>
      </dl>}
      {versions.isError && <p role="alert" className="mt-3 text-[13px] text-[#b23e18]">{errorText(versions.error)}</p>}
    </Drawer>
  )
}

function ResultFact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="pt-3"><dt className="text-[12.5px] text-[#64748b]">{label}</dt><dd className="mt-0.5 text-sm font-semibold text-[#0f172a]">{children}</dd></div>
}
