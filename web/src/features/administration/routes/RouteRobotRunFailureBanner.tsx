import { CircleAlert } from 'lucide-react'
import { campusShortStamp } from '../tours/tour-calendar'
import type { RouteRobotRunFailedPoint, VersionedRoute } from './versioned-api'

const meters = (value: number | null) => (value == null ? '-' : value.toFixed(2).replace('.', ','))

/** How the robot missed the point, in Staff words. */
export function robotRunFailedPointText(point: Pick<RouteRobotRunFailedPoint, 'reason' | 'offsetM'>) {
  return point.reason === 'DEVIATED' ? `dừng lệch ${meters(point.offsetM)} m` : 'robot không tới được'
}

/** The failed points of the revision's latest robot run, in route order; empty when the run passed or there is none. */
export function robotRunFailedPoints(route: Pick<VersionedRoute, 'latestRobotRunFailure' | 'verificationStatus'>) {
  if (route.verificationStatus === 'PASS') return []
  return [...(route.latestRobotRunFailure?.failedPoints ?? [])].sort((a, b) => a.legIndex - b.legIndex)
}

/**
 * 18/12/2026: the robot test run drove the whole route but missed these points. The POIs keep their own verification;
 * Staff check the point's position or the path, fix the route and submit it again.
 */
export function RouteRobotRunFailureBanner({ route, nextStep }: { route: VersionedRoute; nextStep?: string }) {
  const points = robotRunFailedPoints(route)
  const run = route.latestRobotRunFailure
  if (!run || points.length === 0) return null
  const robot = run.robotDisplayName || run.robotCode
  return <section aria-label="Điểm lỗi khi chạy thử robot" className="rounded-[15px] border border-[#f1c9c3] bg-[#fbeeec] px-5 py-3.5 text-sm text-[#7f2f27]">
    <div className="space-y-1">
      <p className="flex items-center gap-2 font-semibold"><CircleAlert size={16} aria-hidden="true" className="shrink-0" />
        Chạy thử robot chưa đạt · {points.length} điểm lỗi</p>
      <ul aria-label="Điểm lỗi" className="ml-5 list-disc">{points.map(point =>
        <li key={point.legIndex}><span className="font-semibold">{point.poiName}</span>: {robotRunFailedPointText(point)}, đi từ {point.fromPoiName}</li>)}
      </ul>
      <p className="text-xs text-[#a4473d]">Robot {robot}{run.finishedAt && ` · xong lúc ${campusShortStamp(run.finishedAt)}`} · POI vẫn giữ kết quả kiểm tra POI đạt.</p>
      {nextStep && <p className="font-medium">{nextStep}</p>}
    </div>
  </section>
}
