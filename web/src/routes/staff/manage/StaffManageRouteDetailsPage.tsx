import { useState } from 'react'
import { Info, TriangleAlert } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LoadErrorPanel, PageHeader, panelClass } from '../../../components/ui/ConsolePrimitives'
import { buttonClass } from '../../../components/ui/ui-classes'
import { Notice } from '../../../components/ui/Notice'
import { routeDeleteBlockedText, RERUN_NEEDED, RESULT_KEPT, expectedDurationText, failedCheckNames, historyResultSource, legCoverageText, missingLegsText, passedAt, revisionLabel, routeAvailabilityError, saveResultText, scheduleFitLabel, staffRouteStatus } from '../../../features/administration/routes/route-messages'
import { RouteFailBanner } from '../../../features/administration/routes/RouteFailBanner'
import { RouteRobotRunFailureBanner } from '../../../features/administration/routes/RouteRobotRunFailureBanner'
import { robotRunFailedPoints } from '../../../features/administration/routes/route-robot-run-failure'
import { campusShortDate, campusShortStamp } from '../../../components/ui/campus-time'
import { ScheduleFitBadge } from '../../../features/administration/routes/ScheduleFitBadge'
import { ViewerVoteBadge } from '../../../features/administration/routes/ViewerVoteBadge'
import { ShiftLengthWarning } from '../../../features/administration/routes/ShiftLengthWarning'
import { formatMinutesSeconds } from '../../../components/ui/date-time'
import { versionedRoutesApi, type VersionedRoute } from '../../../features/administration/routes/versioned-api'
import { DeactivateRouteDialog } from '../../../features/administration/routes/DeactivateRouteDialog'
import { RouteMap } from '../../../features/administration/routes/RouteMap'
import { RouteTwinButton } from '../../../features/administration/routes/RouteTwinDialog'
import { RouteStopNarrationList } from '../../../features/administration/routes/RouteStopNarrationList'
import { UpdateRouteMapButton } from '../../../features/administration/routes/UpdateRouteMapButton'
import { NewerPoiRevisionNotice } from '../../../features/administration/routes/NewerPoiRevisionNotice'
import { RetiredPoiBadge } from '../../../features/administration/routes/RetiredPoiBadge'
import { tourKeys } from '../../../features/administration/tours/hooks'
import { mapAreaName } from '../../../features/administration/map-labels'
import { useMapVersions } from '../../../features/technical/technical-hooks'
import { ApiError } from '../../../api/client'
import { notify } from '../../../components/ui/toast-store'
import { ConfirmationDialog } from '../../../components/ui/ConfirmationDialog'
import { errorText } from '../../../api/error-text'
import { ConsolePage } from '../../../components/ui/ConsolePage'
import { SkeletonRows } from '../../../components/ui/ConsoleTable'

function submitMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Không gửi được tuyến. Kiểm tra kết nối rồi thử lại.'
  if (error.status === 400) return 'Tuyến chưa hợp lệ hoặc còn thiếu điều kiện để gửi chạy thử.'
  if (error.status === 409 && error.body.includes('TECHNICAL_CHECK_')) return 'Bản đồ của tuyến không còn kiểm tra kỹ thuật đạt nên chưa gửi được. Nhờ Kỹ thuật kiểm tra lại bản đồ rồi thử lại.'
  if (error.status === 409) return 'Tuyến hoặc dữ liệu nguồn đã thay đổi. Tải lại và xem nội dung mới trước khi gửi lại.'
  if (error.status >= 500) return 'Máy chủ chưa xử lý được yêu cầu. Chưa xác nhận tuyến đã được gửi.'
  return 'Không gửi được tuyến. Kiểm tra quyền và dữ liệu rồi thử lại.'
}

/** A3: a FAIL is fixed by editing the path, or, when the robot was at fault, by Technical recording a new run on this save. */
const FAIL_NEXT_STEPS = [
  'Lỗi do đường đi (điểm dừng, thứ tự, điểm bắt đầu): bấm Sửa tuyến ở đầu trang rồi gửi chạy thử lại.',
  'Lỗi do robot: không cần sửa tuyến. Kỹ thuật sửa robot rồi ghi lần chạy mới trên bản này.',
]

