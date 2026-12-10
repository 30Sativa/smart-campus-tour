import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { CalendarDays, LayoutDashboard } from 'lucide-react'
import { MemoryRouter } from 'react-router'
import { CountUp } from './CountUp'
import { Segmented } from './ConsolePrimitives'
import { GroupedSidebar } from './GroupedSidebar'
import { useHeightTween, useSwapIn } from './console-motion'

function motion(allowed: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
    matches: query.includes(allowed ? 'no-preference' : ': reduce'), media: query, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  }))
}

afterEach(() => vi.restoreAllMocks())

describe('CountUp', () => {
  it('prints the final figure straight away under reduced motion', () => {
    motion(false)
    render(<p data-testid="figure"><CountUp value={42} /></p>)
    expect(screen.getByTestId('figure')).toHaveTextContent('42')
  })

  it('counts from zero to the figure when motion is allowed and ends on the exact value', async () => {
    motion(true)
    render(<p data-testid="figure"><CountUp value={42} /></p>)
    expect(screen.getByTestId('figure')).toHaveTextContent('0')
    await waitFor(() => expect(screen.getByTestId('figure')).toHaveTextContent('42'), { timeout: 2000 })
  })
})

describe('Segmented', () => {
  it('slides one pill under the view in force and keeps exactly one pressed', () => {
    function Views() {
      const [view, setView] = useState<'week' | 'list'>('week')
      return <Segmented label="Kiểu xem" value={view} onChange={setView} options={[{ value: 'week', label: 'Tuần' }, { value: 'list', label: 'Danh sách' }]} />
    }
    const { container } = render(<Views />)
    const marker = container.querySelector<HTMLElement>('[data-segmented-marker]')!
    expect(marker).toHaveAttribute('aria-hidden', 'true')
    expect(marker.style.opacity).toBe('1')

    fireEvent.click(screen.getByRole('button', { name: 'Danh sách' }))
    expect(screen.getByRole('button', { name: 'Danh sách' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Tuần' })).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('GroupedSidebar highlight', () => {
  const entries = [
    { kind: 'link' as const, item: { label: 'Tổng quan', path: '/staff', icon: LayoutDashboard } },
    { kind: 'link' as const, item: { label: 'Lịch Tour', path: '/staff/schedule', icon: CalendarDays } },
  ]
  const sidebar = (look: 'line' | 'soft') => render(
    <MemoryRouter>
      <GroupedSidebar id="nav" label="Điều hành" navLabel="Trang điều hành" homePath="/staff" subtitle="Staff" entries={entries}
        currentPath="/staff/schedule" onNavigate={vi.fn()} onLogout={vi.fn()} open panelRef={{ current: null }} look={look} />
    </MemoryRouter>,
  )

  it('gives the Staff look one sliding highlight behind the current page', () => {
    const { container } = sidebar('soft')
    expect(container.querySelectorAll('[data-sidebar-marker]')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Lịch Tour' })).toHaveAttribute('aria-current', 'page')
  })

  it('leaves the line look as it was', () => {
    const { container } = sidebar('line')
    expect(container.querySelector('[data-sidebar-marker]')).toBeNull()
  })
})

describe('Swap and height motion', () => {
  function Panel() {
    const [week, setWeek] = useState(1)
    const [open, setOpen] = useState(false)
    const swapRef = useSwapIn<HTMLDivElement>(week, week)
    const heightRef = useHeightTween<HTMLDivElement>(open)
    return <>
      <button type="button" onClick={() => setWeek(value => value + 1)}>Tuần sau</button>
      <button type="button" onClick={() => setOpen(value => !value)}>Mở</button>
      <div ref={swapRef} data-testid="week">Tuần {week}</div>
      <div ref={heightRef} data-testid="body">{open ? 'Chi tiết' : 'Gọn'}</div>
    </>
  }

  it('changes the content at once without leaving inline styles when motion is reduced', () => {
    motion(false)
    render(<Panel />)
    fireEvent.click(screen.getByRole('button', { name: 'Tuần sau' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mở' }))
    expect(screen.getByTestId('week')).toHaveTextContent('Tuần 2')
    expect(screen.getByTestId('week').getAttribute('style')).toBeNull()
    expect(screen.getByTestId('body')).toHaveTextContent('Chi tiết')
    expect(screen.getByTestId('body').getAttribute('style')).toBeNull()
  })

  it('slides the next week in from the side it was paged towards', () => {
    motion(true)
    render(<Panel />)
    fireEvent.click(screen.getByRole('button', { name: 'Tuần sau' }))
    const week = screen.getByTestId('week')
    expect(week.style.opacity).toBe('0')
    expect(week.style.transform).toContain('translate(12px')
  })
})
