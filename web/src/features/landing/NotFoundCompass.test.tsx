import { act, fireEvent, render, screen } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { NotFoundCompass } from './NotFoundCompass'
import { closestPages } from './closest-pages'

const PAGES = [
  { path: '/', label: 'Trang chủ' },
  { path: '/tour', label: 'Vào tour bằng mã mời' },
  { path: '/login', label: 'Đăng nhập' },
  { path: '/lai-thu-robot', label: 'Lái thử robot' },
]

afterEach(() => vi.useRealTimers())

it('ranks the closest real addresses first', () => {
  const matches = closestPages('/lai-thu-rbot', PAGES)
  expect(matches[0].path).toBe('/lai-thu-robot')
  expect(matches[0].score).toBeGreaterThan(.9)
  expect(matches).toHaveLength(3)
  expect(closestPages('/TOUR/', PAGES)[0]).toMatchObject({ path: '/tour', score: 1 })
})

it('retypes the address, rolls to 200 and opens the chosen page', () => {
  vi.useFakeTimers()
  const router = createMemoryRouter([
    { path: '/tour', element: <p>Trang tour</p> },
    { path: '*', element: <NotFoundCompass pathname="/tuor" pages={PAGES} /> },
  ], { initialEntries: ['/tuor'] })
  render(<RouterProvider router={router} />)

  expect(screen.getByRole('heading', { name: 'Không tìm thấy trang' })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Lỗi 404' })).toBeInTheDocument()
  const best = screen.getAllByRole('link')[0]
  expect(best).toHaveAttribute('href', '/tour')

  fireEvent.click(best)
  act(() => { vi.advanceTimersByTime(600) })
  expect(screen.getByRole('img', { name: '200 OK' })).toBeInTheDocument()
  expect(router.state.location.pathname).toBe('/tuor')

  act(() => { vi.advanceTimersByTime(1500) })
  expect(router.state.location.pathname).toBe('/tour')
})
