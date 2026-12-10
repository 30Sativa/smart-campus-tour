import { useEffect, useRef, useState } from 'react'
import { useFrontPageEntry } from './use-page-title'

/**
 * Tells a screen reader which page it landed on after in-app navigation, since a
 * client-side route change neither reloads the page nor moves focus. Speaks only
 * when a newly mounted page sets its title, never for the first page of the visit
 * or when a page underneath comes back into front. Mounted once at the app root.
 */
export function RouteAnnouncer() {
  const front = useFrontPageEntry()
  const [message, setMessage] = useState('')
  const seen = useRef<number | null>(null)
  useEffect(() => {
    if (!front) return
    if (seen.current === null) {
      seen.current = front.seq
      return
    }
    if (front.seq <= seen.current) return
    seen.current = front.seq
    setMessage(`Đã mở trang ${front.title}`)
  }, [front])
  return (
    <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </p>
  )
}
