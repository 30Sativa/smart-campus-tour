import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Pause, Play, Timer, Trash2, Upload } from 'lucide-react'
import { ApiError } from '../../../api/client'
import { DropOutline } from '../../../components/ui/DropOutline'
import { useFileDrop } from '../../../components/ui/file-drop'
import { buttonClass, inputClass } from '../../../components/ui/ui-classes'
import { FallbackVideoUploadError, isUploadedFallbackVideo, uploadFallbackVideo } from './api/fallback-video'
import { emptyMarkDraft, formatMark, parseMark, type MarkDraft, type MarkStop } from './fallback-video-marks'

type Phase =
  | { kind: 'idle' }
  | { kind: 'uploading'; percent: number }
  | { kind: 'uploaded' }
  | { kind: 'error'; message: string }

function uploadError(error: unknown) {
  if (error instanceof FallbackVideoUploadError) return error.message
  if (error instanceof ApiError && error.status === 503) return 'Máy chủ chưa cấu hình Cloudinary nên chưa tải được video dự phòng.'
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return 'Phiên đăng nhập không còn quyền tải video. Đăng nhập lại rồi thử lại.'
  return 'Không chuẩn bị được lượt tải lên. Vui lòng thử lại.'
}

/**
 * ADR-0063: the Tour's fallback video, played to students through the relay while the live picture is lost. Staff
 * uploads a file straight to Cloudinary; the field keeps only the reference to save with the Tour.
 */
export function FallbackVideoField({ value, onChange, disabled = false, stops, marks, onMarksChange }: {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  /** ADR-0075 stage 2: the route's stops, each taking the second the recording reaches it. Without them, no marks. */
  stops?: MarkStop[]
  marks?: MarkDraft
  onMarksChange?: Dispatch<SetStateAction<MarkDraft>>
}) {
  const picker = useRef<HTMLInputElement>(null)
  const abort = useRef<AbortController | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const uploading = phase.kind === 'uploading'
  // The file just uploaded, played here so Staff can find where each stop starts; the uploaded copy is never shown.
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const markable = Boolean(value && stops && stops.length > 0 && marks && onMarksChange)

  async function upload(file: File) {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setPhase({ kind: 'uploading', percent: 0 })
    try {
      const reference = await uploadFallbackVideo(file, percent => setPhase({ kind: 'uploading', percent }), controller.signal)
      onChange(reference)
      onMarksChange?.(emptyMarkDraft)
      setPreview(typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null)
      setPhase({ kind: 'uploaded' })
    } catch (error) {
      setPhase(controller.signal.aborted ? { kind: 'idle' } : { kind: 'error', message: uploadError(error) })
    }
  }

  let status: string
  if (phase.kind === 'uploading') status = `Đang tải lên… ${phase.percent}%`
  else if (phase.kind === 'error') status = phase.message
  else if (phase.kind === 'uploaded') status = 'Đã tải lên. Cloudinary cần vài phút để chuẩn bị bản phát; nhớ lưu Tour.'
  else if (!value) status = 'Chưa có. Học sinh chỉ thấy thông báo mất hình nếu livestream gặp sự cố.'
  else if (isUploadedFallbackVideo(value)) status = 'Đã có video dự phòng. Học sinh xem qua relay khi mất hình trực tiếp.'
  else status = 'Link hiện tại không phải video đã tải lên nên không phát cho học sinh. Hãy tải video lên để thay.'

  // The file can be dropped on the field as well as picked (Lucian #032).
  const { over, dropProps } = useFileDrop({ disabled: disabled || uploading, onFiles: files => void upload(files[0]) })

  return <div {...dropProps} className={`relative block rounded-xl text-sm transition-colors duration-200 motion-reduce:transition-none ${over ? 'bg-[#f1f8fe]' : ''}`} role="group" aria-labelledby="fallback-video-title">
    {over && <DropOutline over radius={12} />}
    <span id="fallback-video-title">Video dự phòng khi mất hình trực tiếp (không bắt buộc)</span>
    <input ref={picker} type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/x-msvideo"
      className="sr-only" aria-label="Chọn tệp video dự phòng" tabIndex={-1} disabled={disabled || uploading}
      onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void upload(file)
      }} />
    <div className="mt-1 flex flex-wrap items-center gap-2">
      {uploading
        ? <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => abort.current?.abort()}>Hủy tải lên</button>
        : <button type="button" className={buttonClass('secondary', 'sm')} disabled={disabled} onClick={() => picker.current?.click()}>
          <Upload size={14} aria-hidden="true" />{value ? 'Thay video' : 'Tải video lên'}
        </button>}
      {value && !uploading && <button type="button" className={buttonClass('ghost', 'sm')} disabled={disabled}
        onClick={() => { onChange(''); onMarksChange?.(emptyMarkDraft); setPreview(null); setPhase({ kind: 'idle' }) }}>
        <Trash2 size={14} aria-hidden="true" />Bỏ video
      </button>}
    </div>
    {uploading && <progress className="mt-2 h-1.5 w-full" max={100} value={phase.percent} aria-label="Tiến độ tải video" />}
    <span role={phase.kind === 'error' ? 'alert' : 'status'}
      className={`mt-1 block text-xs ${phase.kind === 'error' ? 'text-[#b23e31]' : 'text-[#64748b]'}`}>{status}</span>
    <span className="mt-1 block text-xs text-[#64748b]">Kéo tệp vào đây được. MP4/MOV/WebM tối đa 100 MB; nên xuất 720p. Video không lộ địa chỉ cho học sinh.</span>
    {markable && <FallbackVideoMarks stops={stops!} draft={marks!} onChange={onMarksChange!} preview={preview} disabled={disabled || uploading} />}
  </div>
}