const ROBOT_RUN_NEXT_STEP = 'Kiểm tra lại vị trí các POI này hoặc đường đi tới chúng, bấm Sửa tuyến ở đầu trang rồi gửi chạy thử lại.'

type RouteNotice = { tone: 'info' | 'warn' | 'ok'; text: string; createTour?: boolean; reopen?: boolean; resubmit?: boolean }

/**
 * The one thing this revision waits for, and who does it, in the order Tour create checks it
 * (ADR-0037 availability, ADR-0034 effective PASS, docs/lich-tour-theo-ca.md §4 estimated length). Guidance only:
 * create still checks the map, robot and slot. `durationStatus` is not used, because the server
 * always reports it as incomplete and it no longer decides scheduling.
 */
function routeNotice(route: VersionedRoute, hasUnverifiedPoi: boolean): RouteNotice | null {
  if (!route.isActive) return { tone: 'warn', text: 'Tuyến đang ngừng sử dụng nên chưa tạo được Tour mới. Mở lại tuyến để dùng.', reopen: true }
  if (!route.isSubmitted) return hasUnverifiedPoi
    ? { tone: 'warn', text: 'Chưa gửi chạy thử được vì có POI không còn kết quả đạt. Staff sửa tuyến để chỉ dùng các POI đã đạt.' }
    : { tone: 'info', text: 'Bản này chưa gửi chạy thử. Staff kiểm tra lại các điểm dừng rồi bấm Gửi chạy thử để Kỹ thuật chạy thử.' }
  // ADR-0102: Technical returned it with a reason; Staff save a new revision and submit it.
  if (route.verificationStatus === 'RETURNED') return { tone: 'warn', resubmit: true,
    text: `Bị trả lại${route.returnedBy?.name ? ` bởi ${route.returnedBy.name}` : ''}${route.returnedBy?.at ? ` lúc ${campusShortStamp(route.returnedBy.at)}` : ''}. Lý do: ${route.returnReason ?? 'không ghi'}. Sửa tuyến rồi gửi chạy thử lại.` }
  // The fail banner says why and what to do.
  if (route.verificationStatus === 'FAIL') return null
  if (route.verificationStatus === 'LEGS_INCOMPLETE') return { tone: 'warn', text: 'Chạy thử chưa đi đủ các chặng nên chưa tạo được Tour. Kỹ thuật cần chạy thêm theo thứ tự khác để đi các chặng còn thiếu.' }
  if (route.verificationStatus !== 'PASS') return { tone: 'info', text: 'Đã gửi chạy thử. Đang chờ Kỹ thuật chạy thử toàn tuyến trên robot và ghi kết quả.' }
  if (route.scheduleFit === 'TOO_LONG_FOR_SHIFT') return { tone: 'warn', text: `Chưa tạo được Tour: ${scheduleFitLabel(route)!.detail} Staff sửa tuyến cho ngắn hơn rồi gửi chạy thử lại.` }
  return { tone: 'ok', text: 'Dùng được để tạo Tour. Khi tạo, hệ thống còn kiểm tra bản đồ, robot và ca.', createTour: true }
}

const formatDuration = formatMinutesSeconds

/**
 * The one line under the title: the route's state, with the day of the run that passed it. A passed current revision
 * with a retired POI says it takes no new Tour (ADR-0062), so the line never reads as usable.
 */
function statusLine(route: VersionedRoute, retiredPoi: boolean) {
  const { label } = staffRouteStatus(route)
  if (retiredPoi && label === 'Đã chạy thử đạt') return `${label} · chưa tạo được Tour mới (có POI ngưng dùng)`
  const passed = label === 'Đã chạy thử đạt' ? passedAt(route) : undefined
  return passed ? `${label} ngày ${campusShortDate(passed)}` : label
}

