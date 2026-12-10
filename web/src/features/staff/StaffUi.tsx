import type { ReactNode } from 'react'
import { CircleAlert, TriangleAlert } from 'lucide-react'
import { ApiError } from '../../api/client'
import { dotClass, toneClass, type StatusTone } from '../../components/ui/status-tone'
import { statusInfo } from './status'
import { LoadErrorPanel, panelClass } from '../../components/ui/ConsolePrimitives'
import { usePageReveal } from '../../components/ui/console-motion'

/** A failed operations load, worded by why it failed: retrying cannot help a 401 or 403. */
export function ErrorPanel({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const status = error instanceof ApiError ? error.status : undefined
  if (status === 403) return <LoadErrorPanel title="Tài khoản hiện tại không có quyền xem dữ liệu này." description={null} />
  if (status === 401) return <LoadErrorPanel title="Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." description={null} />
  return <LoadErrorPanel title="Không tải được dữ liệu vận hành." onRetry={onRetry} />
}

export function EmptyPanel({ children }: { children: ReactNode }) {
  return (
    <div className={`${panelClass} flex min-h-44 items-center justify-center p-8 text-center text-sm font-medium text-[#64748b]`}>
      {children}
    </div>
  )
}

/**
 * A Staff page's frame. The first time a page opens in this tab its blocks
 * settle in reading order (a return visit only fades); data that arrives later
 * does not replay it.
 */
export function StaffPage({
  children,
  wide = false,
  className = '',
}: {
  children: ReactNode
  wide?: boolean
  className?: string
}) {
  const contentRef = usePageReveal<HTMLDivElement>()
  return (
    <div className={`min-h-full bg-transparent px-4 py-4 sm:px-6 lg:px-8 lg:py-6 ${className}`}>
      <div
        ref={contentRef}
        className={`mx-auto w-full ${
          wide ? 'max-w-[1600px]' : 'max-w-[1440px]'
        }`}
      >
        {children}
      </div>
    </div>
  )
}

export function LiveDot({ tone = 'ok', pulse = true }: { tone?: StatusTone; pulse?: boolean }) {
  return (
    <span className="relative inline-flex size-2 shrink-0" aria-hidden="true">
      {pulse && tone !== 'danger' && (
        <span
          className={`absolute inline-flex size-full animate-ping rounded-full opacity-40 [animation-duration:2.4s] motion-reduce:hidden ${dotClass[tone]}`}
        />
      )}
      <span className={`relative inline-flex size-2 rounded-full ${dotClass[tone]}`} />
    </span>
  )
}

export function StatusBadge({
  value,
  className = '',
  size = 'sm',
  live = false,
}: {
  value?: string | null
  className?: string
  size?: 'sm' | 'md'
  live?: boolean
}) {
  const { label, tone } = statusInfo(value)
  const Icon = tone === 'danger' ? CircleAlert : tone === 'warn' ? TriangleAlert : null
  const md = size === 'md'
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-bold whitespace-nowrap transition-colors duration-200 ${
        md ? 'px-3 py-1 text-[13px]' : 'px-2.5 py-0.5 text-[11px]'
      } ${toneClass[tone]} ${className}`}
    >
      {Icon ? <Icon size={md ? 14 : 12} aria-hidden="true" /> : live ? <LiveDot tone={tone} /> : null}
      {label}
    </span>
  )
}
