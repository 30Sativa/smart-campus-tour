import type { ReactNode } from 'react'
import { usePageReveal } from './console-motion'

/**
 * Frame of every admin page and Staff manage page: the operations page
 * frame, so both consoles share gutters and width. Its blocks settle in on the
 * first visit (`usePageReveal`).
 */
export function ConsolePage({ children }: { children: ReactNode }) {
  const contentRef = usePageReveal<HTMLDivElement>()
  return (
    <div className="min-h-full bg-transparent px-4 py-4 sm:px-6 lg:px-8 lg:py-6">
      <div ref={contentRef} className="mx-auto w-full max-w-[1440px]">
        {children}
      </div>
    </div>
  )
}
