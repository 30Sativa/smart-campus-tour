import { useState } from 'react'
import { Camera, LoaderCircle, X } from 'lucide-react'
import { Link } from 'react-router'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { formatDateTime } from '../../components/ui/date-time'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { useAuthStore } from '../../stores/auth-store'
import { evidenceFullSrc, evidenceThumbSrc } from './api/evidence-photos'
import type { PoiCheckRunView, PoiRevisionCheckRunsView, PoiVerificationQueueItem } from './api/technical'
import { poiReturnPath, robotSetupPath, robotsReturnPath } from './robot-readiness'
import { isRunActive } from './poi-check-progress'
import { cancelRunText } from './technical-format'
import { useCancelPoiCheckRun, useConfirmPoiCheckRunCamera, usePoiCheckRuns, useStartPoiCheckRun } from './technical-hooks'
import { useEvidencePhotos } from './use-evidence-photos'
import { Notice } from '../../components/ui/Notice'
import { apiErrorCode, errorText } from '../../api/error-text'
import { ToneBadge } from '../../components/ui/ToneBadge'

// Update 2026-12-10: the body heading is recorded but never judged (the head camera pans ±170°), so the page shows
// how far from the point the robot stopped and never the angle.
const formatMeters = (value: number | null) => (value == null ? '-' : value.toFixed(2).replace('.', ','))

const sameId = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase()

/** Who confirms the run on site: the one who pressed "Chạy tới điểm". */
const starterName = (run: PoiCheckRunView) => run.startedByName?.trim() || 'người bấm chạy'


const isRunRetryable = (run: PoiCheckRunView) =>
  run.status === 'Deviated' || run.status === 'Failed' || run.status === 'TimedOut' || run.status === 'Cancelled' || run.result === 'FAIL'

const blockerText = (
  code: string | null,
  message: string | null,
  mapAreaName: string | null,
  mapVersionNumber: number | null,
) => {
  if (message?.trim()) return message.trim().replace(/chưa bật Nav2/gi, 'chưa bật dẫn đường')
  switch (code) {
    case 'NAV_OFF':
      return 'Robot chưa bật dẫn đường.'
    case 'NO_READY_ROBOT': {
      const mapLabel = mapAreaName && mapVersionNumber != null ? `${mapAreaName} · v${mapVersionNumber}` : mapAreaName ?? 'bản đồ này'
      return `Chưa có robot sẵn sàng trên ${mapLabel}.`
    }
    case 'ROBOT_BUSY':
      return 'Robot đang bận chạy lệnh khác.'
    case 'NOT_LOCALIZED':
      return 'Robot chưa có vị trí trên bản đồ. Đặt vị trí ban đầu cho robot rồi chạy lại.'
    case 'POI_NOT_PENDING':
      return 'POI không còn ở trạng thái chờ kiểm chứng.'
    default:
      return 'Chưa thể chạy kiểm chứng lúc này.'
  }
}

function runHistoryResultLabel(run: PoiCheckRunView): { label: string; tone: 'ok' | 'danger' | 'warn' | 'muted' } {
  if (run.result === 'PASS') return { label: 'Đạt', tone: 'ok' }
  if (run.result === 'FAIL') return { label: 'Không đạt', tone: 'danger' }
  switch (run.status) {
    case 'Queued':
      return { label: 'Đang chờ', tone: 'muted' }
    case 'Running':
      return { label: 'Đang đi', tone: 'warn' }
    case 'Arrived':
      return { label: 'Chờ xác nhận', tone: 'warn' }
    case 'Deviated':
      return { label: 'Lệch quá ngưỡng', tone: 'danger' }
    case 'Failed':
      return { label: 'Thất bại', tone: 'danger' }
    case 'TimedOut':
      return { label: 'Quá giờ', tone: 'danger' }
    case 'Cancelled':
      return { label: 'Đã hủy', tone: 'muted' }
  }
}

