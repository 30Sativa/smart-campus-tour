import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { gsap } from 'gsap'
import { AlertTriangle, ArrowRight, Bot, CheckCircle2, Info, Plus, Route as RouteIcon, type LucideIcon } from 'lucide-react'
import { FilterBar, LoadErrorPanel, PageHeader, SearchField, StatStrip, StatTile, panelClass } from '../../../components/ui/ConsolePrimitives'
import { ActiveFilters, FilterPopover, type FilterCondition } from '../../../components/ui/FilterPopover'
import { buttonClass, inputClass } from '../../../components/ui/ui-classes'
import { EmptyState } from '../../../components/ui/EmptyState'
import { Notice } from '../../../components/ui/Notice'
import { routeAvailabilityError, staffRouteStatus } from '../../../features/administration/routes/route-messages'
import { CATALOG_SORTS, catalogGroup, catalogLabels, catalogReason, loadRouteCatalog, sortCatalog, type CatalogFilter, type CatalogGroup, type CatalogSort } from '../../../features/administration/routes/route-catalog'
import { RouteMetroStops } from '../../../features/administration/routes/RouteMetroStops'
import { ScheduleFitBadge } from '../../../features/administration/routes/ScheduleFitBadge'
import { ViewerVoteBadge } from '../../../features/administration/routes/ViewerVoteBadge'
import { RETIRED_POI_LABEL, retiredPoiChip, retiredPoiTitle } from '../../../features/administration/routes/retired-poi'
import { versionedRoutesApi, type VersionedRoute } from '../../../features/administration/routes/versioned-api'
import { tourKeys } from '../../../features/administration/tours/hooks'
import { useMapVersions } from '../../../features/technical/technical-hooks'
import { ConsolePage } from '../../../components/ui/ConsolePage'
import { SkeletonRows } from '../../../components/ui/ConsoleTable'

const GROUP_BADGE: Record<CatalogGroup, { icon: LucideIcon; className: string }> = {
  ready: { icon: CheckCircle2, className: 'border-[#bfe3cf] bg-[#effaf4] text-[#1f7a55]' },
  waiting: { icon: Bot, className: 'border-[#f1dcb0] bg-[#fffaf0] text-[#7d5310]' },
  issues: { icon: AlertTriangle, className: 'border-[#f3cfc9] bg-[#fff5f3] text-[#a63d2f]' },
  stopped: { icon: Info, className: 'border-[#e2e8f0] bg-[#f8fafc] text-[#475569]' },
}
const FILTER_LABEL: Record<Exclude<CatalogFilter, 'all'>, string> = { ready: 'Đủ điều kiện lập lịch', waiting: 'Chờ robot sẵn sàng', issues: 'Cần xử lý' }
const EASE = 'power3.out'
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
type Spot = { x: number; y: number }

/**
 * Keeps a marker on the pressed button of a group: a pill behind it, or a bar under it.
 * It slides when the choice changes and jumps into place on first paint, on resize and under reduced motion.
 */
