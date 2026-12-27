import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Circle, CloudUpload, Download, Square, Trash2 } from 'lucide-react'
import { ApiError } from '../../../../api/client'
import { ConfirmationDialog } from '../../../../components/ui/ConfirmationDialog'
import { campusDateKey, formatDateTime } from '../../../../components/ui/date-time'
import { buttonClass } from '../../../../components/ui/ui-classes'
import { UnsavedChangesGuard } from '../../../../components/ui/UnsavedChangesGuard'
import { FallbackVideoUploadError, uploadFallbackVideo } from '../../../administration/tours/api/fallback-video'
import { toursApi } from '../../../administration/tours/api/tours'
import { formatMark } from '../../../administration/tours/fallback-video-marks'
import { newRequestId, tourKeys, useTours } from '../../../administration/tours/hooks'
import { dayEnd, dayStart } from '../../../../components/ui/campus-time'
import type { TourDetails, TourListQuery, TourSummary } from '../../../administration/tours/types'
import { useNow } from '../../../../components/ui/use-now'
import { addCampusDays } from '../hooks'
import { RECORDING_MAX_BYTES, formatMegabytes, useCameraRecorder, type RecorderNarration, type RecordingResult } from './camera-recording'

/** How far ahead a Tour can take the recording as its fallback video. */
const TARGET_DAYS = 60

/** SCHEDULED Tours on the same route, soonest first: the Tours a recording of this one can be saved to. */
function useTargetTours(detail: TourDetails) {
  const day = campusDateKey(useNow(60_000))
  const query: TourListQuery = { state: 'SCHEDULED', from: dayStart(day), to: dayEnd(addCampusDays(day, TARGET_DAYS)),
    sort: 'scheduledStartAt', page: 1, size: 100 }
  const list = useTours(query)
  const targets = useMemo(() => (list.data?.data ?? []).filter(tour =>
    tour.routeId === detail.tour.routeId && tour.id !== detail.tour.id), [list.data, detail.tour.routeId, detail.tour.id])
  return { list, targets }
}

/**
 * ADR-0080: the Tour's Operator records the robot camera during the run, reviews the recording, then saves it as the
 * fallback video of a later SCHEDULED Tour on the same route, or throws it away. The recording stays in this browser
 * until it is saved; nothing is kept on the server unless Staff saves it.
 */
