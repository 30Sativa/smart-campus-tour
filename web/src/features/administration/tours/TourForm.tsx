import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ActionBar, panelClass } from '../../../components/ui/ConsolePrimitives'
import { buttonClass, inputClass } from '../../../components/ui/ui-classes'
import { formatMinutesSeconds } from '../../../components/ui/date-time'
import { UnsavedChangesGuard } from '../../../components/ui/UnsavedChangesGuard'
import { formatSlot, fromLocalInput, toLocalInput } from '../admin-format'
import { useRoute, useRoutes } from '../routes/hooks'
import { routeIssue } from '../routes/route-messages'
import { mapAreaName } from '../map-labels'
import { useMapVersions } from '../../technical/technical-hooks'
import type { TourInput } from './types'
import { FallbackVideoField } from './FallbackVideoField'
import { draftOf, marksOf, type MarkStop } from './fallback-video-marks'
import { CoverImageField } from './CoverImageField'
import { Notice } from '../../../components/ui/Notice'
import { SaveBlockedHint } from '../../../components/ui/SaveBlockedHint'

const HEAD_LABEL = { FRONT: 'trước', LEFT: 'trái', RIGHT: 'phải' }

/**
 * Create/edit a live Tour. Routes come from the live catalog (active only); the
 * selected Route's detail supplies its revision, which the API checks on create
 * or on a Route change, and the read-only stop preview.
 */
