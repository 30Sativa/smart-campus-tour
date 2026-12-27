import { Vote } from 'lucide-react'
import type { VersionedRoute } from './versioned-api'

export const VIEWER_VOTE_LABEL = 'Học sinh bình chọn đổi hướng'

/**
 * ADR-0065: a route whose next POI is voted by the students. The catalog shows it only on voting routes so they stand
 * out; the route page passes `showFixed` to also say when the order is fixed.
 */
export function ViewerVoteBadge({ route, showFixed = false }: { route: Pick<VersionedRoute, 'viewerChoosesNextStop'>; showFixed?: boolean }) {
  if (route.viewerChoosesNextStop) return <span title="POI đầu cố định, các POI sau do học sinh bầu chọn trong lúc tham quan."
    className="inline-flex items-center gap-1 rounded-full border border-[#bfdbfe] bg-[#eff6ff] px-2 py-px text-[11px] font-bold whitespace-nowrap text-[#1d4ed8]">
    <Vote size={12} aria-hidden="true" />{showFixed ? 'Cho phép bình chọn' : VIEWER_VOTE_LABEL}
  </span>
  return showFixed ? <span className="inline-flex rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-2 py-px text-[11px] font-bold whitespace-nowrap text-[#475569]">
    Không, đi theo thứ tự cố định
  </span> : null
}
