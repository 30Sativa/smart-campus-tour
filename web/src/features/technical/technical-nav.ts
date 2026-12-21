import { Bot, LayoutDashboard, Map, MapPin, Route } from 'lucide-react'
import type { NavItem, NavSection } from '../../components/ui/nav-types'
import { sectionNav, type GroupedNavEntry } from '../../components/ui/grouped-nav'
import type { TechnicalKpiSummary } from './api/diagnostics-api'
import type { NavCount } from './nav-badge-seen'

/**
 * Technical Staff work only (SRS v1.9 §3.2.c): no Tour preparation, no robot driving.
 *
 * One "Robot" entry: the robot list, whose "Chi tiết" opens the Robot and Mini PC
 * monitoring of that robot (`/technical/monitoring?robot=<code>`), which lights it too.
 * One "POI" entry: POI verification, whose "Nhập từ file" (`/technical/pois/import`) lights it too.
 */
export const TECHNICAL_NAV_SECTIONS: NavSection[] = [
  { label: 'Giám sát', items: [
    { label: 'Tổng quan', path: '/technical/dashboard', icon: LayoutDashboard },
    { label: 'Robot', path: '/technical/robots', icon: Bot },
  ] },
  { label: 'Chuẩn bị', items: [
    { label: 'Bản đồ', path: '/technical/maps', icon: Map },
    { label: 'POI', path: '/technical/pois', icon: MapPin },
    { label: 'Chạy thử tuyến', path: '/technical/route-tests', icon: Route },
  ] },
]

/**
 * What the menu badges count: POIs Staff sent for verification on "POI" (every map), and routes waiting for a test
 * run (a rerun included) on "Chạy thử tuyến". From the Dashboard's own counts; nothing while it is unknown. The badge
 * shows only what came since the page was last opened (`useSeenNavBadges`).
 */
export function technicalNavCounts(kpis: Pick<TechnicalKpiSummary, 'pendingPoiVerificationsCount' | 'pendingRouteTestsCount' | 'routeRerunsCount'> | undefined): Record<string, NavCount> {
  if (!kpis) return {}
  const pois = kpis.pendingPoiVerificationsCount
  const routes = kpis.pendingRouteTestsCount + (kpis.routeRerunsCount ?? 0)
  return {
    '/technical/pois': { value: pois, label: (count) => `${count} POI mới chờ kiểm chứng` },
    '/technical/route-tests': { value: routes, label: (count) => `${count} tuyến mới chờ chạy thử` },
  }
}

export const TECHNICAL_NAV: NavItem[] = TECHNICAL_NAV_SECTIONS.flatMap((section) => section.items)
export const TECHNICAL_NAV_ENTRIES: GroupedNavEntry[] = sectionNav(TECHNICAL_NAV_SECTIONS)

/** Pages that are not entries of their own, and the entry they sit under. */
const TECHNICAL_SUBPAGES: Record<string, string> = { '/technical/monitoring': '/technical/robots' }

/** Addresses used before the menu was regrouped (23/11/2026); bookmarks and server links still name them. */
export const TECHNICAL_MOVED_PATHS: Record<string, string> = {
  '/technical/poi-import': '/technical/pois',
  '/technical/poi-file-import': '/technical/pois/import',
  '/technical/confirmations': '/technical/route-tests',
}

export function technicalActivePath(pathname: string): string | null {
  const within = (path: string) => pathname === path || pathname.startsWith(`${path}/`)
  const sub = Object.keys(TECHNICAL_SUBPAGES).find(within)
  if (sub) return TECHNICAL_SUBPAGES[sub]
  return TECHNICAL_NAV.find((item) => within(item.path))?.path ?? null
}

/**
 * A link the server sent for a Technical work item. Only links into this area are followed (anything else is
 * shown as text); an old address is rewritten to its new page, keeping the query string.
 */
export function technicalInternalLink(url: string | null): string | null {
  if (!url?.startsWith('/technical/')) return null
  const [path, query] = url.split(/(?=[?#])/, 2)
  return `${TECHNICAL_MOVED_PATHS[path] ?? path}${query ?? ''}`
}

/**
 * Where the robot page goes back to after preparing a robot for a POI check or a route test. Only a path inside this
 * area is kept, by the same check as `technicalInternalLink`; a `..` segment or a backslash could leave it, so those
 * are refused too.
 */
export function technicalReturnPath(path: string | null | undefined): string | null {
  const link = technicalInternalLink(path ?? null)
  if (!link || link.includes('\\') || link.split(/[?#]/, 1)[0].split('/').includes('..')) return null
  return link
}

/** The POI check or route test a return path reopens, read from the query the POI and route-test pages accept. */
export function returnTarget(path: string | null): { kind: 'poi' | 'route'; id: string } | null {
  if (!path) return null
  const url = new URL(path, 'http://technical.local')
  const poi = url.searchParams.get('poi')
  if (url.pathname === '/technical/pois' && poi) return { kind: 'poi', id: poi }
  const route = url.searchParams.get('route')
  if (url.pathname === '/technical/route-tests' && route) return { kind: 'route', id: route }
  return null
}

/** ADR-0092: one robot scan of an area; the page reads the session again on reload, so the link is all it needs. */
export const mappingSessionPath = (sessionId: string) => `/technical/maps/scans/${encodeURIComponent(sessionId)}`

/** The map page with the "Quét bằng robot" dialog open, optionally on a robot and an area (the retry of a failed scan). */
export function mappingStartPath(prefill?: { robotId?: string; areaKey?: string }) {
  const query = new URLSearchParams({ scan: '1' })
  if (prefill?.robotId) query.set('scanRobot', prefill.robotId)
  if (prefill?.areaKey) query.set('scanArea', prefill.areaKey)
  return `/technical/maps?${query.toString()}`
}
