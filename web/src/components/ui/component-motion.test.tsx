import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Gauge } from 'lucide-react'
import { StatTile } from './ConsolePrimitives'
import { StageTabs } from './StageTabs'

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
