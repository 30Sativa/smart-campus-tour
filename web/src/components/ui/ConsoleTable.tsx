import type { CSSProperties, ReactNode } from 'react'

/** Placeholder rows while a list loads: the page keeps its shape. */
export function SkeletonRows({ rows = 5, label = 'Đang tải' }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-2 p-4" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        // Same bone as the page and panel skeletons (Lucian #439), one sweep behind the row above.
        <div key={i} className="ui-bone h-12 rounded-xl" style={{ '--i': i } as CSSProperties} />
      ))}
    </div>
  )
}

/** Wraps a wide table: horizontal scroll on tablet, hidden below `md` where cards take over. */
export function TableFrame({ children, label, wide = false }: { children: ReactNode; label: string; wide?: boolean }) {
  return (
    <div className="hidden overflow-x-auto md:block">
      <table className={`w-full text-left text-sm ${wide ? 'min-w-[1040px]' : 'min-w-[860px]'}`} aria-label={label}>{children}</table>
    </div>
  )
}
