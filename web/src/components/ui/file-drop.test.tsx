import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useFileDrop } from './file-drop'

/**
 * The drop target behind every upload field (Lucian #032). What matters is the
 * depth counter: `dragenter` and `dragleave` fire again for each child under
 * the pointer, so a target that let go on the first leave would flicker.
 */
function Zone({ onFiles, disabled = false }: { onFiles: (files: File[]) => void; disabled?: boolean }) {
  const { over, dropProps } = useFileDrop({ disabled, onFiles })
  return (
    <div data-testid="zone" {...dropProps}>
      <span data-testid="state">{over ? 'over' : 'idle'}</span>
      <button type="button" data-testid="child">Chọn tệp</button>
    </div>
  )
}

const file = (name: string) => new File(['x'], name, { type: 'image/png' })
const state = () => screen.getByTestId('state').textContent

describe('useFileDrop', () => {
  it('holds the target while a file crosses a child and lets go only after the last leave', () => {
    render(<Zone onFiles={vi.fn()} />)
    const zone = screen.getByTestId('zone')
    fireEvent.dragEnter(zone)
    expect(state()).toBe('over')

    // Entering the button inside it does not mean the file left the target.
    fireEvent.dragEnter(screen.getByTestId('child'))
    fireEvent.dragLeave(screen.getByTestId('child'))
    expect(state()).toBe('over')

    fireEvent.dragLeave(zone)
    expect(state()).toBe('idle')
  })

  it('hands over what was dropped, in the order the browser reports it, and lets the outline go', () => {
    const onFiles = vi.fn()
    render(<Zone onFiles={onFiles} />)
    const zone = screen.getByTestId('zone')
    fireEvent.dragEnter(zone)
    const dropped = [file('a.png'), file('b.png')]
    fireEvent.drop(zone, { dataTransfer: { files: dropped } })
    expect(onFiles).toHaveBeenCalledWith(dropped)
    expect(state()).toBe('idle')
  })

  it('says nothing was dropped when the browser reports no file', () => {
    const onFiles = vi.fn()
    render(<Zone onFiles={onFiles} />)
    fireEvent.drop(screen.getByTestId('zone'), { dataTransfer: { files: [] } })
    expect(onFiles).not.toHaveBeenCalled()
  })

  it('takes nothing and never lights up while the field is disabled', () => {
    const onFiles = vi.fn()
    render(<Zone onFiles={onFiles} disabled />)
    const zone = screen.getByTestId('zone')
    fireEvent.dragEnter(zone)
    expect(state()).toBe('idle')
    fireEvent.drop(zone, { dataTransfer: { files: [file('a.png')] } })
    expect(onFiles).not.toHaveBeenCalled()
  })
})
