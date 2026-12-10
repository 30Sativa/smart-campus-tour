// Lucian UX/UI Prompt #089 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#089
// Adapted for the 404 page: the address bar shows the address that was not found, the suggestions are
// the real public pages ranked by how close their address is, and choosing one retypes the address,
// rolls 404 to 200 and then opens the page. No undo, because the page changes right after.
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import './lucian-ux.css'
import { closestPages, type PageChoice } from './closest-pages'

const ARROW = 'M3 8h10M9 4l4 4-4 4'
const CHECK = 'M3.2 8.4l3 3L12.8 4.8'
const DIGITS = [0, 1, 2, 3, 4]
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

type Phase = 'lost' | 'fixing' | 'found'

export function NotFoundCompass({ pathname, pages }: { pathname: string; pages: PageChoice[] }) {
  const navigate = useNavigate()
  const root = useRef<HTMLDivElement>(null)
  const num = useRef<HTMLDivElement>(null)
  const compass = useRef<HTMLSpanElement>(null)
  const needle = useRef<SVGGElement>(null)
  const spin = useRef<() => void>(() => {})
  const aimAt = useRef<(el: Element) => void>(() => {})
  const timers = useRef<number[]>([])
  const [phase, setPhase] = useState<Phase>('lost')
  const [shown, setShown] = useState(pathname)
  const [chosen, setChosen] = useState<number | null>(null)
  const [swap, setSwap] = useState(false)
  const [text, setText] = useState({ title: 'Không tìm thấy trang', sub: 'Đường dẫn này không có hoặc đã đổi' })
  const matches = closestPages(pathname, pages)

  // The needle is a spring that points at the pointer (or the focused suggestion); it rests at north.
  useEffect(() => {
    const host = root.current, digits = num.current, cp = compass.current, nd = needle.current
    if (!host || !digits || !cp || !nd) return
    const rm = reducedMotion()
    let angle = 0, speed = 0, target = 0, raf = 0, last = 0
    const busy = () => host.classList.contains('fixing') || host.classList.contains('found')
    const step = (now: number) => {
      raf = 0
      const dt = Math.min(0.032, (now - last) / 1000); last = now
      if (rm) { angle = target; speed = 0 } else { speed += (220 * (target - angle) - 17 * speed) * dt; angle += speed * dt }
      nd.style.transform = `rotate(${angle.toFixed(2)}deg)`
      if (Math.abs(speed) > 0.05 || Math.abs(target - angle) > 0.05) raf = requestAnimationFrame(step)
    }
    const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step) } }
    const aim = (deg: number) => { target = angle + ((((deg - angle) % 360) + 540) % 360) - 180; kick() }
    const toward = (x: number, y: number) => {
      const r = cp.getBoundingClientRect(), dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2)
      aim(Math.atan2(dx, -dy) * 180 / Math.PI)
      digits.style.setProperty('--r', Math.max(-1, Math.min(1, dx / (host.getBoundingClientRect().width / 2))).toFixed(3))
    }
    const rest = () => { host.classList.remove('trk'); digits.style.setProperty('--r', '0'); aim(0) }
    aimAt.current = el => {
      if (busy()) return
      host.classList.add('trk')
      const r = el.getBoundingClientRect()
      toward(r.left + r.width / 2, r.top + r.height / 2)
    }
    spin.current = () => {
      host.classList.remove('trk')
      digits.style.setProperty('--r', '0')
      target = angle - (((angle % 360) + 360) % 360) + 720
      kick()
    }
    const move = (e: PointerEvent) => { if (busy()) return; host.classList.add('trk'); toward(e.clientX, e.clientY) }
    const leave = () => { if (!host.contains(document.activeElement)) rest() }
    const blur = (e: FocusEvent) => { if (!host.contains(e.relatedTarget as Node | null) && !host.matches(':hover')) rest() }
    host.addEventListener('pointermove', move)
    host.addEventListener('pointerleave', leave)
    host.addEventListener('focusout', blur)
    return () => {
      cancelAnimationFrame(raf)
      host.removeEventListener('pointermove', move)
      host.removeEventListener('pointerleave', leave)
      host.removeEventListener('focusout', blur)
    }
  }, [])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)) }

  const go = (event: MouseEvent<HTMLAnchorElement>, index: number) => {
    // A new tab or window keeps the browser's own behaviour.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (phase !== 'lost') return
    const rm = reducedMotion()
    const page = matches[index]
    setChosen(index)
    setPhase('fixing')
    let k = pathname.length
    const del = () => {
      if (k > 1) { k -= 1; setShown(pathname.slice(0, k)); later(del, rm ? 0 : 34); return }
      let j = 1
      const type = () => {
        j += 1
        setShown(page.path.slice(0, j))
        if (j < page.path.length) { later(type, rm ? 0 : 55); return }
        setPhase('found')
        spin.current()
        setSwap(true)
        later(() => { setText({ title: 'Đã tìm thấy', sub: `Đang mở ${page.label}` }); setSwap(false) }, rm ? 0 : 250)
        later(() => navigate(page.path), rm ? 300 : 1100)
      }
      type()
    }
    del()
  }

  const found = phase === 'found'
  const cls = ['ux u089', phase === 'fixing' && 'fixing', found && 'found', swap && 'swap'].filter(Boolean).join(' ')

  return <div ref={root} className={cls}>
    <div className="u089-url">
      <svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.6" /><path d="M1.6 7h10.8M7 1.4c1.8 1.6 1.8 9.6 0 11.2M7 1.4c-1.8 1.6-1.8 9.6 0 11.2" /></svg>
      <span>{window.location.host}<b>{shown}</b></span>
    </div>
    <div ref={num} className="u089-num" role="img" aria-label={found ? '200 OK' : 'Lỗi 404'}>
      <span className="u089-d" aria-hidden="true"><span className="u089-col" style={{ '--v': found ? 2 : 4 } as CSSProperties}>{DIGITS.map(d => <span key={d}>{d}</span>)}</span></span>
      <span ref={compass} className="u089-cp" aria-hidden="true">
        <svg viewBox="0 0 72 72">
          <circle className="u089-ring" cx="36" cy="36" r="30.5" />
          <path className="u089-tk" d="M36 14v3M36 55v3M14 36h3M55 36h3" />
          <g className="u089-wob"><g ref={needle} className="u089-nd"><path className="u089-north" d="M36 15.5l5.5 20.5h-11z" /><path className="u089-south" d="M36 56.5l-5.5-20.5h11z" /></g></g>
          <circle className="u089-hub" cx="36" cy="36" r="3.4" />
        </svg>
      </span>
      <span className="u089-d" aria-hidden="true"><span className="u089-col" style={{ '--v': found ? 0 : 4 } as CSSProperties}>{DIGITS.map(d => <span key={d}>{d}</span>)}</span></span>
    </div>
    <h1 className="u089-t">{text.title}</h1>
    <p className="u089-s" aria-live="polite">{text.sub}</p>
    <div className="u089-lab"><span>Trang gần giống nhất</span></div>
    <ul className="u089-sug">
      {matches.map((page, index) => {
        const on = chosen === index
        return <li key={page.path}>
          <Link to={page.path} className={on ? 'u089-row on' : 'u089-row'} onClick={event => go(event, index)} onFocus={event => aimAt.current(event.currentTarget)}
            aria-disabled={phase !== 'lost' && chosen !== index ? true : undefined} tabIndex={phase !== 'lost' && chosen !== index ? -1 : undefined}
            aria-label={`Mở ${page.label} (${page.path}), giống ${Math.round(page.score * 100)}%`}>
            <code>{page.path}</code><small>{page.label}</small>
            <span className="u089-m" aria-hidden="true"><i style={{ '--m': Math.max(0, page.score) } as CSSProperties} /></span>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d={on && found ? CHECK : ARROW} /></svg>
          </Link>
        </li>
      })}
    </ul>
  </div>
}