export default function StaffManageRouteDetailsPage() {
  const { routeId } = useParams()
  const [searchParams] = useSearchParams()
  const revisionId = searchParams.get('revisionId') ?? undefined
  const client = useQueryClient()
  const route = useQuery({ queryKey: ['versioned-routes', routeId, revisionId], queryFn: () => versionedRoutesApi.get(routeId!, revisionId), enabled: Boolean(routeId) })
  const value = route.data
  const submitMutation = useMutation({ mutationFn: versionedRoutesApi.submit,
    onSuccess: (result, submitted) => {
      notify({ title: `Đã gửi chạy thử tuyến “${submitted.name}”`, detail: saveResultText(result) })
      return client.invalidateQueries({ queryKey: ['versioned-routes'], refetchType: 'all' })
    } })
  const maps = useMapVersions()
  const [deactivating, setDeactivating] = useState<VersionedRoute | null>(null)
  const [deleting, setDeleting] = useState<VersionedRoute | null>(null)
  const navigate = useNavigate()
  const removal = useMutation({
    mutationFn: (target: VersionedRoute) => versionedRoutesApi.remove(target.routeId),
    onSuccess: async (_result, target) => {
      setDeleting(null)
      notify({ title: `Đã xóa tuyến ${target.name}.` })
      client.removeQueries({ queryKey: ['versioned-routes', target.routeId] })
      await client.invalidateQueries({ queryKey: ['versioned-routes'], refetchType: 'all' })
      void navigate('/staff/manage/routes')
    },
  })
  const availability = useMutation({
    // A retry after a lost reply reuses this id, so the server does not count it twice.
    mutationFn: ({ target, requestId, open }: { target: VersionedRoute; requestId: string; open: boolean }) => versionedRoutesApi.setAvailability(target, requestId, open),
    onSuccess: async (result, { target }) => {
      setDeactivating(null)
      notify({ title: result.isActive ? `Đã mở lại tuyến ${target.name}.` : `Đã ngừng sử dụng tuyến ${target.name}.`,
        detail: !result.isActive && result.scheduledTours.length ? `${result.scheduledTours.length} Tour đã lên lịch vẫn giữ tuyến này.` : undefined })
      await Promise.all([client.invalidateQueries({ queryKey: ['versioned-routes'], refetchType: 'all' }), client.invalidateQueries({ queryKey: tourKeys.all })])
    },
  })
  if (route.isPending) return <ConsolePage><SkeletonRows rows={5} label="Đang tải tuyến" /></ConsolePage>
  if (route.error || !value) return <ConsolePage><LoadErrorPanel title="Không tải được tuyến." onRetry={() => void route.refetch()} /></ConsolePage>
  const latestRevisionNumber = Math.max(...value.revisionHistory.map(revision => revision.revisionNumber), value.revisionNumber)
  const isCurrentRevision = value.revisionNumber === latestRevisionNumber && value.revisionHistory.some(revision => revision.revisionId === value.revisionId && revision.revisionNumber === latestRevisionNumber)
  const hasUnverifiedPoi = value.eligibilityIssues.some(issue => issue.startsWith('POI_VERIFICATION_REQUIRED:'))
  const retiredPoi = isCurrentRevision && Boolean(value.retiredPoiNames?.length)
  // The amber retired-POI warning replaces "Dùng được để tạo Tour": create refuses this revision (ROUTE_HAS_RETIRED_POI).
  const nextStep = isCurrentRevision ? routeNotice(value, hasUnverifiedPoi) : null
  const notice = retiredPoi && nextStep?.createTour ? null : nextStep
  const area = mapAreaName(maps.data, { mapVersionId: value.mapVersionId })
  const start = { x: value.startX, y: value.startY }
  const end = value.endMode === 'POSE' && value.endX != null && value.endY != null ? { x: value.endX, y: value.endY } : null
  const canSubmit = isCurrentRevision && !value.isSubmitted && !hasUnverifiedPoi && !submitMutation.isPending
  const reload = async () => { submitMutation.reset(); await route.refetch() }
  const status = staffRouteStatus(value)
  return <ConsolePage>
    <PageHeader eyebrow="Nội dung tham quan" back={{ to: '/staff/manage/routes', label: 'Danh mục tuyến' }} title={value.name} description={statusLine(value, retiredPoi)} action={<>
      <Link className={buttonClass('secondary')} to={`/staff/manage/routes/${value.routeId}/edit`}>Sửa tuyến</Link>
      {!value.isSubmitted && isCurrentRevision && <button className={buttonClass('primary')} disabled={!canSubmit} onClick={() => void submitMutation.mutateAsync(value).catch(() => undefined)}>{submitMutation.isPending ? 'Đang gửi…' : 'Gửi chạy thử'}</button>}
    </>} />
    <section className={`${panelClass} mb-4 min-w-0 p-4`} aria-label="Thông tin cập nhật tuyến">
      <div className="flex items-start gap-3">
        <Info size={18} className="mt-0.5 shrink-0 text-[#2d719e]" aria-hidden="true" />
        <div className="min-w-0 text-[13px] leading-5">
          <p className="font-medium text-[#334155]">Lưu sẽ tạo bản mới; Tour đã tạo vẫn dùng bản cũ.</p>
          <details className="mt-2 text-[#64748b]">
            <summary className="cursor-pointer font-medium text-[#2d719e] focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2">Khi nào phải chạy thử lại?</summary>
            <div className="mt-2 space-y-2 text-[#475569]"><p><b>{RERUN_NEEDED.lead}</b>{RERUN_NEEDED.rest}</p><p><b>{RESULT_KEPT.lead}</b>{RESULT_KEPT.rest}</p></div>
          </details>
        </div>
      </div>
      {isCurrentRevision && <div className="mt-4 border-t border-[#f1f5f9] pt-4"><UpdateRouteMapButton route={value} /></div>}
    </section>
    <div className="mb-4 space-y-2">
      {!isCurrentRevision && (
        <Notice tone="warn">
          Đang xem phiên bản {value.revisionNumber} (cũ) ·{' '}
          <Link to={`/staff/manage/routes/${value.routeId}`} className="font-semibold text-[#1d4ed8] underline underline-offset-2 hover:text-[#1e40af]">
            Mở phiên bản mới nhất
          </Link>
        </Notice>
      )}
      {/* One "Sửa tuyến" button, in the header: the banner and the notice below only say what to do. */}
      <RouteFailBanner route={value} nextStep={isCurrentRevision ? FAIL_NEXT_STEPS : undefined} />
      <RouteRobotRunFailureBanner route={value} nextStep={isCurrentRevision ? ROBOT_RUN_NEXT_STEP : undefined} />
      {isCurrentRevision && <NewerPoiRevisionNotice route={value} />}
      {retiredPoi && <Notice tone="warn">
        <div className="flex items-start gap-3">
          <TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 break-words">
            <p className="font-semibold">Chưa thể tạo Tour mới</p>
            <p className="mt-1">Tuyến có POI đã ngưng dùng: {value.retiredPoiNames!.join(', ')}. Không tạo được Tour mới trên phiên bản này; Tour đã tạo vẫn chạy như cũ.</p>
            <p className="mt-2">Bấm <span className="font-semibold">Sửa tuyến</span> ở đầu trang để lưu phiên bản mới không có POI này, hoặc dùng lại POI.</p>
          </div>
        </div>
      </Notice>}
      {notice && <div role={submitMutation.isSuccess ? 'status' : undefined}><Notice role="none" tone={notice.tone}><div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1">{notice.text}</p>
        {notice.createTour && <Link to={`/staff/manage/tours/new?route=${value.revisionId}`} className={buttonClass('secondary', 'sm')}>Tạo Tour</Link>}
        {notice.resubmit && <Link to={`/staff/manage/routes/${value.routeId}/edit`} className={buttonClass('primary', 'sm')}>Sửa và gửi lại</Link>}
        {notice.reopen && <button type="button" className={buttonClass('secondary', 'sm')} disabled={availability.isPending} onClick={() => availability.mutate({ target: value, requestId: crypto.randomUUID(), open: true })}>Mở lại</button>}
      </div></Notice></div>}
      {submitMutation.isError && <Notice tone="danger" action={submitMutation.error instanceof ApiError && submitMutation.error.status === 409 ? <button className={buttonClass('secondary', 'sm')} disabled={route.isFetching} onClick={() => void reload()}>Tải lại tuyến</button> : undefined}>{submitMessage(submitMutation.error)}</Notice>}
      {availability.isError && !deactivating && <Notice tone="danger">{routeAvailabilityError(availability.error)}</Notice>}
    </div>
    <section className={`${panelClass} p-4`} aria-label="Tổng quan tuyến">
      <dl className="grid gap-3 sm:grid-cols-4">
        <div className="min-w-0 sm:col-span-3"><dt className="text-xs text-[#64748b]">Mô tả</dt><dd className="mt-0.5 break-words">{value.description ?? 'Chưa có mô tả.'}</dd></div>
        <div><dt className="text-xs text-[#64748b]">Học sinh bình chọn đổi hướng</dt><dd className="mt-1"><ViewerVoteBadge route={value} showFixed /></dd></div>
        <div><dt className="text-xs text-[#64748b]">Trạng thái</dt><dd className="mt-1 flex flex-wrap gap-1"><span className={`inline-flex rounded-full border px-2 py-px text-[11px] font-bold whitespace-nowrap ${status.chip}`}>{status.label}</span><ScheduleFitBadge route={value} />{isCurrentRevision && <RetiredPoiBadge route={value} />}</dd></div>
        <div className="min-w-0"><dt className="text-xs text-[#64748b]">Bản đồ</dt><dd className="mt-0.5 break-words">{area ?? (maps.isPending ? 'Đang tải…' : '-')}</dd></div>
        <div><dt className="text-xs text-[#64748b]">Số điểm dừng</dt><dd className="mt-0.5">{value.stops.length}</dd></div>
        <div><dt className="text-xs text-[#64748b]">Tổng thời gian dừng</dt><dd className="mt-0.5">{formatDuration(value.dwellDurationSeconds)}</dd></div>
      </dl>
      {value.viewerChoosesNextStop && <div className="mt-3 space-y-1 text-[13px] text-[#334155]" aria-label="Viewer chọn điểm tiếp theo">
        <p><span className="font-semibold">Viewer chọn điểm tiếp theo.</span> POI đầu là điểm cố định, các POI sau do học sinh bầu; robot luôn quay về điểm bắt đầu. Thời lượng dự kiến tính theo thứ tự đi dài nhất.</p>
        {value.legCoverage && <p>{legCoverageText(value.legCoverage)}.{missingLegsText(value.legCoverage) ? ' ' + missingLegsText(value.legCoverage) + '.' : ' Đã đi đủ mọi chặng.'}</p>}
      </div>}
      {value.expectedDurationSeconds ? <p className="mt-3 text-[13px] text-[#334155]">{expectedDurationText(value.expectedDurationSeconds)}</p> : null}
      <ShiftLengthWarning expectedSeconds={value.expectedDurationSeconds} />
    </section>
    <section className={`${panelClass} mt-4 p-4`} aria-label="Các điểm dừng">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Các điểm dừng</h2>
        <RouteTwinButton route={value} model={maps.data?.find(item => item.map.id === value.mapVersionId)?.model} />
      </div>
      <div className="mt-2 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <RouteStopNarrationList stops={value.stops} failed={robotRunFailedPoints(value)} />
        <RouteMap mapVersionId={value.mapVersionId} start={start} end={end}
          stops={[...value.stops].sort((a, b) => a.stopOrder - b.stopOrder).map(stop => ({ id: stop.poiRevisionId, name: stop.name, x: stop.x, y: stop.y }))} />
      </div>
      <details className="mt-2 text-xs text-[#64748b]">
        <summary className="cursor-pointer">Thông tin kỹ thuật</summary>
        <p className="mt-2 break-all">Bản đồ {value.mapVersionId}</p>
        <ul className="mt-2 space-y-2">{value.stops.map(stop => <li key={stop.poiRevisionId} className="break-all"><span className="font-medium text-[#334155]">{stop.stopOrder}. {stop.name}</span>: tọa độ {stop.x}, {stop.y}, {stop.yaw}. Bản lưu POI {stop.poiRevisionId}. Kết quả kiểm chứng {stop.sourcePoiVerificationRecordId}.</li>)}</ul>
      </details>
    </section>
    <details className={`${panelClass} mt-4 p-4`} aria-label="Lịch sử thay đổi">
      <summary className="cursor-pointer font-semibold">Lịch sử thay đổi</summary>
      <ol className="mt-2 space-y-2">{value.revisionHistory.map(revision => {
        const viewing = revision.revisionId === value.revisionId
        // A result recorded on another save with the same path names that run, so the row does not read as its own run.
        const from = historyResultSource(viewing ? value : revision, value.testRuns, value.revisionHistory)
        const text = `${revisionLabel(revision)} · ${staffRouteStatus(viewing ? value : revision).label}${from ? ` (${from})` : ''}`
        // With the history, testRuns holds every run of the route; each is listed under the save it was recorded on.
        const runs = value.testRuns.filter(run => run.routeRevisionId === revision.revisionId).sort((a, b) => a.checkedAt.localeCompare(b.checkedAt))
        return <li key={revision.revisionId} className="text-sm">
          {viewing ? <span className="font-medium">{text} (đang xem)</span> : <Link className="text-[#2d719e]" to={`/staff/manage/routes/${value.routeId}?revisionId=${revision.revisionId}`}>{text}</Link>}
          {runs.length > 0 && <ul aria-label={`Lần chạy thử ${revisionLabel(revision, true)}`} className="mt-1 ml-4 space-y-0.5 text-xs text-[#475569]">{runs.map(run => {
            const failed = failedCheckNames(run)
            return <li key={run.id}>Chạy thử {campusShortStamp(run.checkedAt)} · {run.resultCode === 'PASS' ? 'Đạt' : 'Không đạt'} · robot {run.robotCode}
              {run.resultCode === 'FAIL' && `${failed.length ? ` · không đạt ở: ${failed.join(', ')}` : ''} · lý do: ${run.failureReason?.trim() || 'không ghi'}`}</li>
          })}</ul>}
        </li>
      })}</ol>
    </details>
    {/* Stopping a route is the one risky action here, so it sits last, away from Sửa tuyến and Gửi chạy thử. */}
    {isCurrentRevision && (value.isActive || value.canDelete || Boolean(value.deleteBlockedBy?.length)) && <section className="mt-6 rounded-2xl border border-[#f3c7c0] bg-[#fff7f5] p-4" aria-labelledby="route-danger-zone">
      <h2 id="route-danger-zone" className="text-[15px] font-semibold text-[#9d3428]">Vùng nguy hiểm</h2>
      {value.isActive && <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[13px] leading-5 text-[#334155]">Ngừng sử dụng thì tuyến không dùng được cho Tour mới. Tour đã lên lịch vẫn giữ tuyến này, và Staff mở lại được sau.</p>
        <button type="button" className={buttonClass('danger', 'sm')} onClick={() => { availability.reset(); setDeactivating(value) }}>Ngừng sử dụng</button>
      </div>}
      {/* ADR-0102: the server says whether a Tour uses the route; only an unused route is deleted. */}
      {value.canDelete
        ? <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#f3d5cf] pt-3">
          <p className="max-w-2xl text-[13px] leading-5 text-[#334155]">Chưa có Tour nào dùng tuyến này. Xóa tuyến sẽ xóa hẳn mọi phiên bản và kết quả chạy thử của nó, không khôi phục được.</p>
          <button type="button" className={buttonClass('danger', 'sm')} onClick={() => { removal.reset(); setDeleting(value) }}>Xóa tuyến</button>
        </div>
        : value.deleteBlockedBy?.length ? <p className="mt-3 border-t border-[#f3d5cf] pt-3 text-[13px] text-[#475569]">{routeDeleteBlockedText(value)}</p> : null}
    </section>}
    {deleting && <ConfirmationDialog open tone="danger" withReason={false} busyLabel="Đang xóa…" title={`Xóa tuyến ${deleting.name}?`} confirmLabel="Xóa tuyến"
      busy={removal.isPending} error={removal.isError ? errorText(removal.error) : null}
      description="Bạn chắc chắn muốn xóa? Tuyến, mọi phiên bản, các lần chạy thử bằng robot và kết quả chạy thử của nó sẽ bị xóa hẳn, không khôi phục được. Áp dụng cả với tuyến đã chạy thử đạt."
      onConfirm={() => removal.mutate(deleting)} onCancel={() => { removal.reset(); setDeleting(null) }} />}
    {deactivating && <DeactivateRouteDialog route={deactivating} busy={availability.isPending} error={availability.isError ? routeAvailabilityError(availability.error) : null}
      onConfirm={requestId => availability.mutate({ target: deactivating, requestId, open: false })} onCancel={() => { availability.reset(); setDeactivating(null) }} />}
  </ConsolePage>
}
