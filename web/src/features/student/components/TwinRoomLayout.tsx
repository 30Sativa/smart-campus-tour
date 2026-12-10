import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Minimize2, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Video } from 'lucide-react'
import type { TwinViewInset } from '../../digital-twin/view-inset'

/** The Twin as the page's main view, given how far the page's floating parts cover it. */
export type TwinRoomStage = (inset: TwinViewInset | null) => ReactNode

/** The phone sheet's heights: its head only, half the screen, or all of it under the header. */
type Sheet = 'peek' | 'half' | 'full'
const PHONE = '(max-width: 599px)'
/** On a phone the sheet is never taken as covering more than this share of the Twin: a full sheet does not push the view off. */
const SHEET_COVER_MAX = 0.6

const sameInset = (a: TwinViewInset | null, b: TwinViewInset) =>
  a !== null && a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left

/** Lets a panel's tabs open the panel again and size the phone sheet for what they show. */
export type TwinRoomPick = (home: boolean) => void

/**
 * ADR-0091 full-screen Twin around the Tour (owner update 09/12/2026): the waiting room's route preview and the end
 * screen's journey, once opened, fill the window the way the live page's Twin does. The header floats as a card along
 * the top, the panel floats on one side (on a phone it is a sheet along the bottom) and, in the waiting room, the robot
 * camera's place sits in a lens at the top left with the countdown. The Twin is told how far those cover it and centres
 * its view on the part left free.
 */
export function TwinRoomLayout({ stage, label, side = 'right', className, lens, now, tabs, tab, sheetStart = 'peek', children }: {
  stage: TwinRoomStage
  /** The panel's accessible name. */
  label: string
  /** Where the panel floats from a tablet up; the end screen keeps it on the left, where its text starts. */
  side?: 'left' | 'right'
  className?: string
  /** What shows in the camera lens before the live picture exists; absent leaves the lens out. */
  lens?: ReactNode
  /** Above the panel's content, under its tabs. */
  now?: ReactNode
  /** The panel's tabs, told how to open the panel again; absent means one panel with no rail fold. */
  tabs?: (onPick: TwinRoomPick) => ReactNode
  /** The open tab, for the panel's styles. */
  tab?: string
  /** How high the phone sheet opens. */
  sheetStart?: Sheet
  children: ReactNode
}) {
  const [inset, setInset] = useState<TwinViewInset | null>(null)
  const [lensFolded, setLensFolded] = useState(false)
  const [panelFolded, setPanelFolded] = useState(false)
  const [sheet, setSheet] = useState<Sheet>(sheetStart)
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const lensRef = useRef<HTMLElement>(null)

  const measure = useCallback(() => {
    const box = stageRef.current, root = rootRef.current
    if (!box || !root) return
    const area = box.getBoundingClientRect()
    if (area.width === 0 || area.height === 0) return
    const shown = (element: Element | null | undefined) => {
      const rect = element?.getBoundingClientRect()
      return rect && rect.width > 0 && rect.height > 0 ? rect : null
    }
    const phone = typeof window.matchMedia === 'function' && window.matchMedia(PHONE).matches
    const panelBox = shown(panelRef.current)
    // The header card grows with the offline banner: what floats under it follows (--head).
    const header = shown(root.closest('.st')?.querySelector('.st-header'))
    const headerBottom = header ? Math.max(0, header.bottom - area.top) : 0
    if (header) root.style.setProperty('--head', `${Math.round(headerBottom) + (phone ? 10 : 12)}px`)
    if (panelBox) root.style.setProperty('--sheet-h', `${Math.round(panelBox.height)}px`)
    let top = headerBottom, right = 0, bottom = 0, left = 0
    if (phone) {
      const lensBox = shown(lensRef.current)
      if (lensBox) top = Math.max(top, lensBox.bottom - area.top)
      // The stop chips ride just above the sheet, so the free part ends at their top.
      const chips = shown(root.querySelector('.st-vt__stops'))
      const floor = Math.min(panelBox?.top ?? area.bottom, chips?.top ?? area.bottom)
      bottom = Math.min(area.height * SHEET_COVER_MAX, area.bottom - floor)
    } else if (panelBox) {
      if (side === 'left') left = panelBox.right - area.left
      else right = area.right - panelBox.left
    }
    const round = (value: number) => Math.max(0, Math.round(value))
    const next = { top: round(top), right: round(right), bottom: round(bottom), left: round(left) }
    setInset(value => sameInset(value, next) ? value : next)
  }, [side])

  useLayoutEffect(() => { measure() }, [lensFolded, panelFolded, sheet, measure])
  useEffect(() => {
    const box = stageRef.current, root = rootRef.current
    if (!box || !root || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    if (panelRef.current) observer.observe(panelRef.current)
    const header = root.closest('.st')?.querySelector('.st-header')
    if (header) observer.observe(header)
    return () => observer.disconnect()
  }, [measure])

  // A phone opens the sheet: half for the first tab, all of it for a conversation or a list.
  const pick: TwinRoomPick = home => {
    setPanelFolded(false)
    setSheet(value => home ? (value === 'full' ? 'full' : 'half') : 'full')
  }
  // A tap on the handle moves between the sheet's resting height and the next one up.
  const restUp: Sheet = sheetStart === 'peek' ? 'half' : 'full'
  const open = sheet !== sheetStart
  const FoldIcon = side === 'left' ? (panelFolded ? PanelLeftOpen : PanelLeftClose) : (panelFolded ? PanelRightOpen : PanelRightClose)

  return (
    <div ref={rootRef} className={`st-tw st-tw--room${className ? ` ${className}` : ''}`} data-side={side} data-sheet={sheet}
      data-folded={lensFolded || undefined} data-panel={panelFolded ? 'rail' : undefined}>
      <div ref={stageRef} className="st-tw__stage">
        <div className="st-tw__main st-tw__twin">{stage(inset)}</div>
        {lens !== undefined && <>
          <section ref={lensRef} className="st-tw__lens st-tw__poster" aria-label="Camera robot">{lens}</section>
          {lensFolded
            ? <button type="button" className="st-tw__show" onClick={() => setLensFolded(false)}>
              <Video size={16} aria-hidden="true" />Hiện camera robot
            </button>
            : <div className="st-tw__lensbar">
              <span className="st-tw__lensname">Camera robot</span>
              <button type="button" className="st-icon-btn" aria-label="Thu nhỏ khung camera" title="Thu nhỏ khung camera" onClick={() => setLensFolded(true)}>
                <Minimize2 size={16} aria-hidden="true" />
              </button>
            </div>}
        </>}
      </div>

      <section ref={panelRef} className="st-tw__panel" aria-label={label} data-tab={tab}>
        <button type="button" className="st-tw__grab" aria-expanded={open}
          aria-label={open ? `Thu gọn ${label.toLowerCase()}` : `Mở ${label.toLowerCase()}`}
          onClick={() => setSheet(value => value === sheetStart ? restUp : sheetStart)}>
          <span aria-hidden="true" />
        </button>
        {tabs && <div className="st-tw__head">
          {tabs(pick)}
          <button type="button" className="st-icon-btn st-tw__fold" aria-expanded={!panelFolded}
            aria-label={panelFolded ? 'Mở rộng bảng bên' : 'Thu gọn bảng bên'} title={panelFolded ? 'Mở rộng bảng bên' : 'Thu gọn bảng bên'}
            onClick={() => setPanelFolded(value => !value)}>
            <FoldIcon size={18} aria-hidden="true" />
          </button>
        </div>}
        {now}
        {children}
      </section>
    </div>
  )
}
