import { Fragment, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Menu, Moon, Sun, X } from 'lucide-react'
import { useAuthStore } from '../../../stores/auth-store'
import { useThemeStore } from '../../../stores/theme-store'
import { useLogout } from '../../../auth/use-logout'
import { ADMIN_ROLE, REPRESENTATIVE_ROLE, STAFF_ROLE, TECHNICAL_ROLE, homePathForRole, normalizeRole, type AppRole } from '../../../auth/roles'
import { navLinks } from '../landing-content'
import { SkipLink } from '../../../components/ui/SkipLink'

/** The button back to each role's own area: the same lime button for every role, only its words differ. */
const AREA_LABEL: Record<AppRole, string> = {
  [STAFF_ROLE]: 'Điều hành',
  [ADMIN_ROLE]: 'Quản trị',
  [TECHNICAL_ROLE]: 'Kỹ thuật',
  [REPRESENTATIVE_ROLE]: 'Đăng ký đoàn',
}

/** The `<main>` of every page that uses this nav; the skip link lands there. */
export const SITE_MAIN_ID = 'lp-main'

/** Where the burger stops showing (landing.css hides it from 1024px), so an open sheet closes there. */
const DESKTOP_NAV = '(min-width: 1024px)'

const SHEET_FOCUSABLE = 'a[href], button:not([disabled])'

type Props = {
  /** Pauses smooth scrolling while the mobile sheet is open. */
  onLockScroll: (locked: boolean) => void
  /**
   * Where the section links point. The home page leaves it empty so `#cong-nghe`
   * scrolls in place; another page passes `/` so the links lead back home.
   */
  base?: string
}


/**
 * One line at desktop, 68px tall, transparent over the hero footage and
 * frosted once the page has moved. The stuck state comes from an
 * IntersectionObserver sentinel rather than a scroll listener.
 */
