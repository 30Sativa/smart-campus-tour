import type { PoiCheckRunView, PoiRevisionCheckRunsView } from './api/poi-checks'

export const POI_CHECK_STEPS = ['Robot sẵn sàng', 'Chạy tới điểm', 'Xác nhận camera', 'Đã ghi kết quả'] as const

/** Where one POI's robot check stands: the step in progress, whether every step is done, and whether it stopped on a problem. */
export type PoiCheckProgress = { current: number; complete: boolean; bad: boolean }

/** Reads the newest run the server returned; the steps only show it, the check panel below does the work. */
export function poiCheckProgress(data: Pick<PoiRevisionCheckRunsView, 'canStart' | 'runs'> | undefined): PoiCheckProgress {
  const latest: PoiCheckRunView | undefined = [...(data?.runs ?? [])].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0]
  if (!latest || latest.status === 'Cancelled') return { current: 0, complete: false, bad: Boolean(data && !data.canStart) }
  if (latest.result) return { current: 3, complete: latest.result === 'PASS', bad: latest.result === 'FAIL' }
  if (latest.status === 'Arrived') return { current: 2, complete: false, bad: false }
  if (latest.status === 'Queued' || latest.status === 'Running') return { current: 1, complete: false, bad: false }
  return { current: 1, complete: false, bad: true }
}

/** A run still in progress: queued, driving, or arrived and waiting for the on-site photo. */
export const isRunActive = (run: PoiCheckRunView) =>
  run.status === 'Queued' || run.status === 'Running' || (run.status === 'Arrived' && run.result === null)
