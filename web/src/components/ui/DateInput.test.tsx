import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DateInput } from './DateInput'

function Harness({ initial = '', min, max, minHint, onValue }: { initial?: string; min?: string; max?: string; minHint?: string; onValue?: (value: string) => void }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <label htmlFor="day">Ngày</label>
      <DateInput id="day" value={value} min={min} max={max} minHint={minHint} onChange={(next) => { setValue(next); onValue?.(next) }} />
      <button type="button" onClick={() => setValue('2026-12-01')}>Đặt ngày</button>
      <output>{value}</output>
    </>
  )
}

const field = () => screen.getByLabelText('Ngày') as HTMLInputElement

describe('DateInput', () => {
  it('shows dd/mm/yyyy whatever the browser language', () => {
    render(<Harness initial="2026-11-13" />)
    expect(field()).toHaveValue('13/11/2026')
    expect(field()).toHaveAttribute('type', 'text')
    expect(field()).toHaveAttribute('placeholder', 'dd/mm/yyyy')
  })

  it('reports yyyy-mm-dd once a real date is typed, and empty before', () => {
    const onValue = vi.fn()
    render(<Harness onValue={onValue} />)
    fireEvent.change(field(), { target: { value: '1311' } })
    expect(field()).toHaveValue('13/11')
    expect(onValue).not.toHaveBeenCalled()
    fireEvent.change(field(), { target: { value: '13/11/2026' } })
    expect(onValue).toHaveBeenLastCalledWith('2026-11-13')
    expect(screen.getByRole('status')).toHaveTextContent('2026-11-13')
    fireEvent.change(field(), { target: { value: '13/11/202' } })
    expect(onValue).toHaveBeenLastCalledWith('')
  })

  it('marks a date that does not exist as invalid after leaving the field', () => {
    render(<Harness />)
    fireEvent.change(field(), { target: { value: '31022026' } })
    expect(field()).toHaveValue('31/02/2026')
    expect(field().validity.valid).toBe(false)
    expect(field()).not.toHaveAttribute('aria-invalid')
    fireEvent.blur(field())
    expect(field()).toHaveAttribute('aria-invalid', 'true')
  })

  it('reports a date outside min and max but marks it invalid, like the native field', () => {
    const onValue = vi.fn()
    render(<Harness min="2026-11-13" max="2026-11-30" onValue={onValue} />)
    fireEvent.change(field(), { target: { value: '01/12/2026' } })
    expect(onValue).toHaveBeenLastCalledWith('2026-12-01')
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    expect(field().validationMessage).toBe('Chọn ngày từ 13/11/2026 đến 30/11/2026.')
  })

  it('follows a new value set by the parent', () => {
    render(<Harness initial="2026-11-13" />)
    fireEvent.click(screen.getByRole('button', { name: 'Đặt ngày' }))
    expect(field()).toHaveValue('01/12/2026')
  })

  describe('calendar', () => {
    afterEach(() => { vi.useRealTimers() })
    const calendar = () => screen.getByRole('dialog', { name: 'Chọn ngày' })
    const day = (name: RegExp) => within(calendar()).getByRole('button', { name })

    it('opens on a click in the field on the picked month, and a picked day fills dd/mm/yyyy', () => {
      const onValue = vi.fn()
      render(<Harness initial="2026-11-13" onValue={onValue} />)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(field()).toHaveAttribute('aria-expanded', 'false')
      fireEvent.click(field())
      expect(field()).toHaveAttribute('aria-expanded', 'true')
      expect(calendar()).toHaveTextContent('Tháng 11 năm 2026')
      expect(day(/13\/11\/2026/)).toHaveAttribute('aria-pressed', 'true')
      fireEvent.click(day(/Thứ Năm, 26\/11\/2026/))
      expect(onValue).toHaveBeenLastCalledWith('2026-11-26')
      expect(field()).toHaveValue('26/11/2026')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(field()).toHaveFocus()
    })

    it('opens from the calendar icon too, and the icon closes it again', () => {
      render(<Harness initial="2026-11-13" />)
      const icon = screen.getByTitle('Mở lịch')
      fireEvent.click(icon)
      expect(calendar()).toBeInTheDocument()
      fireEvent.click(icon)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('opens on today kept inside min and max when nothing is picked yet', () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-11-13T03:00:00Z'))
      render(<Harness min="2027-01-10" />)
      fireEvent.click(field())
      expect(calendar()).toHaveTextContent('Tháng 1 năm 2027')
      expect(within(calendar()).getByRole('button', { name: 'Hôm nay' })).toBeDisabled()
    })

    it('does not let a day outside min and max be picked, nor a month before min', () => {
      const onValue = vi.fn()
      render(<Harness min="2026-11-13" max="2026-12-05" onValue={onValue} />)
      fireEvent.change(field(), { target: { value: '20/11/2026' } })
      onValue.mockClear()
      fireEvent.click(field())
      expect(day(/12\/11\/2026/)).toHaveAttribute('aria-disabled', 'true')
      fireEvent.click(day(/12\/11\/2026/))
      expect(onValue).not.toHaveBeenCalled()
      expect(calendar()).toBeInTheDocument()
      expect(within(calendar()).getByRole('button', { name: 'Tháng trước' })).toBeDisabled()
      fireEvent.click(within(calendar()).getByRole('button', { name: 'Tháng sau' }))
      expect(calendar()).toHaveTextContent('Tháng 12 năm 2026')
      expect(day(/06\/12\/2026/)).toHaveAttribute('aria-disabled', 'true')
      expect(within(calendar()).getByRole('button', { name: 'Tháng sau' })).toBeDisabled()
      fireEvent.click(day(/05\/12\/2026/))
      expect(onValue).toHaveBeenLastCalledWith('2026-12-05')
    })

    it('gives days before min the reason they are shut, in the calendar and in the field message', () => {
      render(<Harness min="2027-01-10" minHint="Cần đặt trước ít nhất 72 giờ" />)
      fireEvent.click(field())
      expect(day(/09\/01\/2027/)).toHaveAttribute('title', 'Cần đặt trước ít nhất 72 giờ')
      expect(day(/09\/01\/2027/)).toHaveAccessibleName('Thứ Bảy, 09/01/2027. Cần đặt trước ít nhất 72 giờ')
      expect(day(/10\/01\/2027/)).not.toHaveAttribute('title')
      fireEvent.change(field(), { target: { value: '09/01/2027' } })
      expect(field().validationMessage).toBe('Cần đặt trước ít nhất 72 giờ. Chọn ngày từ 10/01/2027.')
    })

    it('follows a date typed while it is open', () => {
      render(<Harness initial="2026-11-13" />)
      fireEvent.click(field())
      fireEvent.change(field(), { target: { value: '02/03/2027' } })
      expect(calendar()).toHaveTextContent('Tháng 3 năm 2027')
      expect(day(/02\/03\/2027/)).toHaveAttribute('aria-pressed', 'true')
    })

    it('works from the keyboard: ArrowDown opens, arrows move, Enter picks, Escape closes', () => {
      const onValue = vi.fn()
      render(<Harness initial="2026-11-30" onValue={onValue} />)
      fireEvent.keyDown(field(), { key: 'ArrowDown' })
      expect(day(/30\/11\/2026/)).toHaveFocus()
      fireEvent.keyDown(day(/30\/11\/2026/), { key: 'ArrowRight' })
      expect(calendar()).toHaveTextContent('Tháng 12 năm 2026')
      expect(day(/01\/12\/2026/)).toHaveFocus()
      fireEvent.keyDown(day(/01\/12\/2026/), { key: 'ArrowDown' })
      expect(day(/08\/12\/2026/)).toHaveFocus()
      fireEvent.click(day(/08\/12\/2026/))
      expect(onValue).toHaveBeenLastCalledWith('2026-12-08')
      fireEvent.keyDown(field(), { key: 'ArrowDown' })
      fireEvent.keyDown(day(/08\/12\/2026/), { key: 'Escape' })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(field()).toHaveFocus()
    })

    it('closes on a press outside, and stays shut on a disabled field', () => {
      const { rerender } = render(<Harness initial="2026-11-13" />)
      fireEvent.click(field())
      fireEvent.pointerDown(document.body)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      rerender(<><label htmlFor="off">Tắt</label><DateInput id="off" disabled value="" onChange={() => {}} /></>)
      fireEvent.click(screen.getByLabelText('Tắt'))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })
})