export function TourForm({ initial, currentCoverUrl = null, currentRoute, fixedStops, scheduleLocked = false, submitLabel, busy, error, cancelTo, onSubmit }: {
  initial?: TourInput
  /** The cover image the Tour already has, if any. */
  currentCoverUrl?: string | null
  currentRoute?: { id: string; name: string }
  /** A Tour on a route revision: its route cannot change and has no legacy Route detail to load. */
  fixedStops?: { id?: string; order: number; name: string; dwellSeconds: number }[]
  scheduleLocked?: boolean
  submitLabel: string
  busy: boolean
  error: string | null
  cancelTo: string
  /** `cover`: a newly picked cover image, uploaded by the page after the save. */
  onSubmit: (input: TourInput, routeVersion: string, cover: File | null) => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [schedule, setSchedule] = useState(toLocalInput(initial?.scheduledStartAt))
  const [routeId, setRouteId] = useState(initial?.routeId ?? '')
  const [video, setVideo] = useState(initial?.fallbackVideoUrl ?? '')
  const [cover, setCover] = useState<File | null>(null)
  // ADR-0075 stage 2: only a Tour on a route revision has the stop ids marks point at; an older server sends none.
  const markStops: MarkStop[] = fixedStops?.flatMap(stop => stop.id ? [{ id: stop.id, order: stop.order, name: stop.name }] : []) ?? []
  const [openedDraft] = useState(() => draftOf(initial?.fallbackVideoMarks))
  const [markDraft, setMarkDraft] = useState(openedDraft)
  const marked = video.trim() && markStops.length > 0 ? marksOf(markDraft, markStops) : null
  const [clientError, setClientError] = useState('')
  const routes = useRoutes({ isActive: true, page: 1, size: 100 })
  const route = useRoute(fixedStops ? undefined : routeId || undefined)
  const maps = useMapVersions()
  const routeReady = Boolean(fixedStops || route.data)
  // Why "Lưu" is off: the Route detail supplies the revision the API checks, so the button waits for it.
  const routeMissing = [
    ...(routeReady ? [] : [!routeId ? 'chọn tuyến' : route.isError ? 'tải lại cấu hình tuyến' : 'chờ tải xong tuyến']),
    ...(marked?.problem ? [marked.problem] : []),
  ]
  const options = routes.data?.data.map(r => ({ id: r.id, name: `${r.name} · ${r.stopCount} điểm dừng` })) ?? []
  if (currentRoute && !options.some(o => o.id === currentRoute.id)) options.unshift({ id: currentRoute.id, name: `${currentRoute.name} (đang dùng)` })
  const scheduleChanged = schedule !== toLocalInput(initial?.scheduledStartAt)
  const dirty = scheduleChanged || name !== (initial?.name ?? '') || description !== (initial?.description ?? '') || routeId !== (initial?.routeId ?? '')
    || video !== (initial?.fallbackVideoUrl ?? '') || cover !== null || markDraft !== openedDraft

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (busy || !routeReady || marked?.problem) return
    const at = fromLocalInput(schedule)
    if (!name.trim()) return setClientError('Nhập tên Tour.')
    if (!at) return setClientError('Chọn ngày và giờ dự kiến.')
    if ((!initial || scheduleChanged) && new Date(at).getTime() <= Date.now()) return setClientError('Giờ dự kiến phải ở tương lai.')
    setClientError('')
    const marks = marked ? { fallbackVideoMarks: marked.marks } : {}
    onSubmit({ name: name.trim(), description: description.trim() || null, routeId, scheduledStartAt: at, fallbackVideoUrl: video.trim() || null, ...marks }, route.data?.version ?? '', cover)
  }

  return <form onSubmit={submit} className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
    <UnsavedChangesGuard when={dirty && !busy} />
    <fieldset disabled={busy} className={`${panelClass} space-y-4 p-4`}>
      <legend className="sr-only">Thông tin Tour</legend>
      {(clientError || error) && <Notice tone="danger">{clientError || error}</Notice>}
      <label className="block text-sm">Tên Tour<input required maxLength={150} className={inputClass} value={name} onChange={e => setName(e.target.value)} placeholder="Ví dụ: Tham quan khu học tập buổi sáng" /></label>
      {/* A Tour on a route revision keeps its time, route and robot; showing locked inputs read as if they could change. */}
      {fixedStops ? <dl className="grid gap-3 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-[#64748b]">Thời gian dự kiến</dt><dd className="font-medium text-[#0f172a]">{formatSlot(initial?.scheduledStartAt)}</dd></div>
        <div><dt className="text-xs text-[#64748b]">Tuyến</dt><dd className="font-medium text-[#0f172a]">{currentRoute?.name ?? '-'}</dd>
          <dd className="text-xs text-[#64748b]">Đúng bản đã chọn lúc tạo, không đổi theo bản tuyến mới.</dd></div>
      </dl>
        : <label className="block text-sm">Thời gian dự kiến<input required type="datetime-local" disabled={scheduleLocked} className={inputClass} value={schedule} onChange={e => setSchedule(e.target.value)} />
        <span className="mt-1 block text-xs text-[#64748b]">Giờ theo máy đang dùng. Tới giờ robot không tự chạy; Staff bắt đầu thủ công.</span></label>}
      <label className="block text-sm">Mô tả<textarea maxLength={1000} rows={3} className={inputClass} value={description} onChange={e => setDescription(e.target.value)} placeholder="Ví dụ: Đi qua thư viện, phòng lab và sảnh chính" /></label>
      {!fixedStops && <label className="block text-sm">Tuyến<select title="" required aria-label="Tuyến" disabled={scheduleLocked} className={inputClass} value={routeId} onChange={e => setRouteId(e.target.value)}>
        <option value="">— Chọn tuyến khả dụng —</option>
        {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
        <span className="mt-1 block text-xs text-[#64748b]">{routes.isError ? 'Không tải được danh mục tuyến.' : 'Danh sách này chỉ có tuyến kiểu cũ.'}</span></label>}
      <CoverImageField file={cover} onChange={setCover} currentUrl={currentCoverUrl} disabled={busy} />
      <FallbackVideoField value={video} onChange={setVideo} disabled={busy} stops={markStops} marks={markDraft} onMarksChange={setMarkDraft} />
      {fixedStops ? <Notice tone="info">Muốn đổi lịch, tuyến hoặc robot, hãy hủy Tour rồi tạo lại; ở đây chỉ sửa được tên, mô tả, ảnh và video.</Notice>
        : scheduleLocked && <Notice tone="info">Tour đã có đăng ký hoặc lịch sử nên lịch và tuyến bị khóa; chỉ sửa được tên, mô tả, ảnh và video.</Notice>}
      <ActionBar className="-mx-4 -mb-4 rounded-b-[inherit] max-sm:flex-col-reverse max-sm:items-stretch">
        <SaveBlockedHint id="tour-form-missing" tone="neutral" lead="Cần" missing={busy ? [] : routeMissing} />
        <Link to={cancelTo} className={buttonClass('ghost')}>Hủy bỏ</Link>
        <button type="submit" disabled={busy || routeMissing.length > 0} aria-describedby={!busy && routeMissing.length > 0 ? 'tour-form-missing' : undefined} className={buttonClass('primary')}>{busy ? 'Đang lưu…' : submitLabel}</button>
      </ActionBar>
    </fieldset>

    <section className={`${panelClass} p-4`} aria-label="Xem trước tuyến">
      <h2 className="text-[15px] font-semibold">Xem trước tuyến</h2>
      {fixedStops ? <ol className="mt-3 divide-y divide-[#e2e8f0]">{fixedStops.map(stop => <li key={stop.order} className="py-2.5 text-sm">
        <span className="font-medium">{stop.order}. {stop.name}</span>
        <span className="block text-xs text-[#64748b]">Dừng {formatMinutesSeconds(stop.dwellSeconds)}</span>
      </li>)}</ol>
        : !routeId ? <p className="py-10 text-center text-sm text-[#94a3b8]">Chọn một tuyến để xem các điểm dừng.</p>
        : route.isError ? <p className="py-6 text-sm text-[#9d3428]">Không tải được cấu hình tuyến.</p>
        : !route.data ? <p className="py-6 text-sm" role="status">Đang tải tuyến…</p>
        : <div className="mt-3 space-y-3">
          <p className="text-sm text-[#64748b]">{mapAreaName(maps.data, { mapKey: route.data.mapKey }) ?? '-'} · kết thúc {route.data.endMode === 'LAST_POI' ? 'tại POI cuối' : 'ở pose riêng'}</p>
          {route.data.availabilityIssues.length > 0 && <Notice tone="warn">{route.data.availabilityIssues.map(routeIssue).join(' ')}</Notice>}
          <ol className="divide-y divide-[#e2e8f0]">{route.data.stops.map(stop => <li key={stop.id} className="py-2.5 text-sm">
            <span className="font-medium">{stop.stopOrder}. {stop.poiName}</span>
            <span className="block text-xs text-[#64748b]">Dừng {formatMinutesSeconds(stop.dwellSeconds)} · nhìn {stop.headSteps.map(h => `${HEAD_LABEL[h.preset]} ${formatMinutesSeconds(h.holdSeconds)}`).join(', ')}</span>
          </li>)}</ol>
        </div>}
    </section>
  </form>
}
