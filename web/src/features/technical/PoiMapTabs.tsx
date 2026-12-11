// Lucian UX/UI Prompt #416 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#416
import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import './poi-map-first.css'

export type PoiMapTab = { id: string; label: string; pending: number }

/**
 * One tab per map version that holds POIs, each with how many still wait for a check. The white thumb's leading
 * edge moves first and the trailing one catches up. Arrow keys, Home and End move between maps.
 */
export function PoiMapTabs({ tabs, value, onChange, label, panelId }: { tabs: PoiMapTab[]; value: string; onChange: (id: string) => void; label: string; panelId: string }) {
  const listRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLSpanElement>(null)
  const last = useRef<number | null>(null)
  const index = Math.max(0, tabs.findIndex(tab => tab.id === value))

  useLayoutEffect(() => {
    const list = listRef.current, thumb = thumbRef.current
    if (!list || !thumb) return
    const place = (animate: boolean) => {
      const tab = list.querySelectorAll<HTMLElement>('[role="tab"]')[index]
      if (!tab) return
      const forward = last.current == null || index >= last.current
      if (!animate) thumb.style.transition = 'none'
      thumb.style.setProperty('--tl', forward ? '.3s' : '.18s')
      thumb.style.setProperty('--tr', forward ? '.18s' : '.3s')
      thumb.style.setProperty('--l', `${tab.offsetLeft}px`)
      thumb.style.setProperty('--r', `${list.clientWidth - tab.offsetLeft - tab.offsetWidth}px`)
      if (!animate) { void thumb.offsetWidth; thumb.style.transition = '' }
    }
    place(last.current != null)
    last.current = index
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => place(false))
    observer.observe(list)
    return () => observer.disconnect()
  }, [index, tabs.length])

  const move = (event: KeyboardEvent) => {
    const n = tabs.length
    const to = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? n - 1 : null
    if (to === null || !n) return
    event.preventDefault()
    const next = (to + n) % n
    onChange(tabs[next].id)
    listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus({ preventScroll: true })
  }

  return (
    <div className="max-w-full min-w-0 overflow-x-auto [scrollbar-width:none]">
      <div ref={listRef} role="tablist" aria-label={label} onKeyDown={move} className="relative flex w-max min-w-full rounded-[13px] bg-[#eef2f6] p-1 shadow-[inset_0_0_0_1px_#e2e8f0]">
        <span ref={thumbRef} aria-hidden="true" className="poi-tabs-thumb absolute top-1 bottom-1 rounded-[10px] bg-white shadow-[0_0_0_1px_#e2e8f0,0_1px_2px_rgba(15,23,42,0.08)]" />
        {tabs.map((tab, i) => {
          const selected = i === index
          return (
            <button key={tab.id} id={`poi-map-tab-${tab.id}`} type="button" role="tab" aria-selected={selected} aria-controls={panelId} tabIndex={selected ? 0 : -1} onClick={() => onChange(tab.id)}
              className={`relative z-[1] inline-flex h-[34px] items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-semibold whitespace-nowrap transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${selected ? 'text-[#0f172a]' : 'text-[#5b6b7f] hover:text-[#0f172a]'}`}>
              {tab.label}
              {tab.pending > 0 && <><span aria-hidden="true" className="rounded-full bg-[#e3f0fa] px-1.5 text-[11.5px] leading-[18px] font-bold text-[#285c7d] tabular-nums">{tab.pending}</span><span className="sr-only">, {tab.pending} chờ kiểm chứng</span></>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
