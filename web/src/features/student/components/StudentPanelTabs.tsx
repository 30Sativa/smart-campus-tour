import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export interface StudentPanelTab<K extends string> {
  key: K
  label: string
  Icon: LucideIcon
  /** A mark on the tab, e.g. unread guide messages. */
  badge?: ReactNode
}

/**
 * The tab list of the side panel shared by the waiting room and the live Tour. The tabs run down the panel on a
 * desktop and along the bottom on a phone, so both arrow pairs move between them.
 */
export function StudentPanelTabs<K extends string>({ tabs, selected, onSelect, idBase, label }: {
  tabs: StudentPanelTab<K>[]
  selected: K
  onSelect: (key: K) => void
  idBase: string
  label: string
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const index = (tabs.findIndex((t) => t.key === selected) + step + tabs.length) % tabs.length
    onSelect(tabs[index].key)
    refs.current[index]?.focus()
  }
  return (
    <div className="st-e-tabs" role="tablist" aria-label={label} onKeyDown={onKey}
      style={{ ['--tab' as string]: Math.max(0, tabs.findIndex((t) => t.key === selected)), ['--tabs' as string]: tabs.length }}>
      <span className="st-e-tabs__ind" aria-hidden="true" />
      {tabs.map(({ key, label: text, Icon, badge }, index) => (
        <button
          key={key}
          ref={(el) => { refs.current[index] = el }}
          type="button"
          role="tab"
          id={`${idBase}-tab-${key}`}
          aria-controls={`${idBase}-panel-${key}`}
          aria-selected={selected === key}
          tabIndex={selected === key ? 0 : -1}
          onClick={() => onSelect(key)}
        >
          <Icon size={19} aria-hidden="true" />
          <span>{text}</span>
          {badge}
        </button>
      ))}
    </div>
  )
}
