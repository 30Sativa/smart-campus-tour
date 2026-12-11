import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Notice } from './Notice'
import { ActionBar, AutoRefreshToggle, FilterBar, FilterChips, LoadErrorPanel, Pagination, RefreshButton, Segmented } from './ConsolePrimitives'

describe('Notice', () => {
  it('announces warn and danger as an alert, the calm tones as a status, and none when asked', () => {
    const { rerender } = render(<Notice tone="danger">Không lưu được.</Notice>)
    expect(screen.getByRole('alert')).toHaveTextContent('Không lưu được.')
    rerender(<Notice tone="ok">Đã lưu.</Notice>)
    expect(screen.getByRole('status')).toHaveTextContent('Đã lưu.')
    rerender(<Notice tone="warn" role="none">Quy tắc của trang.</Notice>)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByText('Quy tắc của trang.')).toBeInTheDocument()
  })

  it('puts the action at the end of the line', () => {
    render(<Notice tone="warn" action={<button type="button">Thử lại</button>}>Có phiên bản mới hơn.</Notice>)
    expect(screen.getByRole('alert')).toContainElement(screen.getByRole('button', { name: 'Thử lại' }))
  })
})

describe('LoadErrorPanel', () => {
  it('says what failed, how to fix it, and retries on click', () => {
    const onRetry = vi.fn()
    render(<LoadErrorPanel title="Không tải được danh sách robot." onRetry={onRetry} />)
    const panel = screen.getByRole('alert')
    expect(panel).toHaveTextContent('Không tải được danh sách robot.')
    expect(panel).toHaveTextContent('Kiểm tra kết nối với máy chủ rồi thử lại.')
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('hides the description and the retry when there is nothing to retry', () => {
    render(<LoadErrorPanel title="Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." description={null} />)
    expect(screen.getByRole('alert')).toHaveTextContent(/^Phiên đăng nhập đã hết hạn\. Hãy đăng nhập lại\.$/)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('RefreshButton and AutoRefreshToggle', () => {
  it('shows one label at rest and the busy label while it refreshes, disabled meanwhile', () => {
    const onClick = vi.fn()
    const { rerender } = render(<RefreshButton refreshing={false} onClick={onClick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }))
    expect(onClick).toHaveBeenCalledOnce()
    rerender(<RefreshButton refreshing onClick={onClick} />)
    expect(screen.getByRole('button', { name: 'Đang làm mới…' })).toBeDisabled()
    rerender(<RefreshButton refreshing={false} onClick={onClick} label="Cập nhật trạng thái" busyLabel="Đang cập nhật…" disabled />)
    expect(screen.getByRole('button', { name: 'Cập nhật trạng thái' })).toBeDisabled()
  })

  it('states whether auto refresh is on and toggles it', () => {
    const onToggle = vi.fn()
    const { rerender } = render(<AutoRefreshToggle on seconds={15} onToggle={onToggle} />)
    const on = screen.getByRole('button', { name: 'Tự làm mới 15 giây' })
    expect(on).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(on)
    expect(onToggle).toHaveBeenCalledOnce()
    rerender(<AutoRefreshToggle on={false} seconds={15} onToggle={onToggle} />)
    expect(screen.getByRole('button', { name: 'Tự làm mới: Tắt' })).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('Segmented', () => {
  it('marks the chosen option, reports a click and keeps a disabled option out of reach', () => {
    const onChange = vi.fn()
    render(<Segmented label="Chế độ xem lịch" value="week" onChange={onChange} options={[
      { value: 'week', label: 'Tuần' },
      { value: 'day', label: 'Ngày' },
      { value: 'list', label: 'Danh sách', disabled: true, title: 'Chưa có dữ liệu' },
    ]} />)
    const group = screen.getByRole('group', { name: 'Chế độ xem lịch' })
    expect(group).toContainElement(screen.getByRole('button', { name: 'Tuần' }))
    expect(screen.getByRole('button', { name: 'Tuần' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Ngày' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Ngày' }))
    expect(onChange).toHaveBeenCalledWith('day')
    const list = screen.getByRole('button', { name: 'Danh sách' })
    expect(list).toBeDisabled()
    expect(list).toHaveAttribute('title', 'Chưa có dữ liệu')
  })

  it('leaves every option unpressed when nothing is chosen', () => {
    render(<Segmented label="Nhóm Tour" value={null} onChange={() => {}} options={[{ value: 'a', label: 'Sắp tới' }, { value: 'b', label: 'Đã xong' }]} />)
    for (const button of screen.getAllByRole('button')) expect(button).toHaveAttribute('aria-pressed', 'false')
  })
})

// Lucian #019: a check slides out from the left of a chip that is on, so "on" is never colour alone.
describe('FilterChips', () => {
  const options = [{ value: 'all', label: 'Tất cả' }, { value: 'pending', label: 'Chờ duyệt', count: 3 }] as const

  it('marks the one chosen chip, prints its count and reports the chip pressed', () => {
    const onChange = vi.fn()
    render(<FilterChips label="Trạng thái" value="all" onChange={onChange} options={[...options]} />)
    const group = screen.getByRole('group', { name: 'Trạng thái' })
    expect(within(group).getByRole('button', { name: 'Tất cả' })).toHaveAttribute('aria-pressed', 'true')
    const pending = within(group).getByRole('button', { name: /Chờ duyệt/ })
    expect(pending).toHaveAttribute('aria-pressed', 'false')
    expect(pending).toHaveTextContent('3')

    fireEvent.click(pending)
    expect(onChange).toHaveBeenCalledWith('pending')
  })

  it('holds several at once when the page passes values, and toggles the one pressed', () => {
    const onToggle = vi.fn()
    render(<FilterChips label="Khu vực" values={['a', 'b']} onToggle={onToggle} options={[{ value: 'a', label: 'Khu A' }, { value: 'b', label: 'Khu B' }, { value: 'c', label: 'Khu C' }]} />)
    expect(screen.getByRole('button', { name: 'Khu A' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Khu B' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Khu C' })).toHaveAttribute('aria-pressed', 'false')

    // The same handler switches one off, so the page keeps the whole set.
    fireEvent.click(screen.getByRole('button', { name: 'Khu A' }))
    expect(onToggle).toHaveBeenCalledWith('a')
  })
})

describe('FilterBar', () => {
  it('puts the search box, the page chips and the trailing controls in one row', () => {
    render(
      <FilterBar
        search={<input aria-label="Tìm đăng ký" />}
        primary={<button type="button">Chờ duyệt</button>}
        trailing={<button type="button">Lọc</button>}
        conditions={<span>Tour: Tour sáng</span>}
        note="26 trên 48 đăng ký"
      />,
    )
    expect(screen.getByLabelText('Tìm đăng ký')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chờ duyệt' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lọc' })).toBeInTheDocument()
    expect(screen.getByText('Tour: Tour sáng')).toBeInTheDocument()
    expect(screen.getByText('26 trên 48 đăng ký')).toBeInTheDocument()
  })

  it('draws no condition row and no count line when the page has none', () => {
    render(<FilterBar search={<input aria-label="Tìm POI" />} />)
    const bar = screen.getByLabelText('Tìm POI').closest('div')!.parentElement!
    expect(bar.textContent).toBe('')
  })
})

// Lucian #449: one pill slides to the page shown and each slot rolls its figure in.
describe('Pagination', () => {
  const props = { total: 25, pageSize: 10, label: 'Phân trang đăng ký' }

  it('stays out of the way while everything fits on one page', () => {
    render(<Pagination page={1} pageCount={1} total={5} pageSize={10} onPage={vi.fn()} label="Phân trang" />)
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })

  it('says which rows are shown and marks the page the reader is on', () => {
    const onPage = vi.fn()
    const { rerender } = render(<Pagination {...props} page={1} pageCount={3} onPage={onPage} />)
    const nav = screen.getByRole('navigation', { name: 'Phân trang đăng ký' })
    expect(nav).toHaveTextContent('1-10 trên 25')
    expect(screen.getByRole('button', { name: 'Trang 1' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Trang 2' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('button', { name: 'Trang trước' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }))
    expect(onPage).toHaveBeenCalledWith(2)

    rerender(<Pagination {...props} page={3} pageCount={3} onPage={onPage} />)
    expect(nav).toHaveTextContent('21-25 trên 25')
    expect(screen.getByRole('button', { name: 'Trang sau' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Trang 3' })).toHaveAttribute('aria-current', 'page')
  })
})

describe('ActionBar', () => {
  it('sticks to the bottom and keeps the caller classes', () => {
    render(<ActionBar className="tour-create-actions"><button type="submit">Lưu</button></ActionBar>)
    const bar = screen.getByRole('button', { name: 'Lưu' }).parentElement!
    expect(bar.className).toContain('sticky')
    expect(bar.className).toContain('bottom-0')
    expect(bar.className).toContain('tour-create-actions')
  })
})
