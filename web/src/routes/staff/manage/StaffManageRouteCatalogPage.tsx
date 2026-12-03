import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { gsap } from 'gsap'
import { AlertTriangle, ArrowRight, Bot, CheckCircle2, Info, Plus, Route as RouteIcon, type LucideIcon } from 'lucide-react'
import { LoadErrorPanel, PageHeader, SearchField, StatStrip, StatTile, panelClass } from '../../../components/ui/ConsolePrimitives'
import { buttonClass, inputClass } from '../../../components/ui/ui-classes'
import { EmptyState } from '../../../components/ui/EmptyState'
import { Notice } from '../../../components/ui/Notice'
import { AdminPage, SkeletonRows } from '../../../features/administration/AdminUi'
import { routeAvailabilityError, staffRouteStatus } from '../../../features/administration/routes/route-messages'
import { CATALOG_SORTS, catalogGroup, catalogLabels, catalogReason, loadRouteCatalog, sortCatalog, type CatalogFilter, type CatalogGroup, type CatalogSort } from '../../../features/administration/routes/route-catalog'
import { RouteMetroStops } from '../../../features/administration/routes/RouteMetroStops'
import { ScheduleFitBadge } from '../../../features/administration/routes/ScheduleFitBadge'
import { ViewerVoteBadge } from '../../../features/administration/routes/ViewerVoteBadge'
import { RETIRED_POI_LABEL, retiredPoiChip, retiredPoiTitle } from '../../../features/administration/routes/retired-poi'
import { versionedRoutesApi, type VersionedRoute } from '../../../features/administration/routes/versioned-api'
import { tourKeys } from '../../../features/administration/tours/hooks'
import { useMapVersions } from '../../../features/technical/technical-hooks'

const GROUP_BADGE: Record<CatalogGroup, { icon: LucideIcon; className: string }> = {
  ready: { icon: CheckCircle2, className: 'border-[#bfe3cf] bg-[#effaf4] text-[#1f7a55]' },
  waiting: { icon: Bot, className: 'border-[#f1dcb0] bg-[#fffaf0] text-[#7d5310]' },
  issues: { icon: AlertTriangle, className: 'border-[#f3cfc9] bg-[#fff5f3] text-[#a63d2f]' },
  stopped: { icon: Info, className: 'border-[#e2e8f0] bg-[#f8fafc] text-[#475569]' },
}
const FILTER_LABEL: Record<Exclude<CatalogFilter, 'all'>, string> = { ready: 'Đủ điều kiện lập lịch', waiting: 'Chờ robot sẵn sàng', issues: 'Cần xử lý' }

/**
 * Routes as cards: the stops as a metro line, whether the route passed a run, and what still blocks scheduling.
 * Every page of the list is loaded once, so search, filter and sort see all routes; the groups read only server fields.
 */