function BlockerNotice({
  code,
  message,
  data,
  proposalId,
  mapVersionId,
}: {
  code: string | null
  message: string | null
  data: Pick<PoiRevisionCheckRunsView, 'mapAreaName' | 'mapVersionNumber' | 'readyRobotId'>
  proposalId: string
  mapVersionId: string
}) {
  const returnTo = poiReturnPath(proposalId)
  const mapInfo = data.mapAreaName && data.mapVersionNumber != null
    ? `${data.mapAreaName} · v${data.mapVersionNumber}`
    : data.mapAreaName
  const text = blockerText(code, message, data.mapAreaName, data.mapVersionNumber)
  const showRobotLink = code === 'NAV_OFF' || code === 'NO_READY_ROBOT' || code === 'NOT_LOCALIZED'
  const robotHref = data.readyRobotId
    ? robotSetupPath(data.readyRobotId, code === 'NO_READY_ROBOT' ? mapVersionId : undefined, returnTo)
    : robotsReturnPath(returnTo)

  return (
    <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
      <p>
        {text}
        {code === 'NO_READY_ROBOT' && mapInfo && !text.includes(mapInfo) ? ` (${mapInfo})` : ''}
      </p>
      {showRobotLink && (
        <Link className={`${buttonClass('secondary', 'sm')} mt-2`} to={robotHref}>
          {code === 'NAV_OFF' ? 'Mở trang Robot để bật dẫn đường' : 'Mở trang Robot'}
        </Link>
      )}
    </div>
  )
}

function PhotoThumb({ url, size, alt }: { url: string; size: number; alt: string }) {
  return (
    <a href={evidenceFullSrc(url)} target="_blank" rel="noreferrer" style={{ width: size, height: size }}
      className="block shrink-0 overflow-hidden rounded-lg border border-[#e2e8f0] bg-[#f8fafc] hover:border-[#2563eb]">
      <img src={evidenceThumbSrc(url, size)} alt={alt} loading="lazy" className="size-full object-cover" />
    </a>
  )
}

/**
 * The on-site answer of the one who started the run (ADR-0095, update 2026-12-10). That person walks with the robot
 * holding the e-stop, so nobody else is asked: they take one photo with the phone camera and press Xác nhận or
 * Không đạt. Keyed by run id, so a new run starts with no photo and no note.
 */
