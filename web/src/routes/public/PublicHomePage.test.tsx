import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PublicHomePage from './PublicHomePage'
import { useAuthStore } from '../../stores/auth-store'
import { useThemeStore } from '../../stores/theme-store'

describe('PublicHomePage', () => {
  // jsdom has no SVG path geometry. Exercise the real reduced-motion path for
  // these content/navigation checks; motion helpers have their own tests.
  beforeEach(() => {
    const matchMedia = window.matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ ...matchMedia(query), matches: query === '(prefers-reduced-motion: reduce)' }))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    useAuthStore.setState({ accessToken: null, user: null, isAuthenticated: false })
    useThemeStore.setState({ theme: 'light' })
    document.documentElement.classList.remove('dark')
    delete document.documentElement.dataset.themeWave
    Reflect.deleteProperty(document, 'startViewTransition')
  })

  const renderPage = () => render(
    <MemoryRouter>
      <PublicHomePage />
    </MemoryRouter>,
  )

  it('sends a signed-out visitor to sign in, not to a removed visitor route', () => {
    renderPage()

    expect(screen.getAllByText(/CampusTour/i)[0]).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Đăng nhập$/i })).toHaveAttribute('href', '/login')

    expect(screen.getByRole('link', { name: /Xem hành trình/i })).toHaveAttribute('href', '#quy-trinh')
    // The closing action still enters through sign-in until a public route exists.
    const primaryCtas = screen.getAllByRole('link', { name: /Đăng nhập đại diện/i })
    expect(primaryCtas.length).toBeGreaterThan(0)
    primaryCtas.forEach((cta) => expect(cta).toHaveAttribute('href', '/login'))

    expect(screen.queryAllByRole('link').some((link) => ['/tours', '/my-bookings', '/register'].includes(link.getAttribute('href') ?? ''))).toBe(false)
  })

  it('sends an operator to operations, not to administration', () => {
    useAuthStore.setState({
      accessToken: 'mock-token',
      isAuthenticated: true,
      user: { userId: 'user-2', username: 'operator', role: 'TourOperator' },
    })

    renderPage()

    expect(screen.getAllByRole('link', { name: /^Điều hành$/ })[0]).toHaveAttribute('href', '/staff')
    expect(screen.getByRole('link', { name: /Vào trang điều hành/i })).toHaveAttribute('href', '/staff')
    expect(screen.queryByRole('link', { name: /^Quản trị$/ })).toBeNull()
  })

  it('sends an admin to administration', () => {
    useAuthStore.setState({
      accessToken: 'mock-token',
      isAuthenticated: true,
      user: { userId: 'user-1', username: 'admin', role: 'Admin' },
    })

    renderPage()

    expect(screen.getByRole('link', { name: /Vào trang quản trị/i })).toHaveAttribute('href', '/admin')
    expect(screen.queryByRole('link', { name: /^Điều hành$/ })).toBeNull()
  })

  it('gives every signed-in role the same name, area button and sign-out in the navigation', () => {
    const roles = [
      { role: 'Staff', label: 'Điều hành', href: '/staff' },
      { role: 'Admin', label: 'Quản trị', href: '/admin' },
      { role: 'TechnicalStaff', label: 'Kỹ thuật', href: '/technical' },
      { role: 'Representative', label: 'Đăng ký đoàn', href: '/dai-dien' },
    ]
    for (const { role, label, href } of roles) {
      useAuthStore.setState({ accessToken: 'mock-token', isAuthenticated: true, user: { userId: `u-${role}`, username: `acc-${role}`, role } })
      const { unmount } = renderPage()
      const nav = document.getElementById('nav')!
      const area = within(nav).getByRole('link', { name: label })
      expect(area).toHaveAttribute('href', href)
      expect(area).toHaveClass('lp-btn', 'lp-btn--solid')
      // The name is text, not a second way to the same place.
      expect(within(nav).getByText(`acc-${role}`).tagName).toBe('SPAN')
      expect(within(nav).getByRole('button', { name: 'Đăng xuất' })).toBeInTheDocument()
      unmount()
    }
  })

  it('keeps the section anchors the navigation points at', () => {
    renderPage()

    for (const id of ['quy-trinh', 'trai-nghiem', 'gioi-thieu', 'cong-nghe', 'dat-tour', 'lien-he']) {
      expect(document.getElementById(id)).not.toBeNull()
    }
  })

  it('explains the remote tour without suggesting students follow the robot in person', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: /Cả lớp cùng khám phá/i })).toBeInTheDocument()
    expect(screen.getAllByText(/bản đồ 2D và trợ lý AI riêng/i).length).toBeGreaterThan(0)
    expect(screen.getByRole('img', { name: /Sân trong Trường Đại học FPT/i })).toBeInTheDocument()
    expect(document.querySelectorAll('#quy-trinh h3')).toHaveLength(3)
    expect(screen.getByText(/Tuyến tham quan minh họa/i)).toBeInTheDocument()
  })

  it('tells students they join from the email invitation with a personal code, never a group code', () => {
    renderPage()
    expect(screen.getByText('Học sinh mở link trong email lời mời và nhập mã truy cập cá nhân. Không cần tài khoản.')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/mã đoàn/i)
  })

  it('serves the pictures as WebP at two widths, the hero eager and the rest lazy', () => {
    const { container } = renderPage()
    const pictures = Array.from(container.querySelectorAll<HTMLImageElement>('img[src^="/images/home-3d/"]'))
    expect(pictures.map((img) => img.getAttribute('src'))).toEqual([
      '/images/home-3d/hero-robot-v3-1600.webp',
      '/images/home-3d/courtyard-1200.webp',
      '/images/home-3d/student-1200.webp',
      '/images/home-3d/aerial-860.webp',
      '/images/home-3d/closing-smartbus-1600.webp',
    ])
    for (const img of pictures) {
      expect(img.getAttribute('srcset')?.split(',')).toHaveLength(2)
      expect(img.getAttribute('sizes')).toBeTruthy()
    }
    const [hero, ...below] = pictures
    expect(hero).toHaveAccessibleName(/SmartBus.*kính VR/i)
    expect(hero).not.toHaveAttribute('loading')
    expect(hero).toHaveAttribute('fetchpriority', 'high')
    below.forEach((img) => expect(img).toHaveAttribute('loading', 'lazy'))
  })

  it('reveals the new theme from the theme button when view transitions are available', async () => {
    let finish: (() => void) | undefined
    const startViewTransition = vi.fn((update: () => void) => {
      update()
      return { finished: new Promise<void>((resolve) => { finish = resolve }) }
    })
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: startViewTransition,
    })
    document.documentElement.classList.add('light')
    renderPage()
    // Enable motion for the theme interaction after the static page mounted.
    vi.mocked(window.matchMedia).mockRestore()

    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang giao diện tối' }))

    expect(startViewTransition).toHaveBeenCalledOnce()
    expect(useThemeStore.getState().theme).toBe('dark')
    expect(document.documentElement).toHaveClass('dark')
    expect(document.documentElement).toHaveAttribute('data-theme-wave')
    expect(document.documentElement.style.getPropertyValue('--theme-wave-radius')).not.toBe('')

    finish?.()
    await waitFor(() => expect(document.documentElement).not.toHaveAttribute('data-theme-wave'))
  })

  it('skips straight to the page content from the first Tab stop', () => {
    renderPage()
    const skip = screen.getByRole('link', { name: 'Đến nội dung chính' })
    expect(skip).toHaveAttribute('href', '#lp-main')
    fireEvent.click(skip)
    expect(document.activeElement).toBe(screen.getByRole('main'))
  })

  it('treats the open mobile menu like a dialog: focus inside, page behind inert, Escape back to the burger', () => {
    renderPage()
    const burger = screen.getByRole('button', { name: 'Mở menu' })
    fireEvent.click(burger)
    const menu = screen.getByRole('navigation', { name: 'Menu' })
    const items = within(menu).getAllByRole('link')
    expect(document.activeElement).toBe(items[0])
    expect(screen.getByRole('main', { hidden: true })).toHaveAttribute('inert')

    // Shift+Tab from the first link goes to the burger, then wraps to the last item in the menu.
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(burger)
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(items.at(-1))
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.activeElement).toBe(burger)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('navigation', { name: 'Menu' })).not.toBeInTheDocument()
    expect(screen.getByRole('main')).not.toHaveAttribute('inert')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Mở menu' }))
  })
})
