import { fireEvent, render, screen } from '@testing-library/react'
import { Camera, MapIcon, MessagesSquare } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { ControlTabs, type ControlTab } from './ControlTabs'

function tabs({ count, alert }: { count?: number; alert?: string | null } = {}): ControlTab[] {
  return [
    { id: 'head', label: 'Đầu camera', icon: Camera, content: <p>Nút xoay</p> },
    { id: 'map', label: 'Bản đồ', icon: MapIcon, alert, content: <p>Bản đồ 3D</p> },
    { id: 'talk', label: 'Trò chuyện', icon: MessagesSquare, count, content: <p>Tin nhắn</p> },
  ]
}

const card = (props: { count?: number; alert?: string | null } = {}) => <ControlTabs label="Bảng điều khiển" tabs={tabs(props)} />
const tab = (name: RegExp) => screen.getByRole('tab', { name })

describe('live console side card', () => {
  it('counts the messages that arrived since the talk was last shown, and forgets them once it is opened', () => {
    const { rerender } = render(card({ count: 0 }))
    expect(tab(/^Trò chuyện$/)).toBeInTheDocument()
    rerender(card({ count: 3 }))
    expect(tab(/Trò chuyện \(có 3 tin mới\)/)).toHaveTextContent('3')
    fireEvent.click(tab(/Trò chuyện/))
    expect(tab(/^Trò chuyện$/)).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(tab(/Đầu camera/))
    expect(tab(/^Trò chuyện$/)).toBeInTheDocument()
    rerender(card({ count: 14 }))
    expect(tab(/Trò chuyện \(có 11 tin mới\)/)).toHaveTextContent('9+')
  })

  it('marks a warning on the map tab, in words, until the map is shown; a warning that comes back is new again', () => {
    const { rerender } = render(card())
    expect(tab(/^Bản đồ$/)).toBeInTheDocument()
    rerender(card({ alert: 'mất tín hiệu vị trí robot' }))
    expect(tab(/Bản đồ \(cảnh báo: mất tín hiệu vị trí robot\)/)).toHaveTextContent('!')
    // Opening the map shows the warning there; leaving it again does not bring the mark back for the same warning.
    fireEvent.click(tab(/Bản đồ/))
    fireEvent.click(tab(/Đầu camera/))
    expect(tab(/^Bản đồ$/)).toBeInTheDocument()
    // A different warning, or the same one after it cleared, is marked again.
    rerender(card({ alert: 'robot chưa định vị' }))
    expect(tab(/Bản đồ \(cảnh báo: robot chưa định vị\)/)).toBeInTheDocument()
    fireEvent.click(tab(/Bản đồ/))
    fireEvent.click(tab(/Đầu camera/))
    rerender(card({ alert: null }))
    rerender(card({ alert: 'robot chưa định vị' }))
    expect(tab(/Bản đồ \(cảnh báo: robot chưa định vị\)/)).toBeInTheDocument()
  })

  it('keeps every panel mounted, showing only the picked one', () => {
    render(card())
    fireEvent.click(tab(/Bản đồ/))
    expect(screen.getByText('Bản đồ 3D')).toBeVisible()
    expect(screen.getByText('Nút xoay')).not.toBeVisible()
    expect(screen.getByText('Tin nhắn')).not.toBeVisible()
  })
})
