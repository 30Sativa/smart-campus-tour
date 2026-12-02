import { useEffect, useId, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { Clock3, MapPin, X } from 'lucide-react'
import { buttonClass } from '../../../components/ui/ui-classes'
import { dwellText } from './route-messages'
import type { VersionedRoute } from './versioned-api'

/** A schematic sequence, not a geographic path or a live robot progress indicator. */
export function RouteMetroStops({ route }: { route: Pick<VersionedRoute, 'name' | 'stops' | 'retiredPoiNames' | 'viewerChoosesNextStop'> }) {
  const root = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [selected, setSelected] = useState<number | null>(null)
  const width = Math.max(280, (route.stops.length - 1) * 76 + 64)
  const points = route.stops.map((_, index) => ({ x: 30 + (width - 60) * index / Math.max(1, route.stops.length - 1), y: index % 2 ? 24 : 42 }))
  const path = points.map((point, index) => {
    if (!index) return `M${point.x} ${point.y}`
    const before = points[index - 1]
    const middle = (before.x + point.x) / 2
    return `C${middle} ${before.y} ${middle} ${point.y} ${point.x} ${point.y}`
  }).join(' ')

  useEffect(() => {
    if (!root.current || !route.stops.length) return
    const media = gsap.matchMedia()
    media.add('(prefers-reduced-motion: no-preference)', context => {
      const rail = root.current?.querySelector('[data-metro-rail]')
      const buttons = root.current?.querySelectorAll<HTMLButtonElement>('[data-metro-stop]') ?? []
      if (rail) gsap.fromTo(rail, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: .28, ease: 'power2.out' })
      context.add('lift', (button: HTMLButtonElement) => { gsap.to(button, { y: -3, scale: 1.07, duration: .18, ease: 'power2.out', overwrite: true }) })
      context.add('lower', (button: HTMLButtonElement) => { gsap.to(button, { y: 0, scale: 1, duration: .18, ease: 'power2.out', overwrite: true }) })
      const cleanups = Array.from(buttons).map(button => {
        const lift = () => context.lift(button)
        const lower = () => context.lower(button)
        button.addEventListener('pointerenter', lift)
        button.addEventListener('pointerleave', lower)
        button.addEventListener('focus', lift)
        button.addEventListener('blur', lower)
        return () => {
          button.removeEventListener('pointerenter', lift)
          button.removeEventListener('pointerleave', lower)
          button.removeEventListener('focus', lift)
          button.removeEventListener('blur', lower)
        }
      })
      return () => cleanups.forEach(cleanup => cleanup())
    }, root)
    return () => media.revert()
  }, [route.stops])

  useEffect(() => {
    if (selected !== null && !dialog.current?.open) dialog.current?.showModal()
  }, [selected])

  const stop = selected === null ? null : route.stops[selected]
  const retired = stop && route.retiredPoiNames?.includes(stop.name)
  return <div ref={root}>
    {route.stops.length === 0 ? <p className="py-6 text-xs text-[#64748b]">Chưa có điểm dừng.</p> : <>
      <div className="overflow-x-auto overscroll-x-contain px-1 pt-1 [scrollbar-width:thin]" role="group" aria-label={`Các điểm dừng của ${route.name}`}>
        <div className="relative h-[132px]" style={{ minWidth: width }}>
          <svg viewBox={`0 0 ${width} 84`} preserveAspectRatio="none" className="pointer-events-none absolute top-[26px] h-[84px] w-full overflow-visible" fill="none" aria-hidden="true">
            <path d={path} stroke="#d5e5f2" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            <path data-metro-rail d={path} stroke="#83afcf" strokeWidth="2" pathLength="1" strokeDasharray="1" vectorEffect="non-scaling-stroke" />
          </svg>
          {route.stops.map((item, index) => {
            const inactive = route.retiredPoiNames?.includes(item.name)
            const last = index === route.stops.length - 1
            return <div key={item.poiRevisionId} className="group absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${points[index].x / width * 100}%`, top: 26 + points[index].y }}>
              <button type="button" data-metro-stop onClick={() => setSelected(index)} aria-haspopup="dialog" aria-label={`Điểm ${index + 1}: ${item.name}${inactive ? ', POI ngừng dùng' : ''}`}
                className={`relative grid size-8 place-items-center rounded-full border-2 border-white text-[10px] font-semibold tabular-nums ring-1 ring-offset-4 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#397ba9] motion-reduce:transition-none ${inactive ? 'border-dashed bg-[#fff7e9] text-[#94600c] ring-[#dfbd7f] ring-offset-[#fff9ef]' : last ? 'bg-[#397ba9] text-white ring-[#8cb5d4] ring-offset-[#edf5fc] hover:bg-[#285c7d]' : 'bg-[#edf5fc] text-[#2d719e] ring-[#aac9df] ring-offset-[#f2f7fc] hover:bg-[#2d719e] hover:text-white'}`}>
                {String(index + 1).padStart(2, '0')}
              </button>
              <span className={`pointer-events-none absolute top-[45px] block w-[70px] truncate text-[10px] leading-4 text-[#64748b] ${index === 0 ? '-left-2 text-left' : last ? '-right-2 text-right' : 'left-1/2 -translate-x-1/2 text-center'}`}>{item.name}</span>
              <span aria-hidden="true" className={`pointer-events-none absolute bottom-[38px] z-10 w-max max-w-[200px] rounded-lg bg-[#173b59] px-2.5 py-1.5 text-[11px] text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none ${index === 0 ? 'left-0' : last ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}>{item.name}{inactive && ' · Ngừng dùng'}</span>
            </div>
          })}
        </div>
      </div>
      <p className="mb-3 text-[10px] leading-4 text-[#64748b]">{route.viewerChoosesNextStop ? 'Sau điểm đầu, thứ tự tiếp theo do học sinh bình chọn.' : 'Bấm vào trạm để xem điểm dừng. Tuyến dài có thể cuộn ngang.'}</p>
    </>}
    <dialog ref={dialog} aria-labelledby={titleId} onClose={() => setSelected(null)} className="m-auto w-[calc(100%_-_2rem)] max-w-[440px] rounded-2xl border border-[#d9e5ef] bg-white p-6 text-[#173b59] backdrop:bg-[#0f172a]/25 backdrop:backdrop-blur-[2px] motion-reduce:transition-none">
      <button type="button" aria-label="Đóng chi tiết POI" onClick={() => dialog.current?.close()} className={`${buttonClass('ghost', 'sm')} absolute top-3 right-3 !px-2`}><X size={16} aria-hidden="true" /></button>
      <span className="mb-4 grid size-11 place-items-center rounded-xl bg-[#edf5fc] text-[#397ba9]"><MapPin size={21} aria-hidden="true" /></span>
      <p className="text-xs text-[#64748b]">Điểm dừng {selected === null ? '' : selected + 1} / {route.stops.length}</p>
      <h2 id={titleId} className="mt-2 pr-4 text-lg font-semibold">{stop?.name}</h2>
      {stop && <><p className="mt-1 text-xs text-[#64748b]">{route.name}</p><p className={`mt-4 text-xs font-semibold ${retired ? 'text-[#94600c]' : 'text-[#1f7a55]'}`}>{retired ? 'POI đã ngừng dùng, tuyến chưa nhận Tour mới.' : 'POI đang sử dụng'}</p>
        <p className="mt-4 flex items-center gap-2 text-sm"><Clock3 size={15} aria-hidden="true" />Thời gian dừng: {dwellText(stop.dwellSeconds)}</p>
        {stop.narrationText && <p className="mt-4 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#f6f9fc] p-3 text-sm leading-6 text-[#475569]">{stop.narrationText}</p>}</>}
      <div className="mt-6 flex justify-end"><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => dialog.current?.close()}>Đóng</button></div>
    </dialog>
  </div>
}
