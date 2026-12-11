import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { RepresentativeRegistration, RepresentativeRosterRow } from '../api/types'
import { RegistrationRows } from './RegistrationRows'

const row = (n: number, overrides: Partial<RepresentativeRosterRow> = {}) => ({
  id: `row-${n}`, rowNumber: n, rowType: 'INDIVIDUAL', displayName: `Học sinh ${n}`, email: `hs${n}@example.test`, className: '11A1',
  rowVersion: 'v1', participationState: 'ACCEPTED', reviewReason: null, reviewedAt: '2026-12-02T10:04:00Z', canRequestEmailChange: true, ...overrides,
}) as RepresentativeRosterRow
const registration = (roster: RepresentativeRosterRow[]) => ({ summary: { id: 'reg' }, rowVersion: 'rv', tourRowVersion: 'trv', roster }) as unknown as RepresentativeRegistration
const renderRows = (roster: RepresentativeRosterRow[]) => render(<MemoryRouter><RegistrationRows registration={registration(roster)} emailLink={id => `/doi-email/${id}`} invitationsLink="/loi-moi" /></MemoryRouter>)
const bodyRows = () => within(screen.getByRole('table', { name: 'Danh sách lời mời' })).getAllByRole('row').slice(1)

describe('RegistrationRows', () => {
  it('explains an accepted result once above the table instead of on every row', () => {
    renderRows([row(1), row(2), row(3)])
    const notes = screen.getByRole('list', { name: 'Ý nghĩa kết quả duyệt' })
    expect(within(notes).getAllByRole('listitem')).toHaveLength(1)
    expect(within(notes).getByRole('link', { name: 'tab Lời mời' })).toHaveAttribute('href', '/loi-moi')
    expect(screen.getAllByText(/Quyền truy cập và kết quả gửi email/)).toHaveLength(1)
    expect(screen.getAllByRole('link', { name: 'Yêu cầu đổi email' }).map(link => link.getAttribute('href'))).toEqual(['/doi-email/row-1', '/doi-email/row-2', '/doi-email/row-3'])
  })

  it('keeps a reason Staff stored on its own row and says when none was stored', () => {
    renderRows([row(1, { participationState: 'REJECTED', reviewReason: 'Email trùng với một dòng ở đoàn khác.', canRequestEmailChange: false }), row(2, { participationState: 'REJECTED', canRequestEmailChange: false })])
    expect(screen.queryByRole('list', { name: 'Ý nghĩa kết quả duyệt' })).not.toBeInTheDocument()
    const [withReason, withoutReason] = bodyRows()
    expect(within(withReason).getByText('Email trùng với một dòng ở đoàn khác.')).toBeInTheDocument()
    expect(within(withoutReason).getByText('Không có lý do được lưu.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Yêu cầu đổi email' })).not.toBeInTheDocument()
  })

  it('shows the row type and class beside the name', () => {
    renderRows([row(1, { rowType: 'SHARED_VIEWING', displayName: 'Phòng chiếu khối 11', className: null })])
    const [shared] = bodyRows()
    expect(within(shared).getByText('Điểm xem chung')).toBeInTheDocument()
    expect(within(shared).queryByText(/^Lớp /)).not.toBeInTheDocument()
  })

  it('shows a small roster whole, without search or pages', () => {
    renderRows(Array.from({ length: 10 }, (_, i) => row(i + 1)))
    expect(bodyRows()).toHaveLength(10)
    expect(screen.queryByRole('searchbox', { name: 'Tìm dòng trong danh sách' })).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Trang danh sách lời mời' })).not.toBeInTheDocument()
  })

  it('pages a large roster ten rows at a time', () => {
    renderRows(Array.from({ length: 23 }, (_, i) => row(i + 1)))
    expect(bodyRows()).toHaveLength(10)
    const pages = screen.getByRole('navigation', { name: 'Trang danh sách lời mời' })
    fireEvent.click(within(pages).getByRole('button', { name: 'Trang 3' }))
    expect(bodyRows().map(tr => tr.querySelector('strong')?.textContent)).toEqual(['Học sinh 21', 'Học sinh 22', 'Học sinh 23'])
  })

  it('finds a row by name without accents and returns to the first page', () => {
    const roster = Array.from({ length: 12 }, (_, i) => row(i + 1, i === 11 ? { displayName: 'Nguyễn Đức Anh' } : {}))
    renderRows(roster)
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Trang danh sách lời mời' })).getByRole('button', { name: 'Trang 2' }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm dòng trong danh sách' }), { target: { value: 'nguyen duc' } })
    expect(bodyRows()).toHaveLength(1)
    expect(screen.getByText('Nguyễn Đức Anh')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm dòng trong danh sách' }), { target: { value: 'không có ai' } })
    expect(screen.getByText('Không có dòng khớp "không có ai".')).toBeInTheDocument()
  })
})
