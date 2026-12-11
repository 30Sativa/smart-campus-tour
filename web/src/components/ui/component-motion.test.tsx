import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { Gauge } from 'lucide-react'
import { StatTile } from './ConsolePrimitives'
import { StageTabs } from './StageTabs'
import { SubmitButton } from './SubmitButton'
import { CopyButton } from './CopyButton'
import { useToastStore } from './toast-store'

/**
 * Small component motion (index.css, "Small component motion"): the CSS does
 * the moving, these check that it is triggered when the screen changes and
 * not on every render.
 */
describe('component motion', () => {
  it('replays a stat figure entrance only when its value changes', () => {
    const { rerender } = render(<StatTile icon={Gauge} label="Đang chạy" value={3} />)
    const first = screen.getByText('3')
    expect(first).toHaveClass('ui-value-in')

    rerender(<StatTile icon={Gauge} label="Đang chạy" value={3} hint="cập nhật" />)
    expect(screen.getByText('3')).toBe(first)

    rerender(<StatTile icon={Gauge} label="Đang chạy" value={4} />)
    const next = screen.getByText('4')
    expect(next).not.toBe(first)
    expect(next).toHaveClass('ui-value-in')
  })

  it('pops the count of the chosen stage only', () => {
    const stages = [
      { key: 'pending', label: 'Chờ duyệt', color: '#2563eb', count: 2 },
      { key: 'done', label: 'Đã xong', color: '#16a34a', count: 5 },
    ] as const
    const { rerender } = render(<StageTabs stages={[...stages]} value="pending" onChange={() => {}} label="Giai đoạn" />)
    expect(screen.getByText('2')).toHaveClass('ui-pop')
    expect(screen.getByText('5')).not.toHaveClass('ui-pop')

    rerender(<StageTabs stages={[...stages]} value="done" onChange={() => {}} label="Giai đoạn" />)
    expect(screen.getByText('5')).toHaveClass('ui-pop')
    expect(screen.getByText('2')).not.toHaveClass('ui-pop')
  })
})

/** Lucian #438: idle -> spinning circle -> a check that draws itself -> back to the label. */
describe('SubmitButton', () => {
  afterEach(() => { vi.useRealTimers() })

  it('keeps its name through all three phases and says in words that it is working', () => {
    const { rerender } = render(<SubmitButton busy={false}>Lưu thay đổi</SubmitButton>)
    const button = screen.getByRole('button', { name: 'Lưu thay đổi' })
    expect(button).not.toHaveAttribute('aria-busy')
    expect(button.querySelector('.ui-draw')).toBeNull()

    rerender(<SubmitButton busy>Lưu thay đổi</SubmitButton>)
    // The spinner is drawn for the eye only, so the live region carries it.
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button).toBeDisabled()
    expect(button).toHaveAccessibleName('Lưu thay đổi')
    expect(screen.getByRole('status')).toHaveTextContent('Đang lưu')

    rerender(<SubmitButton busy={false}>Lưu thay đổi</SubmitButton>)
    expect(button.querySelector('.ui-draw')).not.toBeNull()
    expect(button).toBeEnabled()
    // Nothing is announced on success here: notify() is the one place that says so.
    expect(screen.getByRole('status')).toHaveTextContent('')
  })

  it('grows back out to its label once the check has been seen', () => {
    vi.useFakeTimers()
    const { rerender } = render(<SubmitButton busy>Đổi mật khẩu</SubmitButton>)
    rerender(<SubmitButton busy={false}>Đổi mật khẩu</SubmitButton>)
    const button = screen.getByRole('button', { name: 'Đổi mật khẩu' })
    expect(button.querySelector('.ui-draw')).not.toBeNull()

    act(() => { vi.advanceTimersByTime(1000) })
    expect(button.querySelector('.ui-draw')).toBeNull()
  })
})

/** Lucian #008: the stacked squares turn out as a check draws in, and the button itself is the answer. */
describe('CopyButton', () => {
  const clipboard = (writeText: (text: string) => Promise<void>) => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  }

  it('turns into a check, reads "Đã sao chép" and raises no toast of its own', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    clipboard(writeText)
    render(<CopyButton text="https://campus.test/tour/abc" label="Sao chép link" />)

    fireEvent.click(screen.getByRole('button', { name: 'Sao chép link' }))
    const button = await screen.findByRole('button', { name: 'Đã sao chép' })
    expect(writeText).toHaveBeenCalledWith('https://campus.test/tour/abc')
    expect(button.querySelector('.ui-draw')).not.toBeNull()
    expect(useToastStore.getState().toasts).toHaveLength(0)
  })

  it('reads the value at press time and announces the check on an icon-only button', async () => {
    clipboard(vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined))
    let value = 'first'
    render(<CopyButton text={() => value} ariaLabel="Sao chép mật khẩu" />)
    value = 'second'

    fireEvent.click(screen.getByRole('button', { name: 'Sao chép mật khẩu' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Đã sao chép')
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('second')
  })

  it('tells the reader to copy by hand when the browser refuses', async () => {
    clipboard(vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error('denied')))
    render(<CopyButton text="abc" label="Sao chép" />)

    fireEvent.click(screen.getByRole('button', { name: 'Sao chép' }))
    await vi.waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1))
    expect(useToastStore.getState().toasts[0]).toMatchObject({ tone: 'error', title: 'Chưa sao chép được' })
    expect(screen.getByRole('button', { name: 'Sao chép' })).toBeInTheDocument()
  })
})
