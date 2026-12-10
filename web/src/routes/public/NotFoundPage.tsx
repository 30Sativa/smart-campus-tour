import { Link, useLocation } from 'react-router'
import { AREAS, landingPathAfterLogin } from '../../auth/access'
import { buttonClass } from '../../components/ui/ui-classes'
import { usePageTitle } from '../../components/ui/use-page-title'
import { useAuthStore } from '../../stores/auth-store'
import { NotFoundCompass } from '../../features/landing/NotFoundCompass'
import type { PageChoice } from '../../features/landing/closest-pages'
import '../../features/landing/landing.css'

/** Public pages a mistyped address most likely meant. */
const PUBLIC_PAGES: PageChoice[] = [
  { path: '/', label: 'Trang chủ' },
  { path: '/tour', label: 'Vào tour bằng mã mời' },
  { path: '/login', label: 'Đăng nhập' },
  { path: '/ben-trong-robot', label: 'Bên trong robot' },
  { path: '/lai-thu-robot', label: 'Lái thử robot' },
]

/**
 * Shown for an address that no route knows. A signed-in account also gets a
 * way back to its own area; the area pages keep their own "stay inside the
 * area" redirects. The compass card (visitor design layer) suggests the
 * closest real addresses.
 */
export default function NotFoundPage() {
  usePageTitle('Không tìm thấy trang')
  const { pathname } = useLocation()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const role = useAuthStore((state) => state.user?.role)
  const areaPath = isAuthenticated ? landingPathAfterLogin(role) : '/'
  const area = areaPath === '/' ? null : AREAS.find((item) => item.path === areaPath)
  const pages = area ? [...PUBLIC_PAGES, { path: area.path, label: area.label }] : PUBLIC_PAGES

  return (
    <main className="lp flex min-h-svh items-center justify-center bg-[var(--lp-bg)] px-4 py-12 text-[var(--lp-ink)]">
      <div className="w-full max-w-md text-center">
        <img src="/images/logo.png" alt="" width={48} height={48} className="mx-auto mb-6 size-12 object-contain dark:invert" />
        <NotFoundCompass pathname={pathname} pages={pages} />
        <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          <Link to="/" className={buttonClass('primary', 'lg')}>
            Về trang chủ
          </Link>
          {area && (
            <Link to={area.path} className={buttonClass('secondary', 'lg')}>
              Về khu vực {area.label}
            </Link>
          )}
        </div>
      </div>
    </main>
  )
}
