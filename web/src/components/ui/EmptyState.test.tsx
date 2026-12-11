import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { EmptyState } from './EmptyState'

describe('EmptyState', () => {
  it('says there is nothing yet and offers the next step', () => {
    render(<EmptyState variant="empty" title="Chưa có Tour nào hôm nay" description="Tour mới sẽ hiện ở đây." action={<a href="/staff/schedule">Xem lịch</a>} />)
    const box = screen.getByRole('status')
    expect(box).toHaveTextContent('Chưa có Tour nào hôm nay')
    expect(box).toHaveTextContent('Tour mới sẽ hiện ở đây.')
    expect(screen.getByRole('link', { name: 'Xem lịch' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xóa bộ lọc' })).not.toBeInTheDocument()
  })

  it('says a search or filter hid every row, with a way to clear it', () => {
    const onClear = vi.fn()
    render(<EmptyState variant="noMatch" onClear={onClear} />)
    expect(screen.getByRole('status')).toHaveTextContent('Không có kết quả phù hợp')
    expect(screen.getByRole('status')).toHaveTextContent('Thử từ khóa khác hoặc bỏ bớt bộ lọc.')
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }))
    expect(onClear).toHaveBeenCalledOnce()
  })

  it('lets a screen word its own no-match message', () => {
    render(<EmptyState variant="noMatch" title="Không có Tour khớp với “abc”" />)
    expect(screen.getByRole('status')).toHaveTextContent('Không có Tour khớp với “abc”')
  })

  // Lucian #092: instead of one "Xóa bộ lọc", the conditions are listed so one can go at a time.
  it('offers to drop one condition at a time, with the rows it is hiding where the page can count them', () => {
    const keyword = { id: 'kw', label: 'Từ khóa: abc', hint: 'còn 26', onRemove: vi.fn() }
    const area = { id: 'area', label: 'Khu vực: Khu A', onRemove: vi.fn() }
    render(<EmptyState variant="noMatch" conditions={[keyword, area]} onClear={vi.fn()} />)

    expect(screen.getByRole('status')).toHaveTextContent('Bỏ một điều kiện dưới đây để thấy kết quả.')
    // A page that filters on the server has no figure to offer, so the row says what the press does.
    expect(screen.getByRole('button', { name: 'Bỏ điều kiện Khu vực: Khu A' })).toHaveTextContent('Bỏ điều kiện này')
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ điều kiện Từ khóa: abc, còn 26' }))
    expect(keyword.onRemove).toHaveBeenCalledOnce()
    expect(area.onRemove).not.toHaveBeenCalled()
    // "Xóa bộ lọc" stays for everything at once.
    expect(screen.getByRole('button', { name: 'Xóa bộ lọc' })).toBeInTheDocument()
  })

  it('lists three conditions at most, so the empty state does not read as a second filter panel', () => {
    const condition = (id: string) => ({ id, label: `Điều kiện ${id}`, onRemove: vi.fn() })
    render(<EmptyState variant="noMatch" conditions={['1', '2', '3', '4'].map(condition)} />)
    expect(screen.getAllByRole('button', { name: /^Bỏ điều kiện/ })).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Bỏ điều kiện Điều kiện 4' })).not.toBeInTheDocument()
  })

  it('keeps the plain advice when the page passes no condition', () => {
    render(<EmptyState variant="noMatch" conditions={[]} />)
    expect(screen.getByRole('status')).toHaveTextContent('Thử từ khóa khác hoặc bỏ bớt bộ lọc.')
  })

  it('uses the muted text class for the supporting line', () => {
    render(<EmptyState variant="empty" title="Chưa có robot" description="Kỹ thuật thêm robot." />)
    expect(screen.getByText('Kỹ thuật thêm robot.')).toHaveClass('text-muted')
  })
})
