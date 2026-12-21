import { useLocation } from 'react-router'
import { useAuthStore } from '../../stores/auth-store'
import { useLogout, useLogoutAll } from '../../auth/use-logout'
import { roleLabel } from '../../auth/roles'
import { useMyAvatarUrl } from '../account/hooks'
import { RouteView } from '../../components/ui/RouteView'
import { CONSOLE_MAIN_ID, SkipLink } from '../../components/ui/SkipLink'
import { softConsoleGround, softConsoleMain } from '../../components/ui/ui-classes'
import { useConsoleDrawer } from '../../components/ui/use-mobile-nav'
import { useCurrentPageTitle } from '../../components/ui/use-page-title'
import { MobileNavScrim } from '../../components/ui/ConsoleSidebar'
import { ConsoleAccountMenu, ConsoleHeader } from '../../components/ui/ConsoleHeader'
import { consoleCrumbs } from '../../components/ui/console-crumbs'
import { GroupedSidebar } from '../../components/ui/GroupedSidebar'
import { TECHNICAL_NAV, TECHNICAL_NAV_ENTRIES, TECHNICAL_NAV_SECTIONS, technicalActivePath, technicalNavCounts } from './technical-nav'
import { useSeenNavBadges } from './nav-badge-seen'
import { TechnicalBell } from './TechnicalBell'
import { TECHNICAL_BELL_POLL_MS, useTechnicalDashboard } from './technical-hooks'
import { useTechnicalPoiSync } from './technical-poi-sync'

/**
 * The Technical Staff shell: the same sidebar and header as the other consoles.
 * Its bell lists the work the Dashboard already reads, and the POI and route-test entries
 * show how many were sent since the page was last opened (from the same read). Its one live connection
 * (`/hubs/technical`) only tells the POI pages to re-read; it carries no robot
 * state, so the header shows no connection status.
 */
export default function TechnicalShell() {
  useTechnicalPoiSync()
  const drawer = useConsoleDrawer()
  const location = useLocation()
  const user = useAuthStore((state) => state.user)
  const avatarUrl = useMyAvatarUrl(!!user)
  const handleLogout = useLogout()
  const handleLogoutAll = useLogoutAll()
  const pageTitle = useCurrentPageTitle()
  const current = technicalActivePath(location.pathname)
  const onProfile = location.pathname.startsWith('/technical/profile')
  const entry = onProfile ? null : TECHNICAL_NAV.find(({ path }) => path === current)?.label ?? null
  const section = onProfile ? 'Tài khoản' : TECHNICAL_NAV_SECTIONS.find(({ items }) => items.some(({ path }) => path === current))?.label ?? 'Kỹ thuật'
  const crumbs = consoleCrumbs({ section, entry, page: pageTitle ?? (onProfile ? 'Hồ sơ của tôi' : null) })
  // The bell's read and cache: a POI or route Staff sends re-reads it through the hub, so the badges follow at once.
  // Opening the page takes its badge off until something new is sent.
  const badges = useSeenNavBadges(user?.userId ?? '', technicalNavCounts(useTechnicalDashboard(TECHNICAL_BELL_POLL_MS).data?.kpis), current)

  return (
    <div className={`flex h-[100dvh] overflow-hidden ${softConsoleGround}`}>
      <SkipLink />
      <MobileNavScrim open={drawer.open} label="Đóng điều hướng kỹ thuật" onClose={drawer.close} />
      <GroupedSidebar
        id="technical-navigation"
        look="soft"
        label="Khu vực kỹ thuật"
        navLabel="Điều hướng kỹ thuật"
        homePath="/technical"
        subtitle="DT-AMR · Kỹ thuật"
        entries={TECHNICAL_NAV_ENTRIES}
        currentPath={current}
        badges={badges}
        onNavigate={drawer.close}
        onLogout={handleLogout}
        open={drawer.open}
        panelRef={drawer.panelRef}
        closeRef={drawer.closeButtonRef}
      />
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <ConsoleHeader crumbs={crumbs} menuOpen={drawer.open} menuControls="technical-navigation" menuLabel="Mở điều hướng kỹ thuật" onMenu={drawer.openDrawer} menuButtonRef={drawer.menuButtonRef}>
          <TechnicalBell />
          <ConsoleAccountMenu avatarUrl={avatarUrl} name={user?.username || 'Nhân viên kỹ thuật'} role={roleLabel(user?.role)} profilePath="/technical/profile" profileCurrent={onProfile} onLogout={handleLogout} onLogoutAll={handleLogoutAll} onNavigate={drawer.close} />
        </ConsoleHeader>
        {/* `relative`: an absolutely placed element of a page (a visually hidden file input) scrolls with the page,
            so focusing it to open the file picker does not scroll the page away to blank space. */}
        <main id={CONSOLE_MAIN_ID} tabIndex={-1} className={`relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto focus:outline-none ${softConsoleMain}`}><RouteView /></main>
      </div>
    </div>
  )
}