function useSlidingMarker(group: RefObject<HTMLElement | null>, marker: RefObject<HTMLElement | null>, choice: unknown, shape: 'pill' | 'bar') {
  // The element last placed: a marker that remounted (the strip hides while stopped routes show) is placed, not slid in from a corner.
  const placed = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const place = (animate: boolean) => {
      const target = group.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (!marker.current) return
      if (!target) { gsap.set(marker.current, { autoAlpha: 0 }); placed.current = null; return }
      const box = shape === 'pill'
        ? { x: target.offsetLeft, y: target.offsetTop, width: target.offsetWidth, height: target.offsetHeight }
        : { x: target.offsetLeft, y: target.offsetTop + target.offsetHeight - 2, width: target.offsetWidth, height: 2 }
      if (!animate || placed.current !== marker.current || reducedMotion()) gsap.set(marker.current, { ...box, autoAlpha: 1, overwrite: true })
      else gsap.to(marker.current, { ...box, autoAlpha: 1, duration: .3, ease: EASE, overwrite: true })
      placed.current = marker.current
    }
    place(true)
    // The observer reports once on observe; skip that call so it does not cut the slide short.
    let first = true
    const observer = new ResizeObserver(() => { if (first) first = false; else place(false) })
    if (group.current) observer.observe(group.current)
    return () => observer.disconnect()
  }, [group, marker, choice, shape])
}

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
  // Everything is filtered here, in the browser, so the page can also say how many routes a
  // single condition is hiding: that figure is what each chip and the empty state print.
  const narrow = (relaxed: { area?: string; filter?: CatalogFilter; text?: string } = {}) => {
    const byArea = relaxed.area ?? area
    const byGroup = relaxed.filter ?? filter
    const text = relaxed.text ?? query
    return rows.filter(route => (!byArea || areaOf(route) === byArea)
      && (!text || [route.name, ...route.stops.map(stop => stop.name)].join(' ').toLocaleLowerCase('vi').includes(text))
      && (byGroup === 'all' || catalogGroup(route) === byGroup))
  }
  const shown = sortCatalog(narrow(), sort)
  const count = (group: CatalogGroup) => rows.filter(route => catalogGroup(route) === group).length
  const narrowed = Boolean(query || area || filter !== 'all')
  const left = (relaxed: Parameters<typeof narrow>[0]) => `còn ${narrow(relaxed).length}`
  // What the "Lọc" popup owns. The search box stays in the toolbar, so it is offered in the
  // empty state only, where dropping it is the way out.
  const conditions: FilterCondition[] = [
    ...(area ? [{ id: 'area', label: `Khu vực: ${area}`, hint: left({ area: '' }), onRemove: () => setArea('') }] : []),
    ...(filter !== 'all' ? [{ id: 'group', label: FILTER_LABEL[filter], hint: left({ filter: 'all' }), onRemove: () => setFilter('all') }] : []),
  ]
  const looseners: FilterCondition[] = [
    ...conditions,
    ...(query ? [{ id: 'search', label: `Từ khóa "${search.trim()}"`, hint: left({ text: '' }), onRemove: () => setSearch('') }] : []),
  ]
  const order = shown.map(route => route.routeId).join()

  // A filter or sort moves the cards that stay from their old place to the new one (FLIP); cards that join fade up one
  // after another. Reduced motion keeps only the fade. Places are kept per order, so React's dev double run sees the same "before".
  // The fade is opacity only: a joining card stays in the accessibility tree while it appears.
  const layout = useRef<{ order: string; before: Map<string, Spot>; now: Map<string, Spot> }>({ order: '', before: new Map(), now: new Map() })
  useLayoutEffect(() => {
    const box = grid.current
    if (!box) { layout.current = { order: '', before: new Map(), now: new Map() }; return }
    const cards = Array.from(box.querySelectorAll<HTMLElement>('[data-catalog-card]'))
    const now = new Map(cards.map(card => [card.dataset.catalogCard ?? '', { x: card.offsetLeft, y: card.offsetTop }]))
    const before = layout.current.order === order ? layout.current.before : layout.current.now
    layout.current = { order, before, now }
    const media = gsap.matchMedia(box)
    media.add({ full: '(prefers-reduced-motion: no-preference)', reduce: '(prefers-reduced-motion: reduce)' }, context => {
      const reduce = Boolean(context.conditions?.reduce)
      const joining: HTMLElement[] = []
      cards.forEach(card => {
        const from = before.get(card.dataset.catalogCard ?? ''), to = now.get(card.dataset.catalogCard ?? '')
        if (!from || !to) joining.push(card)
        else if (!reduce && (from.x !== to.x || from.y !== to.y)) gsap.fromTo(card, { x: from.x - to.x, y: from.y - to.y }, { x: 0, y: 0, duration: .32, ease: EASE, clearProps: 'transform' })
      })
      if (joining.length) gsap.fromTo(joining, reduce ? { opacity: 0 } : { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: reduce ? .2 : .32, ease: EASE,
        stagger: Math.min(.035, .35 / joining.length), delay: before.size ? .06 : 0, clearProps: 'opacity,transform' })
    })
    return () => media.revert()
  }, [order])
  const usage = useRef<HTMLDivElement>(null)
  const usagePill = useRef<HTMLSpanElement>(null)
  useSlidingMarker(usage, usagePill, `${active}:${rows.length}`, 'pill')
  const strip = useRef<HTMLDivElement>(null)
  const stripBar = useRef<HTMLSpanElement>(null)
  useSlidingMarker(strip, stripBar, `${active}:${filter}:${rows.length}`, 'bar')

  const pickActive = (next: boolean) => { setActive(next); setFilter('all'); setOutcome('') }
  const reset = () => { setSearch(''); setArea(''); setFilter('all') }
  const pickFilter = (next: CatalogFilter) => setFilter(current => current === next ? 'all' : next)

  return <ConsolePage>
    <PageHeader eyebrow="Nội dung tham quan" title="Danh mục tuyến" description="Xem lộ trình, các điểm tham quan và trạng thái kiểm chứng của từng tuyến."
      action={<Link to="/staff/manage/routes/new" className={buttonClass('primary')}><Plus size={15} aria-hidden="true" />Tạo tuyến</Link>} />
    <p className="mb-3 text-[13px] text-[#64748b]">Chỉ tuyến đã chạy thử đạt mới tạo được Tour.</p>
    {outcome && <div className="mb-3"><Notice tone="ok">{outcome}</Notice></div>}
    {availability.isError && <div className="mb-3"><Notice tone="danger">{routeAvailabilityError(availability.error)}</Notice></div>}
    {/* The bar under the chosen figure slides between tiles, so the tile's own underline is turned off here. */}
    {active && routes.isSuccess && rows.length > 0 && <div ref={strip} className="relative mb-3 [&_button[aria-pressed=true]]:shadow-none">
      <span ref={stripBar} aria-hidden="true" className="pointer-events-none invisible absolute top-0 left-0 z-[1] rounded-full bg-[#2d719e] opacity-0" />
      <StatStrip label="Tổng hợp tuyến" columns="sm:grid-cols-4">
      <StatTile icon={RouteIcon} label="Tổng số tuyến" value={rows.length} hint="Đang sử dụng" onClick={() => setFilter('all')} pressed={filter === 'all'} />
      <StatTile icon={CheckCircle2} label="Đủ điều kiện lập lịch" value={count('ready')} hint="Đã qua các điều kiện" onClick={() => pickFilter('ready')} pressed={filter === 'ready'} />
      <StatTile icon={Bot} label="Chờ robot sẵn sàng" value={count('waiting')} hint="Chạy thử đạt, chưa có robot" onClick={() => pickFilter('waiting')} pressed={filter === 'waiting'} />
      <StatTile icon={AlertTriangle} label="Cần xử lý" value={count('issues')} hint="POI, chạy thử hoặc thời lượng" tone="warn" onClick={() => pickFilter('issues')} pressed={filter === 'issues'} />
    </StatStrip></div>}

    <section className={`${panelClass} overflow-hidden`} aria-label="Danh mục tuyến">
      <FilterBar
        search={routes.isSuccess && rows.length > 0
          ? <SearchField value={search} onChange={setSearch} label="Tìm tuyến" placeholder="Tìm tên tuyến hoặc điểm dừng" className="w-full" />
          : undefined}
        primary={<div ref={usage} role="group" aria-label="Lọc theo tình trạng sử dụng" className="relative inline-flex gap-0.5 rounded-[10px] bg-[#eef2f6] p-[3px]">
          <span ref={usagePill} aria-hidden="true" className="pointer-events-none invisible absolute top-0 left-0 rounded-lg bg-white opacity-0 shadow-[0_1px_2px_rgba(15,23,42,0.08)]" />
          {([[true, 'Đang sử dụng'], [false, 'Ngừng sử dụng']] as const).map(([value, label]) => <button key={label} type="button" aria-pressed={active === value} onClick={() => pickActive(value)}
            className={`relative inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-[color,transform] duration-150 active:scale-[.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${active === value ? 'text-[#173b59]' : 'text-[#475569] hover:text-[#173b59]'}`}>
            {label}{active === value && routes.isSuccess && <span aria-hidden="true" className="rounded-full bg-[#eef2f6] px-1.5 text-[10px] tabular-nums text-[#64748b]">{rows.length}</span>}
          </button>)}
        </div>}
        trailing={routes.isSuccess && rows.length > 0 ? <>
          <FilterPopover title="Lọc tuyến" description={areas.length > 1 ? 'Khu vực và điều kiện lập lịch' : 'Điều kiện lập lịch'} activeCount={conditions.length}
            resultCount={shown.length} resultNoun="tuyến" onReset={() => { setArea(''); setFilter('all') }}>
            {areas.length > 1 && <label className="block text-xs font-semibold text-[#475569]"><span className="mb-1 block">Khu vực</span>
              <select aria-label="Lọc theo khu vực" value={area} onChange={event => setArea(event.target.value)} className={inputClass}>
                <option value="">Tất cả khu vực</option>
                {areas.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>}
            <label className="block text-xs font-semibold text-[#475569]"><span className="mb-1 block">Điều kiện lập lịch</span>
              {/* The same choice the summary tiles make, for whoever opens the popup instead. */}
              <select aria-label="Lọc theo điều kiện lập lịch" value={filter} onChange={event => setFilter(event.target.value as CatalogFilter)} className={inputClass}>
                <option value="all">Tất cả tuyến</option>
                {(['ready', 'waiting', 'issues'] as const).map(key => <option key={key} value={key}>{FILTER_LABEL[key]}</option>)}
              </select>
            </label>
          </FilterPopover>
          <select aria-label="Sắp xếp tuyến" value={sort} onChange={event => setSort(event.target.value as CatalogSort)} className={`${inputClass} min-h-8 py-1 text-[13px] sm:w-auto sm:min-w-48`}>
            {CATALOG_SORTS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </> : undefined}
        conditions={<ActiveFilters conditions={conditions} onClearAll={reset} />}
        note={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {routes.isSuccess && rows.length > 0 && <span aria-live="polite"><b key={shown.length} className="ui-value-in inline-block font-semibold text-[#173b59] tabular-nums">{shown.length}</b> tuyến{filter !== 'all' ? `, ${FILTER_LABEL[filter]}` : narrowed ? ' khớp bộ lọc' : ' trong danh mục'}</span>}
          <span className="inline-flex items-center gap-1.5"><Info size={13} aria-hidden="true" />Đủ điều kiện lập lịch chưa có nghĩa là Tour bắt đầu được.</span>
          {narrowed && <button type="button" onClick={reset} className={buttonClass('ghost', 'sm')}>Xóa bộ lọc</button>}
        </span>}
      />

      {routes.isPending ? <SkeletonRows rows={4} /> : routes.error ? <LoadErrorPanel title="Không tải được danh mục tuyến." onRetry={() => void routes.refetch()} />
        : !rows.length ? <EmptyState variant="empty" title={active ? 'Chưa có tuyến nào' : 'Không có tuyến ngừng sử dụng'} action={active ? <Link to="/staff/manage/routes/new" className={buttonClass('primary')}>Tạo tuyến</Link> : undefined} />
          : !shown.length ? <EmptyState variant="noMatch" title="Không tìm thấy tuyến phù hợp" description="Thử đổi từ khóa hoặc bộ lọc để xem các tuyến khác." conditions={looseners} action={<button type="button" className={buttonClass('secondary', 'sm')} onClick={reset}>Xem tất cả tuyến</button>} />
            : <div ref={grid} className="relative grid gap-3 p-3 md:grid-cols-2 2xl:grid-cols-3">{shown.map(route => <RouteCard key={route.routeId} route={route} area={areaOf(route)}
              reopening={availability.isPending} onReopen={() => { setOutcome(''); availability.mutate({ route, requestId: crypto.randomUUID() }) }} />)}</div>}

      {routes.isSuccess && rows.length > 0 && <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eef1f4] px-4 py-2.5 text-[11px] text-[#64748b]">
        <span className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2 rounded-full bg-[#7db9db]" />POI đang dùng</span>
          <span className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2 rounded-full border border-dashed border-[#c98a1c] bg-[#fff7e9]" />POI ngưng dùng</span>
        </span>
        <span className="tabular-nums">{shown.length} / {rows.length} tuyến</span>
      </footer>}
    </section>
  </ConsolePage>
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
  return <article data-catalog-card={route.routeId} className="flex min-w-0 flex-col gap-2 rounded-xl border border-[#e2e8f0] bg-white px-4 pt-3.5 pb-3 transition-[border-color,box-shadow] duration-150 hover:border-[#c9dcec] hover:shadow-[0_4px_14px_rgba(23,59,89,0.06)] motion-reduce:transition-none">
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