export default function StaffManageRouteCatalogPage() {
  const [active, setActive] = useState(true)
  const [filter, setFilter] = useState<CatalogFilter>('all')
  const [sort, setSort] = useState<CatalogSort>('ready')
  const [search, setSearch] = useState('')
  const [area, setArea] = useState('')
  const [outcome, setOutcome] = useState('')
  const grid = useRef<HTMLDivElement>(null)
  const client = useQueryClient()
  const routes = useQuery({ queryKey: ['versioned-routes', 'catalog', active], queryFn: () => loadRouteCatalog(active), refetchInterval: 30_000 })
  const maps = useMapVersions()
  const availability = useMutation({
    // Stopping a route happens on its detail page, with the scheduled Tours in view; here a stopped route only reopens.
    mutationFn: ({ route, requestId }: { route: VersionedRoute; requestId: string }) => versionedRoutesApi.setAvailability(route, requestId, true),
    onSuccess: async (_, { route }) => {
      setOutcome(`Đã mở lại tuyến ${route.name}.`)
      await Promise.all([client.invalidateQueries({ queryKey: ['versioned-routes'] }), client.invalidateQueries({ queryKey: tourKeys.all })])
    },
  })

  const rows = routes.data ?? []
  const areaOf = (route: VersionedRoute) => maps.data?.find(item => item.map.id === route.mapVersionId)?.map.areaName
  const areas = [...new Set(rows.map(areaOf).filter((name): name is string => Boolean(name)))].sort((a, b) => a.localeCompare(b, 'vi'))
  const query = search.trim().toLocaleLowerCase('vi')
  const matches = (route: VersionedRoute) => (!area || areaOf(route) === area)
    && (!query || [route.name, ...route.stops.map(stop => stop.name)].join(' ').toLocaleLowerCase('vi').includes(query))
  const shown = sortCatalog(rows.filter(route => matches(route) && (filter === 'all' || catalogGroup(route) === filter)), sort)
  const count = (group: CatalogGroup) => rows.filter(route => catalogGroup(route) === group).length
  const narrowed = Boolean(query || area || filter !== 'all')
  const order = shown.map(route => route.routeId).join()

  // Cards settle in after each filter or sort; nothing moves for a reader who asked for less motion.
  useEffect(() => {
    if (!grid.current || !order) return
    const media = gsap.matchMedia()
    media.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.fromTo('[data-catalog-card]', { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: .23, stagger: { amount: .07 }, ease: 'power2.out', clearProps: 'all' })
    }, grid)
    return () => media.revert()
  }, [order])

  const pickActive = (next: boolean) => { setActive(next); setFilter('all'); setOutcome('') }
  const reset = () => { setSearch(''); setArea(''); setFilter('all') }
  const pickFilter = (next: CatalogFilter) => setFilter(current => current === next ? 'all' : next)

  return <AdminPage>
    <PageHeader eyebrow="Nội dung tham quan" title="Danh mục tuyến" description="Xem lộ trình, các điểm tham quan và trạng thái kiểm chứng của từng tuyến."
      action={<Link to="/staff/manage/routes/new" className={buttonClass('primary')}><Plus size={15} aria-hidden="true" />Tạo tuyến</Link>} />
    <p className="mb-3 text-[13px] text-[#64748b]">Chỉ tuyến đã chạy thử đạt mới tạo được Tour.</p>
    {outcome && <div className="mb-3"><Notice tone="ok">{outcome}</Notice></div>}
    {availability.isError && <div className="mb-3"><Notice tone="danger">{routeAvailabilityError(availability.error)}</Notice></div>}
    {active && routes.isSuccess && rows.length > 0 && <div className="mb-3"><StatStrip label="Tổng hợp tuyến" columns="sm:grid-cols-4">
      <StatTile icon={RouteIcon} label="Tổng số tuyến" value={rows.length} hint="Đang sử dụng" onClick={() => setFilter('all')} pressed={filter === 'all'} />
      <StatTile icon={CheckCircle2} label="Đủ điều kiện lập lịch" value={count('ready')} hint="Đã qua các điều kiện" onClick={() => pickFilter('ready')} pressed={filter === 'ready'} />
      <StatTile icon={Bot} label="Chờ robot sẵn sàng" value={count('waiting')} hint="Chạy thử đạt, chưa có robot" onClick={() => pickFilter('waiting')} pressed={filter === 'waiting'} />
      <StatTile icon={AlertTriangle} label="Cần xử lý" value={count('issues')} hint="POI, chạy thử hoặc thời lượng" tone="warn" onClick={() => pickFilter('issues')} pressed={filter === 'issues'} />
    </StatStrip></div>}

    <section className={`${panelClass} overflow-hidden`} aria-label="Danh mục tuyến">
      <div className="grid gap-2.5 border-b border-[#eef1f4] px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="group" aria-label="Lọc theo tình trạng sử dụng" className="inline-flex gap-0.5 rounded-[10px] bg-[#eef2f6] p-[3px]">
            {([[true, 'Đang sử dụng'], [false, 'Ngừng sử dụng']] as const).map(([value, label]) => <button key={label} type="button" aria-pressed={active === value} onClick={() => pickActive(value)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors duration-150 ${active === value ? 'bg-white text-[#173b59] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'text-[#475569] hover:text-[#173b59]'}`}>
              {label}{active === value && routes.isSuccess && <span aria-hidden="true" className="rounded-full bg-[#eef2f6] px-1.5 text-[10px] tabular-nums text-[#64748b]">{rows.length}</span>}
            </button>)}
          </div>
          <p className="inline-flex items-center gap-1.5 text-[11.5px] text-[#64748b]"><Info size={13} aria-hidden="true" />Đủ điều kiện lập lịch chưa có nghĩa là Tour bắt đầu được.</p>
        </div>
        {routes.isSuccess && rows.length > 0 && <div className="flex flex-wrap items-center gap-2">
          <SearchField value={search} onChange={setSearch} label="Tìm tuyến" placeholder="Tìm tên tuyến hoặc điểm dừng" className="min-w-[200px] flex-1" />
          {areas.length > 1 && <select aria-label="Lọc theo khu vực" value={area} onChange={event => setArea(event.target.value)} className={`${inputClass} sm:w-auto sm:min-w-52`}>
            <option value="">Tất cả khu vực</option>
            {areas.map(name => <option key={name} value={name}>{name}</option>)}
          </select>}
          <select aria-label="Sắp xếp tuyến" value={sort} onChange={event => setSort(event.target.value as CatalogSort)} className={`${inputClass} sm:w-auto sm:min-w-52`}>
            {CATALOG_SORTS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>}
        {routes.isSuccess && rows.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748b]">
          <p aria-live="polite"><b className="font-semibold text-[#173b59] tabular-nums">{shown.length}</b> tuyến{filter !== 'all' ? `, ${FILTER_LABEL[filter]}` : narrowed ? ' khớp bộ lọc' : ' trong danh mục'}</p>
          {narrowed && <button type="button" onClick={reset} className={buttonClass('ghost', 'sm')}>Xóa bộ lọc</button>}
        </div>}
      </div>

      {routes.isPending ? <SkeletonRows rows={4} /> : routes.error ? <LoadErrorPanel title="Không tải được danh mục tuyến." onRetry={() => void routes.refetch()} />
        : !rows.length ? <EmptyState variant="empty" title={active ? 'Chưa có tuyến nào' : 'Không có tuyến ngừng sử dụng'} action={active ? <Link to="/staff/manage/routes/new" className={buttonClass('primary')}>Tạo tuyến</Link> : undefined} />
          : !shown.length ? <EmptyState variant="noMatch" title="Không tìm thấy tuyến phù hợp" description="Thử đổi từ khóa hoặc bộ lọc để xem các tuyến khác." action={<button type="button" className={buttonClass('secondary', 'sm')} onClick={reset}>Xem tất cả tuyến</button>} />
            : <div ref={grid} className="grid gap-3 p-3 md:grid-cols-2 2xl:grid-cols-3">{shown.map(route => <RouteCard key={route.routeId} route={route} area={areaOf(route)}
              reopening={availability.isPending} onReopen={() => { setOutcome(''); availability.mutate({ route, requestId: crypto.randomUUID() }) }} />)}</div>}

      {routes.isSuccess && rows.length > 0 && <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eef1f4] px-4 py-2.5 text-[11px] text-[#64748b]">
        <span className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2 rounded-full bg-[#7db9db]" />POI đang dùng</span>
          <span className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2 rounded-full border border-dashed border-[#c98a1c] bg-[#fff7e9]" />POI ngưng dùng</span>
        </span>
        <span className="tabular-nums">{shown.length} / {rows.length} tuyến</span>
      </footer>}
    </section>
  </AdminPage>
}

function RouteCard({ route, area, reopening, onReopen }: { route: VersionedRoute; area?: string; reopening: boolean; onReopen: () => void }) {
  const group = catalogGroup(route)
  const badge = GROUP_BADGE[group]
  const BadgeIcon = badge.icon
  // ADR-0062: a route with a retired POI takes no new Tour, so that is its status whatever its run says.
  const retired = route.retiredPoiNames?.length ? route.retiredPoiNames : null
  // A failed run is shown beside the retired POI: both stop the route, and Staff fixes them separately.
  const status = staffRouteStatus(route)
  const chips = [...(retired ? [{ label: RETIRED_POI_LABEL, chip: retiredPoiChip, title: retiredPoiTitle(retired) }] : []),
    ...(!retired || route.verificationStatus === 'FAIL' ? [{ ...status, title: undefined }] : [])]
  return <article data-catalog-card className="flex min-w-0 flex-col gap-2 rounded-xl border border-[#e2e8f0] bg-white px-4 pt-3.5 pb-3 transition-[border-color,box-shadow] duration-150 hover:border-[#c9dcec] hover:shadow-[0_4px_14px_rgba(23,59,89,0.06)] motion-reduce:transition-none">
    <header className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <Link to={`/staff/manage/routes/${route.routeId}`} className="block truncate text-[15px] font-semibold text-[#173b59] hover:underline">{route.name}</Link>
        <small className="block text-xs text-[#64748b]">{area && `${area} · `}{route.stops.length} điểm dừng</small>
        {route.viewerChoosesNextStop && <span className="mt-1.5 block"><ViewerVoteBadge route={route} /></span>}
      </div>
      <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}><BadgeIcon size={12} aria-hidden="true" />{catalogLabels[group]}</span>
    </header>
    <RouteMetroStops route={route} />
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map(chip => <span key={chip.label} title={chip.title} className={`rounded-full border px-2 py-px text-[11px] font-bold ${chip.chip}`}>{chip.label}</span>)}
      <ScheduleFitBadge route={route} />
    </div>
    <footer className="mt-auto flex items-center justify-between gap-2 border-t border-[#f1f5f9] pt-2.5">
      <span className="min-w-0 truncate text-xs text-[#64748b]">{catalogReason(route)}</span>
      {route.isActive
        ? <Link to={`/staff/manage/routes/${route.routeId}`} aria-label={`Xem tuyến ${route.name}`} className="group inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#2d719e] hover:text-[#173b59]">Xem tuyến<ArrowRight size={13} aria-hidden="true" className="transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none" /></Link>
        : <button type="button" className={buttonClass('secondary', 'sm')} disabled={reopening} onClick={onReopen}>Mở lại</button>}
    </footer>
  </article>
}
