import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Notice } from './Notice'
import { ActionBar, AutoRefreshToggle, LoadErrorPanel, RefreshButton, Segmented } from './ConsolePrimitives'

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

describe('ActionBar', () => {
  it('sticks to the bottom and keeps the caller classes', () => {
    render(<ActionBar className="tour-create-actions"><button type="submit">Lưu</button></ActionBar>)
    const bar = screen.getByRole('button', { name: 'Lưu' }).parentElement!
    expect(bar.className).toContain('sticky')
    expect(bar.className).toContain('bottom-0')
    expect(bar.className).toContain('tour-create-actions')
  })
})