function OnSiteConfirmation({ run, poiRevisionId }: { run: PoiCheckRunView; poiRevisionId: string }) {
  const userId = useAuthStore(state => state.user?.userId)
  const confirm = useConfirmPoiCheckRunCamera(poiRevisionId)
  const photos = useEvidencePhotos(() => confirm.reset(), 1)
  const [note, setNote] = useState('')
  const name = starterName(run)
  const inputId = `on-site-photo-${run.id}`

  if (run.status === 'Queued' || run.status === 'Running') {
    return (
      <section aria-label="Xác nhận tại chỗ" aria-disabled="true" className="rounded-lg border border-dashed border-[#cbd5e1] bg-white px-3 py-2.5 opacity-60">
        <p className="text-[13px] text-[#475569]">Hiện khi robot đã tới · người xác nhận: <span className="font-semibold text-[#0f172a]">{name}</span></p>
      </section>
    )
  }

  if (run.status !== 'Arrived' || run.result !== null) return null

  const arrived = (
    <p className="text-[13px] font-medium text-[#0f172a]">Đã tới · lệch {formatMeters(run.distanceErrorM)} m</p>
  )

  if (!sameId(userId, run.startedByUserId)) {
    return (
      <section aria-label="Xác nhận tại chỗ" className="space-y-1.5">
        {arrived}
        <p role="status" className="text-[13px] text-[#334155]">Chờ <span className="font-semibold text-[#0f172a]">{name}</span> xác nhận tại chỗ</p>
      </section>
    )
  }

  const photo = photos.photos[0] ?? null
  const busy = confirm.isPending || photos.uploading
  const submit = (confirmed: boolean) => confirm.mutate({
    runId: run.id,
    confirmed,
    note: note.trim() ? note.trim() : null,
    photoUrl: photo,
  })

  return (
    <section aria-label="Xác nhận tại chỗ" className="space-y-3">
      {arrived}
      <div>
        <span className={labelClass}>Ảnh tại chỗ <span className="font-normal text-[#64748b]">(bắt buộc khi xác nhận đạt)</span></span>
        {photo ? (
          <div className="mt-1.5 flex items-start gap-2">
            <PhotoThumb url={photo} size={96} alt="Ảnh tại chỗ" />
            <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={() => photos.remove(photo)}>
              <X aria-hidden className="size-4" />Chụp lại
            </button>
          </div>
        ) : photos.uploads.length > 0 ? (
          photos.uploads.map(upload => (
            <div key={upload.key} role="status" className="mt-1.5 flex min-h-12 items-center gap-2 text-[13px] text-[#475569]">
              <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
              <span>Đang tải ảnh lên… {upload.percent}%</span>
              <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => photos.cancel(upload.key)}>Hủy tải</button>
            </div>
          ))
        ) : (
          // `relative` keeps the sr-only input beside its label inside the scrolling page: without it the input sits
          // outside the scroller, and focusing it to open the file picker scrolled the page to blank space.
          <div className="relative mt-1.5">
            <input id={inputId} type="file" accept="image/*" capture="environment" className="peer sr-only"
              onChange={event => { photos.add(Array.from(event.target.files ?? []).slice(0, 1)); event.target.value = '' }} />
            <label htmlFor={inputId}
              className={`${buttonClass('secondary', 'lg')} min-h-12 w-full cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-[#5b9dc9] peer-focus-visible:ring-offset-2 sm:w-auto`}>
              <Camera aria-hidden className="size-5" />Chụp ảnh tại chỗ
            </label>
          </div>
        )}
        {photos.problems.map(problem => <p key={problem} role="alert" className="mt-1 text-xs text-[#b23e18]">{problem}</p>)}
      </div>
      <div>
        <label htmlFor={`on-site-note-${run.id}`} className={labelClass}>Ghi chú (tùy chọn)</label>
        <input
          id={`on-site-note-${run.id}`}
          type="text"
          className={`${inputClass} mt-1`}
          placeholder="Ví dụ: Camera nhìn rõ bảng tên phòng"
          value={note}
          onChange={event => setNote(event.target.value)}
        />
      </div>
      {confirm.isError && (
        <p role="alert" className="text-xs font-semibold text-[#b23e31]">{errorText(confirm.error)}</p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <button
          type="button"
          className={`${buttonClass('primary', 'lg')} min-h-12`}
          disabled={!photo || busy}
          onClick={() => submit(true)}
        >
          Xác nhận
        </button>
        <button
          type="button"
          className={`${buttonClass('danger', 'lg')} min-h-12`}
          disabled={busy}
          onClick={() => submit(false)}
        >
          Không đạt
        </button>
      </div>
    </section>
  )
}

export function PoiRobotCheckPanel({ proposal }: { proposal: PoiVerificationQueueItem }) {
  const { revision } = proposal
  const checkRuns = usePoiCheckRuns(revision.id)
  const startRun = useStartPoiCheckRun(revision.id)
  const cancelRun = useCancelPoiCheckRun(revision.id)

  const [confirmCancelRun, setConfirmCancelRun] = useState<PoiCheckRunView | null>(null)

  const data = checkRuns.data
  const runs = [...(data?.runs ?? [])].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  const latestRun = runs[0] ?? null

  const startErrorCode = startRun.error ? apiErrorCode(startRun.error) : null
  const is409StartError = Boolean(startErrorCode && ['POI_NOT_PENDING', 'NO_READY_ROBOT', 'NAV_OFF', 'ROBOT_BUSY', 'NOT_LOCALIZED'].includes(startErrorCode))

  const effectiveBlockerCode = is409StartError ? startErrorCode : (data && !data.canStart ? data.blockerCode : null)
  const effectiveBlockerMessage = is409StartError ? errorText(startRun.error) : (data && !data.canStart ? data.blockerMessage : null)
  const blocked = Boolean(effectiveBlockerCode) || (data ? !data.canStart : false)

  const showStartButton = !latestRun || isRunRetryable(latestRun)
  const startLabel = latestRun && isRunRetryable(latestRun) ? 'Chạy lại' : 'Chạy tới điểm'

  // One click starts: the one who clicks is the one who confirms on site, so nothing is asked first.
  const handleStart = () => startRun.mutate()

  return (
    <section aria-label={`Kiểm chứng ${revision.name}`} className="space-y-4 border-t border-[#f1f5f9] px-[18px] py-4">
      {checkRuns.isPending && (
        <p role="status" className="text-[13px] text-[#64748b]">Đang tải trạng thái kiểm chứng bằng robot…</p>
      )}
      {checkRuns.isError && (
        <Notice tone="danger" action={<button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void checkRuns.refetch()}>Thử lại</button>}>
          {errorText(checkRuns.error)}
        </Notice>
      )}

      {data && (
        <>
          {showStartButton && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[13px] text-[#475569]">
                  {data.readyRobotCode
                    ? <span>Robot sẵn sàng: <span className="font-semibold text-[#0f172a]">{data.readyRobotDisplayName ? `${data.readyRobotDisplayName} (${data.readyRobotCode})` : data.readyRobotCode}</span></span>
                    : data.mapAreaName && data.mapVersionNumber != null
                      ? <span>Bản đồ: <span className="font-medium text-[#0f172a]">{data.mapAreaName} · v{data.mapVersionNumber}</span></span>
                      : null}
                </div>
                <button
                  type="button"
                  className={buttonClass('primary')}
                  disabled={blocked || startRun.isPending}
                  onClick={handleStart}
                >
                  {startRun.isPending ? 'Đang gửi lệnh…' : startLabel}
                </button>
              </div>
              {blocked && (
                <BlockerNotice
                  code={effectiveBlockerCode}
                  message={effectiveBlockerMessage}
                  data={data}
                  proposalId={proposal.proposalId}
                  mapVersionId={revision.mapVersionId}
                />
              )}
              {startRun.isError && !is409StartError && (
                <Notice tone="danger">{errorText(startRun.error)}</Notice>
              )}
            </div>
          )}

          {latestRun && (
            <section aria-label="Lần chạy" className="space-y-3 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13.5px] font-semibold text-[#0f172a]">Lần chạy</h3>
                <span className="text-xs text-[#64748b]">
                  Robot <span className="font-mono font-medium text-[#334155]">{latestRun.robotCode}</span> · {formatDateTime(latestRun.startedAt)}
                </span>
              </div>

              {latestRun.status === 'Queued' && (
                <p role="status" className="text-[13px] text-[#334155]">Đang chờ robot nhận lệnh</p>
              )}

              {latestRun.status === 'Running' && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p role="status" className="text-[13px] font-medium text-[#285c7d]">Đang đi</p>
                  <button
                    type="button"
                    className={buttonClass('danger', 'sm')}
                    disabled={cancelRun.isPending}
                    onClick={() => setConfirmCancelRun(latestRun)}
                  >
                    Hủy
                  </button>
                </div>
              )}

              <OnSiteConfirmation key={latestRun.id} run={latestRun} poiRevisionId={revision.id} />

              {latestRun.result === 'PASS' && (
                <div className="flex flex-wrap items-start gap-3">
                  {latestRun.photoRef && <PhotoThumb url={latestRun.photoRef} size={64} alt="Ảnh tại chỗ" />}
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <ToneBadge tone="ok">Đã kiểm</ToneBadge>
                      <span className="text-[13px] text-[#334155]">
                        {formatDateTime(latestRun.cameraConfirmedAt ?? latestRun.finishedAt)} · lệch {formatMeters(latestRun.distanceErrorM)} m
                      </span>
                    </div>
                    <p className="text-xs text-[#475569]">Người xác nhận: <span className="font-medium text-[#0f172a]">{starterName(latestRun)}</span></p>
                    {latestRun.cameraNote && <p className="text-xs text-[#475569]">Ghi chú: {latestRun.cameraNote}</p>}
                  </div>
                </div>
              )}

              {latestRun.status === 'Arrived' && latestRun.result === 'FAIL' && (
                <p className="text-[13px] font-medium text-[#b23e31]">
                  Không đạt · lệch {formatMeters(latestRun.distanceErrorM)} m
                  {latestRun.cameraNote ? ` · ${latestRun.cameraNote}` : ''}
                </p>
              )}

              {latestRun.status === 'Deviated' && (
                <p className="text-[13px] font-medium text-[#b23e31]">
                  {latestRun.failureMessage || `Lệch ${formatMeters(latestRun.distanceErrorM)} m`}
                </p>
              )}

              {latestRun.status === 'Failed' && (
                <p className="text-[13px] font-medium text-[#b23e31]">
                  Thất bại: {latestRun.failureMessage || latestRun.failureCode || 'Lỗi không xác định'}
                </p>
              )}

              {latestRun.status === 'TimedOut' && (
                <p className="text-[13px] font-medium text-[#b23e31]">Quá giờ</p>
              )}

              {latestRun.status === 'Cancelled' && (
                <p className="text-[13px] text-[#475569]">Đã hủy</p>
              )}

              {isRunActive(latestRun) && cancelRun.isError && !confirmCancelRun && (
                <p role="alert" className="text-xs font-semibold text-[#b23e31]">{errorText(cancelRun.error)}</p>
              )}
            </section>
          )}

        </>
      )}

      {confirmCancelRun && (
        <ConfirmationDialog
          open
          tone="danger"
          withReason={false}
          title={cancelRunText.title(revision.name)}
          description={cancelRunText.description(confirmCancelRun.robotCode)}
          confirmLabel={cancelRunText.confirm}
          busy={cancelRun.isPending}
          busyLabel={cancelRunText.busy}
          error={cancelRun.isError ? errorText(cancelRun.error) : undefined}
          onConfirm={() => cancelRun.mutate(confirmCancelRun.id, { onSuccess: () => setConfirmCancelRun(null) })}
          onCancel={() => { setConfirmCancelRun(null); cancelRun.reset() }}
        />
      )}
    </section>
  )
}