/** ADR-0075 stage 2: where the recording reaches each stop, typed as phút:giây or taken from the preview. */
function FallbackVideoMarks({ stops, draft, onChange, preview, disabled }: {
  stops: MarkStop[]
  draft: MarkDraft
  onChange: Dispatch<SetStateAction<MarkDraft>>
  preview: string | null
  disabled: boolean
}) {
  const rows = useRef(new Map<string, HTMLLIElement>())
  // The stop the capture button fills: the one Staff picked, else the first without a mark, so watching the
  // recording through and pressing one button at each POI fills the route in order.
  const [chosen, setChosen] = useState<string | null>(null)
  const setText = (stopId: string, text: string) => onChange(current => ({ ...current, texts: { ...current.texts, [stopId]: text } }))
  const limit = draft.duration != null && Number.isFinite(draft.duration) ? Math.floor(draft.duration) : null
  const isEmpty = (stop: MarkStop) => !(draft.texts[stop.id] ?? '').trim()
  const target = stops.find(stop => stop.id === chosen) ?? stops.find(isEmpty) ?? null
  const filled = stops.filter(stop => !isEmpty(stop)).length

  function capture(seconds: number) {
    if (!target) return
    setText(target.id, formatMark(seconds))
    const at = stops.indexOf(target)
    const next = [...stops.slice(at + 1), ...stops.slice(0, at)].find(isEmpty) ?? null
    setChosen(next?.id ?? null)
    if (next) requestAnimationFrame(() => rows.current.get(next.id)?.scrollIntoView?.({ block: 'nearest' }))
  }

  // Placed marks on the video's length, so Staff see the order and spacing at a glance and can jump back to one.
  const placed = limit ? stops.flatMap(stop => {
    const seconds = parseMark(draft.texts[stop.id] ?? '')
    return seconds != null && seconds <= limit ? [{ stop, seconds }] : []
  }) : []

  return <fieldset className="mt-3 min-w-0 rounded-xl border border-[#e2e8f0] p-3">
    <legend className="px-1 text-[13px] font-medium text-[#334155]">Mốc thời gian của từng điểm trong video</legend>
    <p className="text-xs text-[#64748b]">
      {preview ? 'Phát video, tới đầu mỗi điểm thì bấm "Lấy mốc"; ô tự chuyển sang điểm kế tiếp. Dùng nút lùi/tới hoặc tốc độ chậm để canh đúng giây. ' : ''}
      Có thể gõ phút:giây; bỏ trống điểm không có trong bản ghi.
    </p>
    {/* The player spans the whole field: Staff must see the picture well enough to tell the moment the robot reaches a stop. */}
    <div className="mt-2 grid gap-3">
      {preview && <MarkPlayer src={preview} duration={draft.duration} placed={placed}
        onDuration={duration => onChange(current => ({ ...current, duration }))}
        target={target} disabled={disabled} onCapture={capture} />}
      <div className="min-w-0">
        <p className="mb-1 text-xs text-[#64748b]">Đã đặt {filled}/{stops.length} điểm</p>
        <ul className="max-h-80 divide-y divide-[#f1f5f9] overflow-y-auto overscroll-contain rounded-lg border border-[#f1f5f9]">
          {stops.map(stop => {
            const text = draft.texts[stop.id] ?? ''
            const seconds = parseMark(text)
            const problem = seconds === undefined ? 'Nhập dạng phút:giây, ví dụ 1:35.'
              : seconds != null && limit != null && seconds > limit ? 'Mốc này nằm sau cuối video.' : null
            const inputId = `fallback-mark-${stop.id}`
            const active = preview != null && stop.id === target?.id
            return <li key={stop.id} ref={row => { if (row) rows.current.set(stop.id, row); else rows.current.delete(stop.id) }}
              className={`px-2 py-1 transition-colors duration-150 motion-reduce:transition-none ${active ? 'bg-[#eff6ff]' : ''}`}>
              <div className="flex items-center gap-2">
                <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${active ? 'bg-[#2d719e] text-white' : 'bg-[#edf5fb] text-[#2d719e]'}`} aria-hidden>{stop.order}</span>
                <label htmlFor={inputId} className="min-w-0 flex-1 cursor-pointer truncate text-[13px] text-[#334155]" title={stop.name}>
                  <span className="sr-only">{stop.order}. </span>{stop.name}</label>
                <div className="w-24 shrink-0">
                  <input id={inputId} className={`${inputClass} text-center tabular-nums`} inputMode="numeric"
                    placeholder="m:ss" value={text} disabled={disabled} aria-invalid={problem ? true : undefined}
                    aria-describedby={problem ? `${inputId}-problem` : undefined}
                    onFocus={() => setChosen(stop.id)} onChange={event => setText(stop.id, event.target.value)} />
                </div>
              </div>
              {problem && <p id={`${inputId}-problem`} className="mt-1 pl-8 text-xs text-[#b23e31]">{problem}</p>}
            </li>
          })}
        </ul>
      </div>
    </div>
  </fieldset>
}

const STEPS = [-5, -1, 1, 5] as const
const RATES = [0.5, 1, 2] as const

/**
 * The local preview with controls made for finding a moment: play/pause, a step back or forward by one or five seconds,
 * slow playback, a wide seek bar with the placed marks above it and the current time as phút:giây. The capture button
 * sits right under the controls so it stays in view while the video plays.
 */
function MarkPlayer({ src, duration, placed, onDuration, target, disabled, onCapture }: {
  src: string
  duration: number | null
  placed: { stop: MarkStop; seconds: number }[]
  onDuration: (duration: number) => void
  /** The stop the capture fills, null once every stop has a mark. */
  target: MarkStop | null
  disabled: boolean
  onCapture: (seconds: number) => void
}) {
  const player = useRef<HTMLVideoElement>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState<number>(1)
  const length = duration != null && Number.isFinite(duration) && duration > 0 ? duration : null

  function seek(seconds: number) {
    const video = player.current
    if (!video) return
    video.currentTime = Math.min(Math.max(0, seconds), length ?? Number.POSITIVE_INFINITY)
    setTime(video.currentTime)
  }

  function toggle() {
    const video = player.current
    if (!video) return
    if (video.paused) void video.play()?.catch(() => setPlaying(false))
    else video.pause()
  }

  function changeRate(next: number) {
    if (player.current) player.current.playbackRate = next
    setRate(next)
  }

  return <div className="min-w-0" role="group" aria-label="Trình phát canh mốc">
    <video ref={player} src={src} muted playsInline preload="metadata" aria-label="Xem lại video dự phòng"
      className="aspect-video max-h-[70vh] w-full cursor-pointer rounded-lg bg-black object-contain" onClick={toggle}
      onLoadedMetadata={event => onDuration(event.currentTarget.duration)}
      onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    {length != null && <div className="mt-2">
      {/* Marks ride above the bar, inset by half the thumb, so dragging the bar never lands on a mark button. */}
      <div className="relative mx-2 h-6" role="group" aria-label="Các mốc đã đặt">
        {placed.map(({ stop, seconds }) => <button key={stop.id} type="button"
          className="absolute top-1/2 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[#2d719e] text-[11px] font-semibold text-white ring-2 ring-white transition-transform duration-150 hover:scale-110 motion-reduce:transition-none"
          style={{ left: `${Math.min(100, (seconds / length) * 100)}%` }}
          title={`${stop.name} · ${formatMark(seconds)}`} aria-label={`Tua tới ${stop.name}`}
          onClick={() => seek(seconds)}>{stop.order}</button>)}
      </div>
      <input type="range" min={0} max={length} step={0.1} value={Math.min(time, length)}
        aria-label="Thanh tua video" aria-valuetext={`${formatMark(time)} trên ${formatMark(length)}`}
        className="block h-6 w-full cursor-pointer accent-[#2d719e]" onChange={event => seek(Number(event.target.value))} />
      <p className="flex justify-between text-xs text-[#64748b] tabular-nums">
        <span>Đang xem <strong className="text-sm font-semibold text-[#0f172a]" aria-label="Thời điểm hiện tại">{formatMark(time)}</strong></span>
        <span>Độ dài video: {formatMark(length)}</span>
      </p>
    </div>}
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" className={buttonClass('secondary', 'sm')} onClick={toggle} aria-label={playing ? 'Tạm dừng' : 'Phát'}>
        {playing ? <Pause aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
        <span className="hidden sm:inline">{playing ? 'Tạm dừng' : 'Phát'}</span>
      </button>
      <div className="flex gap-1" role="group" aria-label="Lùi hoặc tới">
        {STEPS.map(step => <button key={step} type="button" className={`${buttonClass('secondary', 'sm')} tabular-nums`}
          aria-label={`${step < 0 ? 'Lùi' : 'Tới'} ${Math.abs(step)} giây`}
          onClick={() => seek((player.current?.currentTime ?? 0) + step)}>{step < 0 ? `-${-step}s` : `+${step}s`}</button>)}
      </div>
      <div className="flex gap-1 sm:ml-auto" role="group" aria-label="Tốc độ phát">
        {RATES.map(value => <button key={value} type="button" aria-pressed={rate === value}
          className={`${buttonClass(rate === value ? 'primary' : 'ghost', 'sm')}`} onClick={() => changeRate(value)}>
          {String(value).replace('.', ',')}x</button>)}
      </div>
    </div>
    <button type="button" className={`${buttonClass('primary', 'md')} mt-2 w-full`} disabled={disabled || !target}
      onClick={() => onCapture(player.current?.currentTime ?? 0)} aria-label={target ? `Lấy thời điểm này cho ${target.name}` : undefined}>
      <Timer aria-hidden className="size-4 shrink-0" />
      <span className="truncate">{target ? `Lấy mốc cho ${target.order}. ${target.name}` : 'Mọi điểm đã có mốc'}</span>
    </button>
  </div>
}
