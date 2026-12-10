import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { Clock3, CircleCheck } from 'lucide-react'
import { MemoryRouter } from 'react-router'
import { StatTile } from '../../components/ui/ConsolePrimitives'
import { FilterStrip, SlidingSwitch, TechnicalPage } from './TechnicalUi'
import { resetSeenPages, revealPage } from './technical-motion'

function page() {
  const root = document.createElement('div')
  root.innerHTML = '<h1>POI</h1><section>Danh sách</section>'
  document.body.append(root)
  return root
}

function reducedMotion(reduce: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
    matches: reduce && query.includes('reduce'), media: query, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  }))
}

describe('Technical page reveal', () => {
  beforeEach(() => { resetSeenPages(); reducedMotion(false) })
  afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = '' })

  it('settles the blocks one by one on the first visit and only fades the page on a return visit', () => {
    const first = page()
    const stopFirst = revealPage(first, '/technical/pois')
    expect((first.children[0] as HTMLElement).style.opacity).toBe('0')
    expect(first.style.opacity).toBe('')
    stopFirst()

    const again = page()
    const stopAgain = revealPage(again, '/technical/pois')
    expect((again.children[0] as HTMLElement).style.opacity).toBe('')
    expect(again.style.opacity).toBe('0')
    stopAgain()
    expect(again.style.opacity).toBe('')
  })

  it('only fades with reduced motion, even on the first visit', () => {
    reducedMotion(true)
    const root = page()
    const stop = revealPage(root, '/technical/maps')
    expect((root.children[0] as HTMLElement).style.transform).toBe('')
    expect(root.style.opacity).toBe('0')
    stop()
  })

  it('keeps the page in the accessibility tree while it settles', () => {
    render(<MemoryRouter><TechnicalPage><h1>Bản đồ</h1><p>Phiên bản đã tải lên</p></TechnicalPage></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Bản đồ' })).toBeInTheDocument()
  })
})

describe('Sliding markers', () => {
  it('moves the filter bar to the tile in force and keeps one tile pressed', () => {
    function Strip() {
      const [filter, setFilter] = useState('pending')
      return <FilterStrip label="Lọc" selected={filter} columns="sm:grid-cols-2">
        <StatTile icon={Clock3} label="Chờ" value={2} onClick={() => setFilter('pending')} pressed={filter === 'pending'} />
        <StatTile icon={CircleCheck} label="Đã đạt" value={5} onClick={() => setFilter('passed')} pressed={filter === 'passed'} />
      </FilterStrip>
    }
    const { container } = render(<Strip />)
    const marker = container.querySelector<HTMLElement>('[data-filter-marker]')!
    expect(marker).toHaveAttribute('aria-hidden', 'true')
    expect(marker.style.opacity).toBe('1')

    fireEvent.click(screen.getByRole('button', { name: 'Đã đạt: 5' }))
    expect(screen.getByRole('button', { name: 'Đã đạt: 5' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Chờ: 2' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('switches the view and says which one is shown', () => {
    const onChange = vi.fn()
    render(<SlidingSwitch label="Lọc theo tình trạng sử dụng" value="active" onChange={onChange}
      options={[{ value: 'active', label: 'Đang dùng' }, { value: 'retired', label: 'Ngừng sử dụng' }]} />)
    expect(screen.getByRole('button', { name: 'Đang dùng' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Ngừng sử dụng' }))
    expect(onChange).toHaveBeenCalledWith('retired')
  })
})