/** Newest runs shown before "Xem thêm"; a POI tried many times would otherwise stretch the column. */
const HISTORY_PREVIEW = 5

/**
 * Every run of the chosen POI revision, newest first, in the column beside the map so it is in view while the POI is
 * checked. Each run is two short lines (when and how it ended; robot, starter, distance) next to its on-site photo.
 * Only the latest few show at first; the rest open on request and scroll inside the list.
 */
export function PoiRunHistory({ poiName, runs, loading, error, className = '' }: { poiName: string; runs: PoiCheckRunView[]; loading?: boolean; error?: boolean; className?: string }) {
  const [expanded, setExpanded] = useState(false)
  const hidden = runs.length - HISTORY_PREVIEW
  const shown = expanded || hidden <= 0 ? runs : runs.slice(0, HISTORY_PREVIEW)
  return (
    <section aria-label="Lịch sử các lần chạy" className={`min-w-0 overflow-hidden rounded-[15px] bg-white shadow-[0_3.5px_5.5px_rgba(0,0,0,0.04)] xl:flex xl:min-h-[150px] xl:flex-col ${className}`}>
      <div className="border-b border-[#f1f5f9] px-[18px] py-3.5">
        <h2 className="text-[15px] leading-snug font-semibold text-[#0f172a]">Lịch sử các lần chạy{!loading && !error && <>{' '}<span className="font-normal text-[#5b6b7f]">({runs.length})</span></>}</h2>
        <p className="mt-0.5 truncate text-[12.5px] text-[#5b6b7f]">{poiName}, mới nhất đứng đầu</p>
      </div>
      {loading ? <p aria-busy="true" className="flex items-center gap-2 px-[18px] py-4 text-[13px] text-[#5b6b7f]"><LoaderCircle size={15} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải…</p>
        : error ? <p className="px-[18px] py-4 text-[13px] text-[#b23e31]">Không tải được lịch sử chạy.</p>
        : runs.length === 0 ? <p className="px-[18px] py-4 text-[13px] text-[#5b6b7f]">Chưa có lần chạy nào cho POI này.</p>
        : (
          <>
            <ol className={`divide-y divide-[#f1f5f9] xl:min-h-0 xl:overflow-y-auto xl:overscroll-contain ${expanded ? 'max-h-[340px] overflow-y-auto overscroll-contain xl:max-h-none' : ''}`}>
              {shown.map(run => {
                const badge = runHistoryResultLabel(run)
                const when = formatDateTime(run.startedAt)
                return (
                  <li key={run.id} className="flex items-center gap-3 px-[18px] py-2.5">
                    {run.photoRef
                      ? <PhotoThumb url={run.photoRef} size={40} alt={`Ảnh tại chỗ ${when}`} />
                      : <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#f4f7fa] text-[#94a3b8]"><Camera size={16} /></span>}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold whitespace-nowrap text-[#0f172a] tabular-nums">{when}</span>
                        <ToneBadge tone={badge.tone}>{badge.label}</ToneBadge>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[#5b6b7f]">
                        <span className="font-mono">{run.robotCode}</span> · {run.startedByName?.trim() || '-'} · lệch <span className="text-[#334155] tabular-nums">{formatMeters(run.distanceErrorM)}</span> m
                      </p>
                    </div>
                  </li>
                )
              })}
            </ol>
            {hidden > 0 && (
              <div className="border-t border-[#f1f5f9] px-[18px] py-2.5">
                <button type="button" aria-expanded={expanded} className={buttonClass('secondary', 'sm')} onClick={() => setExpanded(open => !open)}>
                  {expanded ? 'Thu gọn' : `Xem thêm ${hidden} lần chạy`}
                </button>
              </div>
            )}
          </>
        )}
    </section>
  )
}
