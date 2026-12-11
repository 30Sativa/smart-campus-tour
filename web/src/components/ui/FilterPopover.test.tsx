import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ActiveFilters, FilterPopover } from './FilterPopover'

/**
 * The secondary filter conditions of a list page, behind one pill (Lucian #475
 * + #305). jsdom reports every media query as not matching, so these cover the
 * popover anchored to the pill; the sheet under 640px is the same children in
 * `Drawer`, which has its own cover.
 */
function Popover(props: Partial<Parameters<typeof FilterPopover>[0]> = {}) {
  return (
    <FilterPopover activeCount={0} {...props}>
      <label className="block">
        Khu vực
        <select defaultValue="">
          <option value="">Tất cả</option>
          <option value="a">Khu A</option>
        </select>
      </label>
    </FilterPopover>
  )
}

describe('FilterPopover', () => {
  it('says how many conditions are on and opens the panel on the pill', () => {
    render(<Popover activeCount={2} resultCount={26} resultNoun="đăng ký" />)
    const pill = screen.getByRole('button', { name: 'Lọc, 2 điều kiện đang bật' })
    expect(pill).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(pill)
    const panel = screen.getByRole('dialog', { name: 'Bộ lọc' })
    expect(pill).toHaveAttribute('aria-expanded', 'true')
    expect(pill).toHaveAttribute('aria-controls', panel.id)
    // The page's own control moved into the panel, not a copy of it.
    expect(panel).toContainElement(screen.getByLabelText('Khu vực'))
    // The count is the rows after the fetch, and it closes the panel rather than applying a draft.
    expect(screen.getByRole('button', { name: 'Xem 26 đăng ký' })).toBeEnabled()
    expect(panel).toContainElement(document.activeElement as HTMLElement)
  })

  it('leaves the badge off and names the pill plainly while nothing is on', () => {
    render(<Popover activeCount={0} />)
    expect(screen.getByRole('button', { name: 'Lọc' })).toBeInTheDocument()
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })

  it('opens on ArrowDown, closes on Escape and gives the pill its focus back', () => {
    render(<Popover activeCount={1} resultCount={4} />)
    const pill = screen.getByRole('button', { name: 'Lọc, 1 điều kiện đang bật' })
    fireEvent.keyDown(pill, { key: 'ArrowDown' })
    const panel = screen.getByRole('dialog')

    fireEvent.keyDown(panel, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(pill).toHaveFocus()
  })

  it('steps over a disabled "Đặt lại" so focus still lands in the panel and Escape still closes', () => {
    render(<Popover activeCount={0} onReset={vi.fn()} />)
    const pill = screen.getByRole('button', { name: 'Lọc' })
    fireEvent.click(pill)
    const panel = screen.getByRole('dialog')
    expect(screen.getByRole('button', { name: /Đặt lại/ })).toBeDisabled()
    expect(panel).toContainElement(document.activeElement as HTMLElement)

    fireEvent.keyDown(panel, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(pill).toHaveFocus()
  })

  it('closes on Escape pressed on the pill itself, which Shift+Tab can reach', () => {
    render(<Popover activeCount={1} />)
    const pill = screen.getByRole('button', { name: /^Lọc/ })
    fireEvent.click(pill)
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    pill.focus()
    fireEvent.keyDown(pill, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes on the panel’s own close button', () => {
    render(<Popover activeCount={1} />)
    fireEvent.click(screen.getByRole('button', { name: /^Lọc/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Đóng bộ lọc' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('offers "Đặt lại" only when there is something to reset', () => {
    const onReset = vi.fn()
    const { rerender } = render(<Popover activeCount={0} onReset={onReset} />)
    fireEvent.click(screen.getByRole('button', { name: /^Lọc/ }))
    expect(screen.getByRole('button', { name: /Đặt lại/ })).toBeDisabled()

    rerender(<Popover activeCount={2} onReset={onReset} />)
    fireEvent.click(screen.getByRole('button', { name: /Đặt lại/ }))
    expect(onReset).toHaveBeenCalledOnce()
  })

  it('says "Xong" when the page cannot count yet, and refuses to pretend there are rows when there are none', () => {
    const { rerender } = render(<Popover activeCount={1} />)
    fireEvent.click(screen.getByRole('button', { name: /^Lọc/ }))
    expect(screen.getByRole('button', { name: 'Xong' })).toBeEnabled()

    rerender(<Popover activeCount={1} resultCount={0} />)
    expect(screen.getByRole('button', { name: 'Không có kết quả phù hợp' })).toBeDisabled()
  })
})

describe('ActiveFilters', () => {
  const condition = (id: string, label: string) => ({ id, label, onRemove: vi.fn() })

  it('draws nothing while no condition is on', () => {
    const { container } = render(<ActiveFilters conditions={[]} onClearAll={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('prints each condition with its figure and drops only the one asked for', () => {
    const keyword = { ...condition('kw', 'Từ khóa: abc'), hint: 'còn 26' }
    const area = condition('area', 'Khu vực: Khu A')
    render(<ActiveFilters conditions={[keyword, area]} />)
    const row = screen.getByLabelText('Điều kiện đang áp dụng')
    expect(row).toHaveTextContent('Từ khóa: abc')
    expect(row).toHaveTextContent('còn 26')

    fireEvent.click(screen.getByRole('button', { name: 'Bỏ điều kiện Khu vực: Khu A' }))
    expect(area.onRemove).toHaveBeenCalledOnce()
    expect(keyword.onRemove).not.toHaveBeenCalled()
  })

  it('offers "Xóa bộ lọc" only once dropping them one at a time is the longer way', () => {
    const onClearAll = vi.fn()
    const { rerender } = render(<ActiveFilters conditions={[condition('a', 'A')]} onClearAll={onClearAll} />)
    expect(screen.queryByRole('button', { name: 'Xóa bộ lọc' })).not.toBeInTheDocument()

    rerender(<ActiveFilters conditions={[condition('a', 'A'), condition('b', 'B')]} onClearAll={onClearAll} />)
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }))
    expect(onClearAll).toHaveBeenCalledOnce()
  })
})