export function SiteNav({ onLockScroll, base = '' }: Props) {
  const [stuck, setStuck] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const burgerRef = useRef<HTMLButtonElement>(null)
  const sheetRef = useRef<HTMLElement>(null)
  const themeWaveRunning = useRef(false)

  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const user = useAuthStore((state) => state.user)
  const theme = useThemeStore((state) => state.theme)
  const toggleTheme = useThemeStore((state) => state.toggleTheme)
  const logout = useLogout()
  // Every signed-in role gets the same way back to its area: name, one lime button, sign-out.
  const role = normalizeRole(user?.role)
  const areaLabel = role ? AREA_LABEL[role] : null

  useEffect(() => {
    const node = sentinelRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => setStuck(!entry.isIntersecting),
      // The sentinel sits at the document top. A negative top root margin would
      // place it outside the observer viewport on the first paint, making the
      // navigation appear stuck before the visitor has scrolled.
      { rootMargin: '0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    onLockScroll(menuOpen)
    if (!menuOpen) return
    const header = headerRef.current
    const sheet = sheetRef.current
    // The open sheet works like a dialog: the page behind it leaves the tab
    // order and the reading order until it closes.
    const behind = Array.from(header?.parentElement?.children ?? []).filter(
      (element): element is HTMLElement => element instanceof HTMLElement && element !== header && element !== sheet && !element.hasAttribute('inert'),
    )
    behind.forEach((element) => element.setAttribute('inert', ''))
    sheet?.querySelector<HTMLElement>(SHEET_FOCUSABLE)?.focus()

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        burgerRef.current?.focus()
        return
      }
      if (event.key !== 'Tab' || !sheet || !burgerRef.current) return
      // Tab cycles between the burger (which closes the sheet) and the sheet's own links.
      const items = [burgerRef.current, ...Array.from(sheet.querySelectorAll<HTMLElement>(SHEET_FOCUSABLE))]
      const index = items.indexOf(document.activeElement as HTMLElement)
      event.preventDefault()
      const next = index === -1 ? 0 : (index + (event.shiftKey ? -1 : 1) + items.length) % items.length
      items[next].focus()
    }
    window.addEventListener('keydown', onKey)

    // Widening to desktop hides the burger: close rather than leave the page inert.
    const desktop = window.matchMedia?.(DESKTOP_NAV)
    const onWiden = (event: MediaQueryListEvent) => { if (event.matches) setMenuOpen(false) }
    desktop?.addEventListener?.('change', onWiden)
    return () => {
      window.removeEventListener('keydown', onKey)
      desktop?.removeEventListener?.('change', onWiden)
      behind.forEach((element) => element.removeAttribute('inert'))
    }
  }, [menuOpen, onLockScroll])

  const closeMenu = () => setMenuOpen(false)

  const switchTheme = (button: HTMLButtonElement) => {
    if (themeWaveRunning.current) return
    if (
      typeof document.startViewTransition !== 'function' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      toggleTheme()
      return
    }

    const rect = button.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    )
    const root = document.documentElement
    root.style.setProperty('--theme-wave-x', `${x}px`)
    root.style.setProperty('--theme-wave-y', `${y}px`)
    root.style.setProperty('--theme-wave-radius', `${radius}px`)
    root.dataset.themeWave = ''
    themeWaveRunning.current = true

    const transition = document.startViewTransition(() => {
      // The new snapshot needs the new theme immediately; ThemeProvider keeps
      // the root class in sync with the persisted store afterward.
      root.classList.remove('light', 'dark')
      root.classList.add(theme === 'dark' ? 'light' : 'dark')
      toggleTheme()
    })
    const cleanup = () => {
      delete root.dataset.themeWave
      root.style.removeProperty('--theme-wave-x')
      root.style.removeProperty('--theme-wave-y')
      root.style.removeProperty('--theme-wave-radius')
      themeWaveRunning.current = false
    }
    void transition.finished.then(cleanup, cleanup)
  }

  return (
    <>
      <div ref={sentinelRef} aria-hidden="true" style={{ position: 'absolute', top: 0, height: 1, width: 1 }} />
      <SkipLink target={SITE_MAIN_ID} />

      <header ref={headerRef} className="lp-nav" data-stuck={stuck || menuOpen} id="nav">
        <div className="lp-nav__inner">
          <a href={base ? base : '#top'} className="lp-brand" onClick={closeMenu}>
            <img className="lp-brand__mark" src="/images/logo.png" alt="" width={56} height={56} />
            <span className="lp-brand__lockup">
              <span className="lp-brand__name">CampusTour</span>
              <span className="lp-brand__rule" aria-hidden="true" />
              <span className="lp-brand__sub">DT-AMR</span>
            </span>
          </a>

          <nav className="lp-navlinks" aria-label="Điều hướng chính">
            {navLinks.map((item) => (
              <Fragment key={item.href}>
                <a href={`${base}${item.href}`} className="lp-navlink">
                  {item.label}
                </a>
              </Fragment>
            ))}
          </nav>

          <div className="lp-actions">
            <button
              type="button"
              className="lp-themebtn"
              onClick={(event) => switchTheme(event.currentTarget)}
              aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            >
              {theme === 'dark' ? <Sun size={18} strokeWidth={1.75} /> : <Moon size={18} strokeWidth={1.75} />}
            </button>

            {isAuthenticated ? (
              <>
                <span className="lp-user">{user?.username}</span>
                {areaLabel && (
                  <Link to={homePathForRole(user?.role)} className="lp-btn lp-btn--solid lp-btn--sm">
                    {areaLabel}
                  </Link>
                )}
                <button type="button" onClick={logout} className="lp-btn lp-btn--ghost lp-btn--sm">
                  Đăng xuất
                </button>
              </>
            ) : (
              <Link to="/login" className="lp-btn lp-btn--ghost lp-btn--sm">
                Đăng nhập
              </Link>
            )}

            <button
              ref={burgerRef}
              type="button"
              className="lp-burger"
              aria-expanded={menuOpen}
              aria-controls="lp-mobile-menu"
              aria-label={menuOpen ? 'Đóng menu' : 'Mở menu'}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X size={22} strokeWidth={1.75} /> : <Menu size={22} strokeWidth={1.75} />}
            </button>
          </div>
        </div>
      </header>

      {menuOpen && (
        <nav ref={sheetRef} className="lp-sheet" id="lp-mobile-menu" aria-label="Menu">
          {navLinks.map((item) => (
            <Fragment key={item.href}>
              <a href={`${base}${item.href}`} onClick={closeMenu}>
                {item.label}
              </a>
            </Fragment>
          ))}
          {isAuthenticated ? (
            <>
              {areaLabel && (
                <Link to={homePathForRole(user?.role)} className="lp-sheet__cta" onClick={closeMenu}>
                  {areaLabel}
                </Link>
              )}
              <button type="button" onClick={logout}>
                Đăng xuất
              </button>
            </>
          ) : (
            <Link to="/login" className="lp-sheet__cta" onClick={closeMenu}>
              Đăng nhập
            </Link>
          )}
        </nav>
      )}
    </>
  )
}
