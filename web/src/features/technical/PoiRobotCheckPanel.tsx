import { useState } from 'react'
import { Link } from 'react-router'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { formatDateTime } from '../../components/ui/date-time'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import type { PoiCheckRunView, PoiRevisionCheckRunsView, PoiVerificationQueueItem } from './api/technical'
import { poiReturnPath, robotSetupPath, robotsReturnPath } from './robot-readiness'
import { ToneBadge } from './TechnicalUi'
import { apiErrorCode, errorText } from './technical-format'
import { useCancelPoiCheckRun, useConfirmPoiCheckRunCamera, usePoiCheckRuns, useStartPoiCheckRun } from './technical-hooks'

const formatMeters = (value: number | null) => (value == null ? '-' : value.toFixed(2).replace('.', ','))
const formatDeg = (value: number | null) => (value == null ? '-' : String(Math.round(value)))

const isRunActive = (run: PoiCheckRunView) =>
  run.status === 'Queued' || run.status === 'Running' || (run.status === 'Arrived' && run.result === null)

const isRunRetryable = (run: PoiCheckRunView) =>
  run.status === 'Deviated' || run.status === 'Failed' || run.status === 'TimedOut' || run.status === 'Cancelled' || run.result === 'FAIL'

const blockerText = (
  code: string | null,
  message: string | null,
  mapAreaName: string | null,
  mapVersionNumber: number | null,
) => {
  if (message?.trim()) return message.trim()
  switch (code) {
    case 'NAV_OFF':
      return 'Robot chưa bật dẫn đường.'
    case 'NO_READY_ROBOT': {
      const mapLabel = mapAreaName && mapVersionNumber != null ? `${mapAreaName} · v${mapVersionNumber}` : mapAreaName ?? 'bản đồ này'
      return `Chưa có robot sẵn sàng trên ${mapLabel}.`
    }
    case 'ROBOT_BUSY':
      return 'Robot đang bận chạy lệnh khác.'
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
  const showRobotLink = code === 'NAV_OFF' || code === 'NO_READY_ROBOT'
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

export function PoiRobotCheckPanel({ proposal }: { proposal: PoiVerificationQueueItem }) {
  const { revision } = proposal
  const checkRuns = usePoiCheckRuns(revision.id)
  const startRun = useStartPoiCheckRun(revision.id)
  const confirmCamera = useConfirmPoiCheckRunCamera(revision.id)
  const cancelRun = useCancelPoiCheckRun(revision.id)

  const [cameraChecked, setCameraChecked] = useState(false)
  const [cameraNote, setCameraNote] = useState('')
  const [confirmCancelRun, setConfirmCancelRun] = useState<PoiCheckRunView | null>(null)

  const data = checkRuns.data
  const runs = [...(data?.runs ?? [])].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  const latestRun = runs[0] ?? null

  const startErrorCode = startRun.error ? apiErrorCode(startRun.error) : null
  const is409StartError = Boolean(startErrorCode && ['POI_NOT_PENDING', 'NO_READY_ROBOT', 'NAV_OFF', 'ROBOT_BUSY'].includes(startErrorCode))

  const effectiveBlockerCode = is409StartError ? startErrorCode : (data && !data.canStart ? data.blockerCode : null)
  const effectiveBlockerMessage = is409StartError ? errorText(startRun.error) : (data && !data.canStart ? data.blockerMessage : null)
  const blocked = Boolean(effectiveBlockerCode) || (data ? !data.canStart : false)

  const showStartButton = !latestRun || isRunRetryable(latestRun)
  const startLabel = latestRun && isRunRetryable(latestRun) ? 'Chạy lại' : 'Chạy tới điểm'

  const handleStart = () => {
    setCameraChecked(false)
    setCameraNote('')
    startRun.mutate()
  }

  const handleCameraSubmit = (runId: string, confirmed: boolean) => {
    confirmCamera.mutate({
      runId,
      confirmed,
      note: cameraNote.trim() ? cameraNote.trim() : null,
    })
  }

  return (
    <section aria-label={`Kiểm chứng ${revision.name}`} className="space-y-4 border-t border-[#f1f5f9] px-[18px] py-4">
      {checkRuns.isPending && (
        <p role="status" className="text-[13px] text-[#64748b]">Đang tải trạng thái kiểm chứng bằng robot…</p>
      )}
      {checkRuns.isError && (
        <div role="alert" className="space-y-2 rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] text-[#b23e31]">
          <p>{errorText(checkRuns.error)}</p>
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void checkRuns.refetch()}>Thử lại</button>
        </div>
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
                <p role="alert" className="rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">
                  {errorText(startRun.error)}
                </p>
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

              {latestRun.status === 'Arrived' && latestRun.result === null && (
                <div className="space-y-3">
                  <p className="text-[13px] font-medium text-[#0f172a]">
                    Đã tới · lệch {formatMeters(latestRun.distanceErrorM)} m · {formatDeg(latestRun.yawErrorDeg)}°
                  </p>
                  <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-[#0f172a]">
                    <input
                      type="checkbox"
                      className="size-4 rounded border-[#cbd5e1] text-[#2563eb] focus:ring-[#5b9dc9]"
                      checked={cameraChecked}
                      onChange={event => setCameraChecked(event.target.checked)}
                    />
                    <span>Hình camera đúng góc đã đặt</span>
                  </label>
                  <div>
                    <label htmlFor={`camera-note-${latestRun.id}`} className={labelClass}>Ghi chú (tùy chọn)</label>
                    <input
                      id={`camera-note-${latestRun.id}`}
                      type="text"
                      className={`${inputClass} mt-1`}
                      placeholder="Ghi chú về góc camera hoặc vị trí dừng…"
                      value={cameraNote}
                      onChange={event => setCameraNote(event.target.value)}
                    />
                  </div>
                  {confirmCamera.isError && (
                    <p role="alert" className="text-xs font-semibold text-[#b23e31]">{errorText(confirmCamera.error)}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={buttonClass('primary', 'sm')}
                      disabled={!cameraChecked || confirmCamera.isPending}
                      onClick={() => handleCameraSubmit(latestRun.id, true)}
                    >
                      Xác nhận
                    </button>
                    <button
                      type="button"
                      className={buttonClass('danger', 'sm')}
                      disabled={confirmCamera.isPending}
                      onClick={() => handleCameraSubmit(latestRun.id, false)}
                    >
                      Không đạt
                    </button>
                  </div>
                </div>
              )}

              {latestRun.result === 'PASS' && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <ToneBadge tone="ok">Đã kiểm</ToneBadge>
                    <span className="text-[13px] text-[#334155]">
                      {formatDateTime(latestRun.finishedAt ?? latestRun.cameraConfirmedAt)} · lệch {formatMeters(latestRun.distanceErrorM)} m · {formatDeg(latestRun.yawErrorDeg)}°
                    </span>
                  </div>
                  {latestRun.cameraNote && <p className="text-xs text-[#475569]">Ghi chú: {latestRun.cameraNote}</p>}
                </div>
              )}

              {latestRun.status === 'Arrived' && latestRun.result === 'FAIL' && (
                <p className="text-[13px] font-medium text-[#b23e31]">
                  Không đạt · lệch {formatMeters(latestRun.distanceErrorM)} m · {formatDeg(latestRun.yawErrorDeg)}°
                  {latestRun.cameraNote ? ` · ${latestRun.cameraNote}` : ''}
                </p>
              )}

              {latestRun.status === 'Deviated' && (
                <p className="text-[13px] font-medium text-[#b23e31]">
                  {latestRun.failureMessage ||
                    `Lệch ${formatMeters(latestRun.distanceErrorM)} m / ${formatDeg(latestRun.yawErrorDeg)}°`}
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

          {runs.length > 0 && (
            <section aria-label="Lịch sử các lần chạy" className="space-y-2">
              <h3 className="text-[13px] font-semibold text-[#0f172a]">Lịch sử các lần chạy</h3>
              <div className="overflow-x-auto rounded-xl border border-[#e2e8f0]">
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#5b6b7f]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Giờ</th>
                      <th className="px-3 py-2 font-medium">Robot</th>
                      <th className="px-3 py-2 font-medium">Kết quả</th>
                      <th className="px-3 py-2 font-medium">Độ lệch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f5f9]">
                    {runs.map(run => {
                      const badge = runHistoryResultLabel(run)
                      const deviation = run.distanceErrorM != null && run.yawErrorDeg != null
                        ? `${formatMeters(run.distanceErrorM)} m · ${formatDeg(run.yawErrorDeg)}°`
                        : '-'
                      return (
                        <tr key={run.id} className="bg-white text-[#334155]">
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDateTime(run.startedAt)}</td>
                          <td className="px-3 py-2 font-mono">{run.robotCode}</td>
                          <td className="px-3 py-2"><ToneBadge tone={badge.tone}>{badge.label}</ToneBadge></td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">{deviation}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {confirmCancelRun && (
        <ConfirmationDialog
          open
          tone="danger"
          withReason={false}
          title={`Hủy lần chạy tới ${revision.name}?`}
          description={`Lệnh di chuyển trên ${confirmCancelRun.robotCode} sẽ bị hủy. Bạn có thể chạy lại sau khi hủy.`}
          confirmLabel="Hủy lần chạy"
          busy={cancelRun.isPending}
          busyLabel="Đang hủy…"
          error={cancelRun.isError ? errorText(cancelRun.error) : undefined}
          onConfirm={() => cancelRun.mutate(confirmCancelRun.id, { onSuccess: () => setConfirmCancelRun(null) })}
          onCancel={() => { setConfirmCancelRun(null); cancelRun.reset() }}
        />
      )}
    </section>
  )
}
