import { useEffect, useId, useRef, useState } from 'react'
import { Check, Clock3, Flag, LockKeyhole, MapPin, Minus, X } from 'lucide-react'
import { poiMinutes, poiProgress, poiStatusText } from '../student-route'
import type { PoiDetail, StudentTourSnapshot } from '../student-types'

/** A schematic of the route's stops; voting progress comes from each stop, not its position on the line. */
export function StudentMetroFlow({ pois, snapshot }: { pois: PoiDetail[]; snapshot: StudentTourSnapshot }) {
  const viewport = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLOListElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = pois.find(poi => poi.id === selectedId)
  const returning = snapshot.step === 'returning'
  const activeId = returning ? 'finish' : snapshot.currentPoi?.id ?? snapshot.nextPoi?.id
  const width = Math.max(280, pois.length * 144 + 128)
  const points = Array.from({ length: pois.length + 1 }, (_, index) => ({ x: 64 + index * 144, y: index % 2 ? 30 : 48 }))
  const path = points.map((point, index) => {
    if (!index) return `M${point.x} ${point.y}`
    const before = points[index - 1]
    const middle = (before.x + point.x) / 2
    return `C${middle} ${before.y} ${middle} ${point.y} ${point.x} ${point.y}`
  }).join(' ')

  useEffect(() => {
    const container = viewport.current
    const station = Array.from(track.current?.children ?? []).find(item => item.getAttribute('data-stop-id') === activeId) as HTMLElement | undefined
    if (!container || !station || container.scrollWidth <= container.clientWidth) return
    const center = station.offsetLeft
    if (center - 24 < container.scrollLeft || center + 24 > container.scrollLeft + container.clientWidth) {
      container.scrollTo({ left: Math.max(0, center - container.clientWidth / 2), behavior: 'auto' })
    }
  }, [activeId, pois.length])

  useEffect(() => {
    if (selectedId && !selected) dialog.current?.close()
  }, [selectedId, selected])

  const status = (poi: PoiDetail) => {
    const progress = poiProgress(poi, snapshot)
    const state = poi.progress === 'SKIPPED' ? 'skipped'
      : poi.lockReason && progress !== 'done' ? 'locked'
        : progress === 'now' || progress === 'done' ? progress
          : snapshot.nextPoi?.id === poi.id ? 'next' : 'later'
    const label = state === 'next'
      ? snapshot.step === 'navigating' ? 'Đang tới' : 'Điểm tiếp theo'
      : poiStatusText(poi, progress, true)
    return { state, label }
  }

  return <>
    <div ref={viewport} className="st-metro__viewport" role="group" aria-label="Các trạm trong hành trình">
      <div className="st-metro__track" style={{ minWidth: width }}>
        <svg className="st-metro__line" viewBox={`0 0 ${width} 80`} preserveAspectRatio="none" fill="none" aria-hidden="true">
          <path d={path} vectorEffect="non-scaling-stroke" />
        </svg>
        <ol ref={track} className="st-metro__stops">
          {pois.map((poi, index) => {
            const { state, label } = status(poi)
            return <li key={poi.id} data-stop-id={poi.id} className={`is-${state}`}
              aria-current={state === 'now' ? 'step' : undefined} style={{ left: `${points[index].x / width * 100}%`, top: points[index].y }}>
              <span className="sr-only">{poi.order}. {poi.title}: {label}</span>
              <button type="button" className="st-metro__node" aria-label={`Điểm ${poi.order}: ${poi.title}, ${label}`} aria-haspopup="dialog"
                onClick={() => { setSelectedId(poi.id); dialog.current?.showModal() }}>
                {state === 'skipped' ? <Minus size={17} aria-hidden="true" /> : state === 'locked' ? <LockKeyhole size={16} aria-hidden="true" />
                  : state === 'done' ? <Check size={18} aria-hidden="true" /> : String(poi.order).padStart(2, '0')}
              </button>
              <span className="st-metro__label" aria-hidden="true"><b title={poi.title}>{poi.title}</b><small>{label}</small></span>
            </li>
          })}
          <li data-stop-id="finish" className={returning ? 'is-now' : 'is-later'} aria-current={returning ? 'step' : undefined}
            style={{ left: `${points[pois.length].x / width * 100}%`, top: points[pois.length].y }}>
            <span className="st-metro__node"><Flag size={18} aria-hidden="true" /></span>
            <span className="st-metro__label"><b>Điểm kết thúc</b><small>{returning ? 'Đang về' : 'Sau tham quan'}</small></span>
          </li>
        </ol>
      </div>
    </div>
    <p className="st-metro__hint">{pois.some(poi => poi.progress)
      ? 'Các trạm của tuyến. Thứ tự đi tiếp theo kết quả bầu chọn.' : 'Bấm vào trạm để xem chi tiết điểm dừng.'}</p>
    <dialog ref={dialog} className="st-metro__dialog" aria-labelledby={titleId} onClose={() => setSelectedId(null)}>
      <div className="st-metro__dialog-head">
        <span><MapPin size={18} aria-hidden="true" />Điểm {selected?.order} / {pois.length}</span>
        <button type="button" className="st-icon-btn" aria-label="Đóng chi tiết điểm dừng" onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
      </div>
      <h2 id={titleId}>{selected?.title}</h2>
      {selected && <>
        <p className="st-metro__dialog-status">{status(selected).label}</p>
        {selected.lockReason && poiProgress(selected, snapshot) !== 'done' && <p className="st-metro__lock">{selected.lockReason}</p>}
        {selected.description && <p className="st-metro__description">{selected.description}</p>}
        {poiMinutes(selected) && <p className="st-metro__duration"><Clock3 size={16} aria-hidden="true" />Thời gian dừng khoảng {poiMinutes(selected)} phút</p>}
      </>}
      <button type="button" className="st-chip-btn" onClick={() => dialog.current?.close()}>Đóng</button>
    </dialog>
  </>
}
