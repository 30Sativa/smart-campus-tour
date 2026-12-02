import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Bot, Check, Info, Layers3, Plus, Route, TriangleAlert } from 'lucide-react'
import { LoadErrorPanel, PageHeader, Pagination, panelClass, SearchField } from '../../../components/ui/ConsolePrimitives'
import { buttonClass, inputClass } from '../../../components/ui/ui-classes'
import { AdminPage, SkeletonRows } from '../../../features/administration/AdminUi'
import { routeAvailabilityError, staffRouteStatus } from '../../../features/administration/routes/route-messages'
import { ScheduleFitBadge } from '../../../features/administration/routes/ScheduleFitBadge'
import { ViewerVoteBadge } from '../../../features/administration/routes/ViewerVoteBadge'
import { RETIRED_POI_LABEL, retiredPoiChip, retiredPoiTitle } from '../../../features/administration/routes/retired-poi'
import { versionedRoutesApi, type VersionedRoute } from '../../../features/administration/routes/versioned-api'
import { RouteMetroStops } from '../../../features/administration/routes/RouteMetroStops'
import { catalogGroup, catalogLabels, compareCatalogRoutes, loadRouteCatalog, needsRobotCheck, type CatalogFilter, type CatalogGroup, type CatalogSort } from '../../../features/administration/routes/route-catalog'
import { toursApi } from '../../../features/administration/tours/api/tours'
import { tourKeys } from '../../../features/administration/tours/hooks'
import { mapAreaName } from '../../../features/administration/map-labels'
import { useMapVersions } from '../../../features/technical/technical-hooks'
import { Notice } from '../../../components/ui/Notice'
import { EmptyState } from '../../../components/ui/EmptyState'

const PAGE_SIZE = 12
const groupTone = (group: CatalogGroup) => group === 'ready' ? 'border-[#cde9dc] bg-[#effbf5] text-[#1f7a55]'
  : group === 'waiting' || group === 'issues' ? 'border-[#f1dcb0] bg-[#fffaf0] text-[#7d5310]'
  : 'border-[#dbe6f4] bg-[#f6f9fd] text-[#5d7085]'