export function CameraRecorder({ detail, video, narration = null, onHoldingChange }: {
  detail: TourDetails
  video: HTMLVideoElement | null
  /** The current stop's narration, mixed into the recording (`recorderNarration`). */
  narration?: RecorderNarration | null
  /** True while there is a recording in progress or one neither saved nor downloaded: the page keeps the recorder on screen. */
  onHoldingChange?: (holding: boolean) => void
}) {
  const recorder = useCameraRecorder(video, narration)
  const { state } = recorder
  // Saved to a Tour or downloaded to this computer: leaving the page no longer loses it.
  const [kept, setKept] = useState(false)
  const holding = state.phase === 'recording' || (state.phase === 'review' && !kept)
  useEffect(() => { onHoldingChange?.(holding) }, [holding, onHoldingChange])
  useEffect(() => () => onHoldingChange?.(false), [onHoldingChange])
  const discard = () => { setKept(false); recorder.discard() }

  return <div className="rounded-xl border border-[#e2e8f0] px-3 py-2.5" role="group" aria-label="Ghi hình camera">
    {/* Leaving the page loses the recording: ask first. */}
    <UnsavedChangesGuard when={holding} />
    {state.phase === 'idle' && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-[#0f172a]">Ghi hình camera làm video dự phòng</p>
        <button type="button" className={buttonClass('secondary', 'sm')} disabled={!video} onClick={recorder.start}>
          <Circle size={13} className="fill-[#dc2626] text-[#dc2626]" aria-hidden="true" />Bắt đầu ghi
        </button>
      </div>
      <p className="mt-1 text-[11.5px] leading-5 text-muted">
        {video ? 'Ghi hình kèm tiếng thuyết minh ở từng điểm dừng (giọng đọc của máy chủ, giống người xem nghe) để làm video dự phòng cho Tour sau trên cùng tuyến. Bản ghi chỉ nằm trên trình duyệt này cho tới khi lưu.'
          : 'Chưa có hình từ camera nên chưa ghi được.'}
      </p>
      {state.error && <p role="alert" className="mt-1 text-[12px] text-[#b23e31]">{state.error}</p>}
    </>}

    {state.phase === 'recording' && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[13px] font-semibold text-[#b23e31]" role="status" aria-live="off">
          <span className={`size-2.5 rounded-full bg-[#dc2626] ${state.waiting ? '' : 'animate-pulse motion-reduce:animate-none'}`} aria-hidden="true" />
          {state.waiting ? 'Tạm ngừng ghi' : 'Đang ghi'}
          <span className="tabular-nums text-[#0f172a]" aria-label={`Đã ghi ${formatMark(state.seconds)}`}>{formatMark(state.seconds)}</span>
        </p>
        <button type="button" className={buttonClass('danger', 'sm')} onClick={recorder.stop}>
          <Square size={12} className="fill-current" aria-hidden="true" />Dừng ghi
        </button>
      </div>
      <p className="mt-1 text-[11.5px] leading-5 text-muted tabular-nums">
        {state.waiting ? 'Camera đang mất hình; tự ghi tiếp khi hình trở lại. ' : ''}
        {state.narration === 'playing' ? 'Đang ghi kèm tiếng thuyết minh. ' : ''}
        {formatMegabytes(state.bytes)} / {formatMegabytes(RECORDING_MAX_BYTES)}. Giữ trang này mở; rời trang là mất bản ghi.
      </p>
      {state.narration === 'failed' && <p role="alert" className="mt-1 text-[12px] text-[#b23e31]">
        Không tải được tiếng thuyết minh của điểm dừng này; đoạn này trong bản ghi không có tiếng.
      </p>}
    </>}

    {state.phase === 'review' && <RecordingReview detail={detail} result={state.result} onKept={() => setKept(true)} onDiscard={discard} />}
  </div>
}

type Save =
  | { kind: 'idle' }
  | { kind: 'uploading'; percent: number }
  | { kind: 'saving' }
  | { kind: 'saved'; tour: TourSummary }
  | { kind: 'error'; message: string }

function saveError(error: unknown) {
  if (error instanceof FallbackVideoUploadError) return error.message
  if (error instanceof ApiError) {
    if (error.status === 503) return 'Máy chủ chưa cấu hình Cloudinary nên chưa tải được video.'
    if (error.status === 401 || error.status === 403) return 'Phiên đăng nhập không còn quyền lưu video. Đăng nhập lại rồi thử lại.'
    if (error.status === 409) return 'Tour đó vừa thay đổi hoặc không còn sửa được. Chọn lại Tour rồi thử lại.'
  }
  return error instanceof Error && error.message ? error.message : 'Không lưu được. Vui lòng thử lại.'
}

/** The file name of a recording, the same whether it is uploaded or downloaded. */
function recordingFileName(tourId: string, result: RecordingResult) {
  return `ghi-hinh-${tourId.slice(0, 8)}.${result.extension}`
}

/** The recording just made: play it back, then save it to a Tour, download it, or throw it away. */
function RecordingReview({ detail, result, onKept, onDiscard }: {
  detail: TourDetails; result: RecordingResult; onKept: () => void; onDiscard: () => void
}) {
  const { list, targets } = useTargetTours(detail)
  const client = useQueryClient()
  const [chosen, setChosen] = useState<string | null>(null)
  const [save, setSave] = useState<Save>({ kind: 'idle' })
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const fileName = recordingFileName(detail.tour.id, result)
  // One upload per recording: a failed save to one Tour is retried, or sent to another, without uploading again.
  const [uploaded, setUploaded] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const target = targets.find(tour => tour.id === chosen) ?? null
  const busy = save.kind === 'uploading' || save.kind === 'saving'

  async function saveTo(tour: TourSummary) {
    const controller = new AbortController()
    abort.current = controller
    try {
      setSave({ kind: 'saving' })
      // Read the Tour now: its row version, and whether it can still be edited (SCHEDULED, never operated).
      const fresh = await toursApi.get(tour.id)
      if (!fresh.permissions.canEditMetadata) throw new Error(`Tour “${fresh.tour.name}” không còn sửa được nên không nhận video dự phòng.`)
      let reference = uploaded
      if (!reference) {
        setSave({ kind: 'uploading', percent: 0 })
        const file = new File([result.blob], fileName, { type: result.blob.type })
        reference = await uploadFallbackVideo(file, percent => setSave({ kind: 'uploading', percent }), controller.signal)
        setUploaded(reference)
        setSave({ kind: 'saving' })
      }
      const current = fresh.tour
      // Only the video changes; the marks belong to the old video, so the new one starts without them (ADR-0075).
      await toursApi.update(current.id, { requestId: newRequestId(), expectedRowVersion: current.rowVersion, expectedRouteVersion: null,
        configuration: { name: current.name, description: current.description, routeId: current.routeId,
          scheduledStartAt: current.scheduledStartAt, fallbackVideoUrl: reference } })
      void client.invalidateQueries({ queryKey: tourKeys.all })
      setSave({ kind: 'saved', tour: current })
      onKept()
    } catch (error) {
      setSave(controller.signal.aborted ? { kind: 'idle' } : { kind: 'error', message: saveError(error) })
    }
  }

  // The browser saves the in-memory recording as a file; Staff can upload it later in a Tour's edit page.
  const download = <a href={result.url} download={fileName} className={buttonClass('secondary', 'sm')}
    onClick={() => { setDownloaded(true); onKept() }}>
    <Download size={14} aria-hidden="true" />Tải bản ghi về máy
  </a>

  return <div>
    <p className="text-[13px] font-semibold text-[#0f172a]">Bản ghi vừa xong</p>
    <p className="mt-0.5 text-[11.5px] text-muted tabular-nums">
      {formatMark(result.seconds)} · {formatMegabytes(result.bytes)}
      {result.stoppedBy === 'limit' ? ' · tự dừng vì chạm giới hạn 100 MB' : result.stoppedBy === 'error' ? ' · trình duyệt dừng ghi giữa chừng' : ''}
    </p>
    <video src={result.url} controls muted playsInline preload="metadata" aria-label="Xem lại bản ghi camera"
      className="mt-2 aspect-video w-full rounded-lg bg-black object-contain" />

    {save.kind === 'saved' ? <div className="mt-3 rounded-lg border border-[#b8dec9] bg-[#edf8f1] px-3 py-2 text-[12.5px] leading-5 text-[#236344]" role="status">
      <p className="font-semibold">Đã lưu làm video dự phòng cho “{save.tour.name}”.</p>
      <p>Cloudinary cần vài phút để chuẩn bị bản phát. Đặt mốc từng điểm trong trang sửa Tour đó.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link to={`/staff/manage/tours/${save.tour.id}/edit`} className={buttonClass('secondary', 'sm')}>Mở trang sửa Tour</Link>
        {download}
        <button type="button" className={buttonClass('ghost', 'sm')} onClick={onDiscard}>Xong, ghi bản mới</button>
      </div>
    </div> : <>
      <fieldset className="mt-3 min-w-0" disabled={busy}>
        <legend className="text-[12.5px] font-medium text-[#334155]">Lưu làm video dự phòng cho Tour sắp tới cùng tuyến</legend>
        {list.isPending ? <p className="mt-1 text-[12px] text-muted">Đang tìm Tour…</p>
          : list.isError ? <p className="mt-1 text-[12px] text-[#b23e31]">Không tải được danh sách Tour. <button type="button" className="underline" onClick={() => void list.refetch()}>Thử lại</button></p>
          : targets.length === 0 ? <p className="mt-1 text-[12px] leading-5 text-muted">
            Chưa có Tour nào đã lên lịch trên tuyến này trong {TARGET_DAYS} ngày tới. Tạo Tour ở tab khác (giữ trang này mở) rồi <button type="button" className="font-semibold underline" onClick={() => void list.refetch()}>tải lại danh sách</button>, hoặc tải bản ghi về máy để tải lên sau trong trang sửa Tour.
          </p>
          : <ul className="mt-1.5 max-h-48 divide-y divide-[#f1f5f9] overflow-y-auto overscroll-contain rounded-lg border border-[#e2e8f0]">
            {targets.map(tour => <li key={tour.id}>
              <label className="flex cursor-pointer items-center gap-2.5 px-2.5 py-2 hover:bg-[#f8fafc]">
                <input type="radio" name={`recording-target-${detail.tour.id}`} value={tour.id} checked={chosen === tour.id}
                  onChange={() => { setChosen(tour.id); if (save.kind === 'error') setSave({ kind: 'idle' }) }} className="accent-[#2d719e]" />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-[#0f172a]">{tour.name}</span>
                  <span className="block text-[11.5px] text-muted">{formatDateTime(tour.scheduledStartAt)}</span>
                </span>
              </label>
            </li>)}
          </ul>}
      </fieldset>
      {targets.length > 0 && <p className="mt-1 text-[11.5px] leading-5 text-muted">Video dự phòng đang có của Tour được chọn sẽ bị thay, kể cả các mốc điểm.</p>}
      {downloaded && <p className="mt-1 text-[11.5px] leading-5 text-[#236344]">Đã tải bản ghi về máy ({fileName}).</p>}
      {save.kind === 'uploading' && <progress className="mt-2 h-1.5 w-full" max={100} value={save.percent} aria-label="Tiến độ tải bản ghi" />}
      <p role={save.kind === 'error' ? 'alert' : 'status'} className={`mt-1 text-[12px] ${save.kind === 'error' ? 'text-[#b23e31]' : 'text-muted'}`}>
        {save.kind === 'uploading' ? `Đang tải lên… ${save.percent}%` : save.kind === 'saving' ? 'Đang lưu vào Tour…' : save.kind === 'error' ? save.message : ''}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={buttonClass('primary', 'sm')} disabled={!target || busy} onClick={() => target && void saveTo(target)}>
          <CloudUpload size={14} aria-hidden="true" />{busy ? 'Đang lưu…' : 'Lưu làm video dự phòng'}
        </button>
        {download}
        {save.kind === 'uploading'
          ? <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => abort.current?.abort()}>Hủy tải lên</button>
          : <button type="button" className={buttonClass('ghost', 'sm')} disabled={busy} onClick={() => setConfirmDiscard(true)}>
            <Trash2 size={14} aria-hidden="true" />Bỏ bản ghi
          </button>}
      </div>
    </>}
    <ConfirmationDialog open={confirmDiscard} title="Bỏ bản ghi này?" withReason={false} tone="danger"
      description={downloaded ? 'Bản ghi đã tải về máy này; bỏ ở đây chỉ xóa khỏi trang.'
        : uploaded ? 'Bản ghi đã tải lên nhưng chưa gắn vào Tour nào. Bỏ đi thì không lấy lại được.'
        : 'Bản ghi chỉ nằm trên trình duyệt này và chưa lưu vào đâu. Bỏ đi thì không lấy lại được.'}
      confirmLabel="Bỏ bản ghi" onCancel={() => setConfirmDiscard(false)} onConfirm={() => { setConfirmDiscard(false); onDiscard() }} />
  </div>
}
