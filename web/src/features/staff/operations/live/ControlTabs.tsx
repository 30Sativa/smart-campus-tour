import type { LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { PanelHead, panelClass } from '../../../../components/ui/ConsolePrimitives'

export type ControlTab = {
  id: string
  label: string
  icon: LucideIcon
  content: ReactNode
  /** Needs the Operator now (an open ballot): the tab is marked, and the card turns to it when this becomes true. */
  urgent?: boolean
  /** How many items the tab holds (talk messages): the tab shows how many arrived since it was last shown. */
  count?: number
  /**
   * A warning the tab's content shows now (the map: the robot's position is lost), said in a few words. The tab is
   * marked until it is shown with this warning; a warning that clears and comes back is new again.
   */
  alert?: string | null
}

/**
 * The side card of the live console: the Viewers' vote, the camera head, the
 * map and the talk share one card with a switch, so the column stays as short
 * as the camera beside it. Every panel stays mounted (a hidden one keeps its
 * polling and state). The card opens on the first tab and turns to an urgent one
 * when it becomes urgent, so the Operator never misses a ballot while turning
 * the head; otherwise the Operator's pick stays. A tab not shown carries a small
 * sign for what it holds unseen (an open ballot, a warning, new messages); one
 * tab is a plain panel.
 */
export function ControlTabs({ label, tabs }: { label: string; tabs: ControlTab[] }) {
  const [picked, setPicked] = useState(tabs[0]?.id)
  const current = tabs.find(item => item.id === picked) ?? tabs[0]

  const urgentIds = tabs.filter(item => item.urgent).map(item => item.id).join(' ')
  const wasUrgent = useRef(urgentIds)
  useEffect(() => {
    const before = wasUrgent.current.split(' ')
    const raised = urgentIds.split(' ').find(id => id && !before.includes(id))
    if (raised) setPicked(raised)
    wasUrgent.current = urgentIds
  }, [urgentIds])

  // What the shown tab holds counts as seen (adjusted while rendering, React's pattern for state derived from props).
  const [seen, setSeen] = useState<Record<string, number>>({})
  if (current?.count !== undefined && seen[current.id] !== current.count) setSeen({ ...seen, [current.id]: current.count })
  // A warning stays seen while it lasts; one that cleared is forgotten, so its return is marked again.
  const [seenAlerts, setSeenAlerts] = useState<Record<string, string>>({})
  const alertsSeen = Object.fromEntries(tabs.flatMap(item =>
    item.alert && (item === current || seenAlerts[item.id] === item.alert) ? [[item.id, item.alert]] : []))
  if (JSON.stringify(alertsSeen) !== JSON.stringify(seenAlerts)) setSeenAlerts(alertsSeen)

  const base = useId()
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({})
  if (!current) return null
  if (tabs.length === 1) return <div className={panelClass}><PanelHead title={current.label} />{current.content}</div>

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const index = tabs.indexOf(current)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length
    setPicked(tabs[next].id)
    buttons.current[tabs[next].id]?.focus()
  }

  const urgentNow = tabs.some(item => item.urgent)
  return (
    <div className={`${panelClass} ${urgentNow ? 'border-[#93c5fd] ring-2 ring-[#dbeafe]' : ''}`} data-testid="control-tabs">
      <div className="@container border-b border-[#eef1f4] p-2">
        <div role="tablist" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-[#f1f5f9] p-1" onKeyDown={onKey}>
          {tabs.map(item => {
            const selected = item === current
            const Icon = item.icon
            const unseen = Math.max(0, (item.count ?? 0) - (seen[item.id] ?? 0))
            const mark: Mark | null = selected ? null : item.urgent ? { kind: 'urgent', text: 'đang mở' }
              : item.alert && seenAlerts[item.id] !== item.alert ? { kind: 'alert', text: `cảnh báo: ${item.alert}` }
                : unseen > 0 ? { kind: 'count', text: `có ${unseen} tin mới`, figure: unseen > 9 ? '9+' : String(unseen) } : null
            return (
              <button key={item.id} ref={node => { buttons.current[item.id] = node }} type="button" role="tab"
                id={`${base}-tab-${item.id}`} aria-selected={selected} aria-controls={`${base}-panel-${item.id}`} tabIndex={selected ? 0 : -1}
                onClick={() => setPicked(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-md px-1.5 py-1.5 text-center text-[12px] leading-tight font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${rowAt(tabs.length)} ${selected ? 'bg-white text-[#0f172a] shadow-sm' : 'text-[#64748b] hover:text-[#0f172a]'}`}>
                <Icon size={15} aria-hidden="true" className="shrink-0" />
                {item.label}
                {mark && <MarkBadge mark={mark} />}
              </button>
            )
          })}
        </div>
      </div>
      {tabs.map(item => (
        <div key={item.id} role="tabpanel" id={`${base}-panel-${item.id}`} aria-labelledby={`${base}-tab-${item.id}`} hidden={item !== current}>
          {item.content}
        </div>
      ))}
    </div>
  )
}

/**
 * A tab puts its icon beside its label once the switch is wide enough for every label on one line (about 7rem a tab);
 * narrower, as with four tabs in the side column or on a phone, the icon sits above a label that may wrap.
 */
function rowAt(count: number) {
  return count <= 2 ? '@[14rem]:flex-row @[14rem]:gap-1.5 @[14rem]:px-2 @[14rem]:py-2 @[14rem]:text-[13px] @[14rem]:whitespace-nowrap'
    : count === 3 ? '@[21rem]:flex-row @[21rem]:gap-1.5 @[21rem]:px-2 @[21rem]:py-2 @[21rem]:text-[13px] @[21rem]:whitespace-nowrap'
      : '@[29rem]:flex-row @[29rem]:gap-1.5 @[29rem]:px-2 @[29rem]:py-2 @[29rem]:text-[13px] @[29rem]:whitespace-nowrap'
}

type Mark = { kind: 'urgent' | 'alert' | 'count'; text: string; figure?: string }

/**
 * The small sign on a tab that holds something the Operator has not seen: a dot for an open ballot, a "!" for a
 * warning, the number of new messages. Each says what it is in words for a screen reader (and on hover), never by
 * colour alone.
 */
function MarkBadge({ mark }: { mark: Mark }) {
  const shape = mark.kind === 'urgent' ? 'top-1.5 right-2 h-2 w-2 bg-[#2563eb]'
    : `-top-1 -right-1 grid h-[18px] min-w-[18px] place-items-center px-1 text-[10.5px] leading-none font-bold text-white ring-2 ring-[#f1f5f9] ${mark.kind === 'alert' ? 'bg-[#b45309]' : 'bg-[#2563eb]'}`
  return <>
    <span className={`absolute rounded-full ${shape}`} aria-hidden="true" title={mark.text}>{mark.kind === 'alert' ? '!' : mark.figure}</span>
    {' '}<span className="sr-only">({mark.text})</span>
  </>
}
