// Lucian UX/UI Prompt #032 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#032
/**
 * The dashed outline of a drop target, drawn inside its own box so it marches
 * without moving anything around it. Give the box `relative`. The drop state it
 * reads comes from `useFileDrop` in `file-drop.ts`.
 */
export function DropOutline({ over, radius = 12, idle = 'stroke-[#cbd5e1]' }: {
  over: boolean
  /** Match the box's corner radius in pixels. */
  radius?: number
  /** The stroke while nothing is over it; an error or warning tone goes here. */
  idle?: string
}) {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-px size-[calc(100%-2px)] overflow-visible">
      <rect width="100%" height="100%" rx={radius} strokeDasharray="8 7"
        className={`fill-none stroke-2 transition-[stroke] duration-200 motion-reduce:transition-none ${over ? 'ui-dash-march stroke-[#2563eb]' : idle}`} />
    </svg>
  )
}