export default function StaffManageRouteCatalogPage() {
  const [page, setPage] = useState(1)
  const [active, setActive] = useState(true)
  const [filter, setFilter] = useState<CatalogFilter>('all')
  const [search, setSearch] = useState('')
  const [area, setArea] = useState('')
  const [sort, setSort] = useState<CatalogSort>('ready')
  const [outcome, setOutcome] = useState('')
  const client = useQueryClient()
  const routes = useQuery({ queryKey: ['versioned-routes', 'catalog', active], queryFn: () => loadRouteCatalog(active), refetchInterval: 30_000 })
  const maps = useMapVersions()
  const rows = routes.data ?? []
  const candidates = rows.filter(needsRobotCheck)
  const robots = useQueries({ queries: candidates.map(route => ({
    queryKey: [...tourKeys.all, 'robots', route.revisionId, false],
    queryFn: async () => {
      const options = await toursApi.robots(route.revisionId)
      if (!Array.isArray(options)) throw new Error('Không đọc được trạng thái robot.')
      return options
    }, staleTime: 15_000, refetchInterval: 30_000, retry: false,
  })) })
  const robotByRevision = new Map(candidates.map((route, index) => [route.revisionId, robots[index]]))
  const groups = new Map(rows.map(route => {
    const robot = robotByRevision.get(route.revisionId)
    return [route.routeId, catalogGroup(route, robot?.isError ? { state: 'error' }
      : robot?.isSuccess ? { state: 'success', usable: robot.data.some(item => item.usable) } : undefined)]
  }))
  const count = (value: CatalogGroup) => rows.filter(route => groups.get(route.routeId) === value).length
  const summary = [
    { value: 'all', label: 'Tổng số tuyến', count: rows.length, icon: Route, note: active ? 'Đang sử dụng' : 'Ngừng sử dụng' },
    { value: 'ready', label: 'Đủ điều kiện lập lịch', count: count('ready'), icon: Check, note: 'Đã kiểm tra tuyến và robot' },
    { value: 'waiting', label: 'Chờ robot sẵn sàng', count: count('waiting'), icon: Bot, note: 'Tuyến đã chạy thử đạt' },
    { value: 'issues', label: 'Cần xử lý', count: count('issues'), icon: TriangleAlert, note: 'POI, chạy thử hoặc thời lượng' },
  ] as const
  const areas = [...new Set(rows.map(route => mapAreaName(maps.data, route)).filter((name): name is string => Boolean(name)))].sort((a, b) => a.localeCompare(b, 'vi'))
  const term = search.trim().toLocaleLowerCase('vi')
  const filtered = rows.filter(route => (filter === 'all' || groups.get(route.routeId) === filter)
    && (!area || mapAreaName(maps.data, route) === area)
    && `${route.name} ${route.stops.map(stop => stop.name).join(' ')}`.toLocaleLowerCase('vi').includes(term))
    .sort((a, b) => compareCatalogRoutes(a, b, sort, groups))
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const visiblePage = Math.min(page, pageCount)
  const visible = filtered.slice((visiblePage - 1) * PAGE_SIZE, visiblePage * PAGE_SIZE)
  const hasFilters = Boolean(term || area || filter !== 'all')
  const resetFilters = () => { setFilter('all'); setSearch(''); setArea(''); setPage(1) }
  const availability = useMutation({
    mutationFn: ({ route, requestId }: { route: VersionedRoute; requestId: string }) => versionedRoutesApi.setAvailability(route, requestId, true),
    onSuccess: async (_, { route }) => {
      setOutcome(`Đã mở lại tuyến ${route.name}.`)
      await Promise.all([client.invalidateQueries({ queryKey: ['versioned-routes'] }), client.invalidateQueries({ queryKey: tourKeys.all })])
    },
  })
  const pickActive = (next: boolean) => { setActive(next); resetFilters(); setOutcome('') }
  return <AdminPage>
    <PageHeader eyebrow="Nội dung tham quan" title="Danh mục tuyến" description="Xem lộ trình, các điểm tham quan và khả năng lập lịch của từng tuyến."
      action={<Link to="/staff/manage/routes/new" className={buttonClass('primary')}><Plus size={15} aria-hidden="true" />Tạo tuyến</Link>} />
    {outcome && <div className="mb-3"><Notice tone="ok">{outcome}</Notice></div>}
    {availability.isError && <div className="mb-3"><Notice tone="danger">{routeAvailabilityError(availability.error)}</Notice></div>}
    {routes.isSuccess && <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4" role="group" aria-label="Lọc nhanh theo điều kiện lập lịch">
      {summary.map(item => <button key={item.value} type="button" aria-pressed={filter === item.value} onClick={() => { setFilter(item.value); setPage(1) }}
        className={`rounded-2xl border bg-white p-4 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${filter === item.value ? 'border-[#8fb6d4]' : 'border-[#e2e8f0] hover:border-[#b5cfe2]'}`}>
        <span className="flex items-center justify-between gap-2 text-xs font-medium text-[#475569]">{item.label}<item.icon size={17} aria-hidden="true" className="shrink-0 text-[#7192ae]" /></span>
        <span className="mt-3 flex items-end justify-between gap-2"><span className="text-2xl font-semibold tabular-nums text-[#173b59]">{item.count}</span><span className="hidden text-right text-[10px] text-[#64748b] sm:block">{item.note}</span></span>
      </button>)}
    </div>}
    <section className={panelClass} aria-label="Danh mục tuyến">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eef1f4] px-4 py-3">
        <div role="group" aria-label="Lọc theo tình trạng sử dụng" className="inline-flex gap-0.5 rounded-[10px] bg-[#eef2f6] p-[3px]">
          {([[true, 'Đang sử dụng'], [false, 'Ngừng sử dụng']] as const).map(([value, label]) => <button key={label} type="button" aria-pressed={active === value} onClick={() => pickActive(value)}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] ${active === value ? 'bg-white text-[#173b59] shadow-xs' : 'text-[#475569]'}`}>{label}</button>)}
        </div>
        <p className="flex max-w-full items-start gap-1.5 text-[11px] text-[#64748b]"><Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />Khi tạo Tour, hệ thống còn kiểm tra ca và điều kiện bắt đầu.</p>
      </div>
      <div className="flex flex-wrap gap-3 px-4 pt-4">
        <SearchField value={search} onChange={value => { setSearch(value); setPage(1) }} placeholder="Tìm tên tuyến, điểm dừng…" label="Tìm tuyến" className="min-w-48 flex-[1_1_260px]" />
        <label className="flex-[1_1_160px] sm:max-w-52"><span className="sr-only">Khu vực</span><select className={inputClass} value={area} onChange={event => { setArea(event.target.value); setPage(1) }}><option value="">Tất cả khu vực</option>{areas.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
        <label className="flex-[1_1_200px] sm:max-w-60"><span className="sr-only">Sắp xếp tuyến</span><select className={inputClass} value={sort} onChange={event => { setSort(event.target.value as CatalogSort); setPage(1) }}>
          <option value="ready">Ưu tiên đủ điều kiện</option><option value="name">Tên tuyến A → Z</option><option value="stops-desc">Nhiều điểm dừng nhất</option><option value="stops-asc">Ít điểm dừng nhất</option>
        </select></label>
      </div>
      {routes.isPending ? <SkeletonRows rows={4} /> : routes.error ? <LoadErrorPanel title="Không tải được danh mục tuyến." onRetry={() => void routes.refetch()} /> : <>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-xs text-[#64748b]">
          <p role="status" aria-live="polite"><b className="font-semibold text-[#173b59]">{filtered.length}</b> / {rows.length} tuyến{filter !== 'all' && ` · ${summary.find(item => item.value === filter)?.label}`}</p>
          {hasFilters && <button type="button" onClick={resetFilters} className={buttonClass('ghost', 'sm')}>Xóa bộ lọc</button>}
          {count('checking') > 0 && <span>Đang kiểm tra robot cho {count('checking')} tuyến.</span>}
          {count('unknown') > 0 && <span className="flex items-center gap-2">Chưa kiểm tra được robot cho {count('unknown')} tuyến.<button type="button" className={buttonClass('ghost', 'sm')} onClick={() => robots.forEach(query => { if (query.isError) void query.refetch() })}>Thử lại</button></span>}
          {maps.isError && <button type="button" className="text-[#2d719e] underline underline-offset-4" onClick={() => void maps.refetch()}>Tải lại khu vực</button>}
        </div>
        {!filtered.length ? <EmptyState variant="empty" title={hasFilters ? 'Không tìm thấy tuyến phù hợp' : active ? 'Chưa có tuyến nào' : 'Không có tuyến ngừng sử dụng'} action={hasFilters ? <button type="button" className={buttonClass('secondary', 'sm')} onClick={resetFilters}>Xóa bộ lọc</button> : active ? <Link to="/staff/manage/routes/new" className={buttonClass('primary')}>Tạo tuyến</Link> : undefined} />
          : <div className="grid gap-4 px-4 pb-4 md:grid-cols-2 2xl:grid-cols-3">{visible.map(route => {
            const group = groups.get(route.routeId)!
            const retired = route.retiredPoiNames?.length ? route.retiredPoiNames : null
            const status = staffRouteStatus(route)
            const chips = [...(retired ? [{ label: RETIRED_POI_LABEL, chip: retiredPoiChip, title: retiredPoiTitle(retired) }] : []),
              ...(!retired || route.verificationStatus === 'FAIL' ? [{ ...status, title: undefined }] : [])]
            const areaName = mapAreaName(maps.data, route)
            return <article key={route.revisionId} className="flex min-w-0 flex-col rounded-2xl border border-[#e2e8f0] bg-white px-4 pt-4 transition-colors duration-200 hover:border-[#a8c5dc] focus-within:border-[#8fb6d4] motion-reduce:transition-none">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] tracking-wide text-[#64748b]">{route.stops.length} điểm dừng</span><span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${groupTone(group)}`}>{group === 'ready' ? <Check size={11} aria-hidden="true" /> : group === 'waiting' ? <Bot size={11} aria-hidden="true" /> : null}{catalogLabels[group]}</span></div>
              <h2><Link to={`/staff/manage/routes/${route.routeId}`} className="text-[15px] leading-6 font-semibold text-[#173b59] hover:text-[#2d719e] hover:underline">{route.name}</Link></h2>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-[#64748b]"><Layers3 size={12} aria-hidden="true" />{areaName ?? 'Chưa rõ khu vực'} · {route.stops.length} điểm dừng</p>
              <RouteMetroStops route={route} />
              {route.viewerChoosesNextStop && <span className="mb-3"><ViewerVoteBadge route={route} /></span>}
              <div className="mb-3 flex flex-wrap items-center gap-1.5">{chips.map(chip => <span key={chip.label} title={chip.title} className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${chip.chip}`}>{chip.label}</span>)}<ScheduleFitBadge route={route} /></div>
              {route.eligibilityIssues.length > 0 && <small className="mb-3 text-xs text-[#8a5a06]">{route.eligibilityIssues.length} điều kiện chưa đạt để lập lịch</small>}
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[#edf1f5] py-3 text-[11px] text-[#64748b]">
                <span>{retired ? `${retired.length} POI ngừng dùng` : group === 'ready' ? 'Có thể chuyển sang lập lịch' : catalogLabels[group]}</span>
                {!route.isActive ? <button type="button" className={buttonClass('secondary', 'sm')} disabled={availability.isPending} onClick={() => { setOutcome(''); availability.mutate({ route, requestId: crypto.randomUUID() }) }}>Mở lại</button> : <Link to={`/staff/manage/routes/${route.routeId}`} className="inline-flex items-center gap-1 font-medium text-[#2d719e] hover:underline">Xem tuyến<ArrowRight size={13} aria-hidden="true" /></Link>}
              </div>
            </article>
          })}</div>}
        <Pagination page={visiblePage} pageCount={pageCount} total={filtered.length} pageSize={PAGE_SIZE} onPage={setPage} label="Phân trang tuyến" />
      </>}
    </section>
    <p className="mt-3 text-xs leading-5 text-[#64748b]"><span>Chỉ tuyến đã chạy thử đạt mới tạo được Tour.</span> <span>Sơ đồ POI thể hiện trình tự, không phải vị trí địa lý hay tiến độ robot.</span></p>
  </AdminPage>
}
