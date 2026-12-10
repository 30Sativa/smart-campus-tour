import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { StopButton } from './StopButton'

describe('StopButton (ADR-0091)', () => {
  it('opens on a tap and by keyboard, but not after dragging the camera', () => {
    const onSelect = vi.fn()
    render(<StopButton label="Điểm 2: Thư viện, Đang bầu" onSelect={onSelect}><span>2</span></StopButton>)
    const button = screen.getByRole('button', { name: 'Điểm 2: Thư viện, Đang bầu' })
    expect(button.className).toContain('min-h-11')
    expect(button.className).toContain('min-w-11')

    fireEvent.pointerDown(button, { clientX: 100, clientY: 100 })
    fireEvent.click(button, { clientX: 140, clientY: 100, detail: 1 })
    expect(onSelect).not.toHaveBeenCalled()

    fireEvent.pointerDown(button, { clientX: 100, clientY: 100 })
    fireEvent.click(button, { clientX: 103, clientY: 102, detail: 1 })
    expect(onSelect).toHaveBeenCalledTimes(1)

    fireEvent.click(button, { detail: 0 }) // Enter or Space
    expect(onSelect).toHaveBeenCalledTimes(2)
  })

  it('carries a toggle state and takes no press while disabled, for the vote button on the map', () => {
    const onSelect = vi.fn()
    render(<StopButton label="Đã bầu Thư viện" onSelect={onSelect} pressed disabled><span>Đã bầu</span></StopButton>)
    const button = screen.getByRole('button', { name: 'Đã bầu Thư viện' })
    expect(button).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(button, { detail: 0 })
    expect(onSelect).not.toHaveBeenCalled()
  })
})
