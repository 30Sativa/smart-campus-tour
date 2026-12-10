import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import RepRegisterPage from '../../routes/representative/RepRegisterPage'
import { useAuthStore } from '../../stores/auth-store'
import type { RegistrationInput, RepresentativeRegistration, RepresentativeTour } from './api/types'

const version = 'AAAAAAAAAAE='
const nextVersion = 'AAAAAAAAAAI='
let tour: RepresentativeTour
let registration: RepresentativeRegistration
let existing: boolean
let lookupFailure: boolean
let createFailure: boolean
let updateFailure: boolean
let writes: { method: string; body: unknown; key: string | null }[]
let clients: QueryClient[]
function response(data: unknown, status = 200, extra: object = {}) {
  return new Response(JSON.stringify({ success: status === 200, message: status === 409 ? 'Dữ liệu đã thay đổi.' : 'OK', data,
    errors: status === 409 ? { code: 'STALE_VERSION', fields: {} } : null, ...extra }), { status })
}
function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, refetchInterval: false }, mutations: { retry: false } } })
  clients.push(client)
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/dai-dien/buoi/:tourId/dang-ky" element={<RepRegisterPage />} />
    <Route path="/dai-dien/dang-ky/:registrationId/sua" element={<RepRegisterPage />} />
    <Route path="/dai-dien/dang-ky/:registrationId" element={<h1>Hồ sơ đã lưu</h1>} />
  </Routes></MemoryRouter></QueryClientProvider>)
  return client
}
async function moveToReview() {
  fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
  await screen.findByLabelText('Chọn file Excel danh sách lời mời')
  fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
  await screen.findByRole('heading', { name: 'Mục đích sử dụng thông tin' })
}
/** Sending opens the personal-data rules; the Representative ticks the box and sends from the popup. */
function sendWithConsent(label: string) {
  fireEvent.click(screen.getByRole('button', { name: label }))
  const dialog = screen.getByRole('dialog', { name: 'Quy định về cung cấp thông tin cá nhân' })
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /Tôi đã đọc và đồng ý/ }))
  fireEvent.click(within(dialog).getByRole('button', { name: `Đồng ý và ${label.toLowerCase()}` }))
}
beforeEach(() => {
  clients = []; writes = []; existing = false; lookupFailure = false; createFailure = false; updateFailure = false
  tour = { id: 'tour', name: 'Buổi tham quan', description: null, scheduledStartAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), state: 'SCHEDULED', rowVersion: version, routeName: 'Tuyến', stops: [], register: { allowed: true, reason: null } }
  registration = {
    summary: { id: 'registration', tourId: 'tour', tourName: tour.name, tourScheduledStartAt: tour.scheduledStartAt, tourState: 'SCHEDULED', schoolName: 'Trường đăng ký', groupName: 'Đoàn đăng ký', state: 'APPROVED', rowCount: 1, submittedAt: tour.scheduledStartAt, updatedAt: tour.scheduledStartAt },
    contactName: 'Người liên hệ', contactEmail: 'contact@example.test', rowVersion: version, tourRowVersion: version, rejectionReason: null, reviewedAt: null,
    roster: [{ id: 'stable-row', rowNumber: 2, rowType: 'INDIVIDUAL', displayName: 'Người nhận', email: 'person@example.test', className: '12A', participationState: 'ACCEPTED', rowVersion: version, invitationRowVersion: version, canRemove: true, canRequestEmailChange: true }],
    allowedActions: { edit: { allowed: true, reason: null }, resubmit: { allowed: false, reason: 'Không áp dụng' }, cancel: { allowed: true, reason: null } },
  }
  useAuthStore.getState().setAuth('test-token', { userId: 'form-owner', username: 'representative', role: 'Representative' })
  vi.stubGlobal('fetch', vi.fn(async (input: string, options?: RequestInit) => {
    const url = new URL(input, 'https://api.example.test')
    const path = url.pathname.replace('/api/representative', '')
    if (options?.method === 'POST' || options?.method === 'PUT') {
      writes.push({ method: options.method, body: JSON.parse(options.body as string), key: new Headers(options.headers).get('Idempotency-Key') })
      if (options.method === 'POST') {
        if (createFailure) { createFailure = false; throw new TypeError('lost response') }
        return response({ id: 'registration' })
      }
      return response(null, updateFailure ? 409 : 200)
    }
    if (path === '/tours/tour') return response(structuredClone(tour))
    if (path === '/registrations/registration') return response(structuredClone(registration))
    if (path === '/registrations') {
      expect(url.searchParams.get('tourId')).toBe('tour')
      expect(url.searchParams.get('size')).toBe('1')
      return lookupFailure ? response(null, 500) : response(existing ? [registration.summary] : [], 200, { pagination: { page: 1, pageSize: 1, totalItems: existing ? 1 : 0, totalPages: 1 } })
    }
    throw new Error('Unexpected path ' + path)
  }))
})
afterEach(() => { clients.forEach(client => client.clear()); useAuthStore.getState().logout(); vi.unstubAllGlobals() })

describe('registration form live intent and version boundaries', () => {
  it('blocks direct creation when the owner already has a registration', async () => {
    existing = true
    renderAt('/dai-dien/buoi/tour/dang-ky')
    expect(await screen.findByRole('heading', { name: 'Bạn đã có đăng ký cho buổi này' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mở đăng ký của tôi' })).toHaveAttribute('href', '/dai-dien/dang-ky/registration')
    expect(screen.queryByLabelText(/Tên trường/)).toBeNull()
  })
  it('does not interpret a failed owner registration lookup as absence', async () => {
    lookupFailure = true
    renderAt('/dai-dien/buoi/tour/dang-ky')
    expect(await screen.findByText('Chưa kiểm tra được đăng ký hiện tại')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Tên trường/)).toBeNull()
    expect(writes).toHaveLength(0)
  })
  it('retries an uncertain create with exactly the same requestId, payload and tour version', async () => {
    createFailure = true
    const client = renderAt('/dai-dien/buoi/tour/dang-ky')
    fireEvent.change(await screen.findByLabelText(/Tên trường/), { target: { value: 'Trường mới' } })
    fireEvent.change(screen.getByLabelText(/Tên đoàn/), { target: { value: 'Đoàn mới' } })
    fireEvent.change(screen.getByLabelText(/Người liên hệ/), { target: { value: 'Liên hệ mới' } })
    fireEvent.change(screen.getByLabelText(/Email liên hệ/), { target: { value: 'new@example.test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
    const body = 'LoaiDong,HoTen,Email,Lop\nCA_NHAN,Người nhận,person@example.test,12A'
    const file = new File([body], 'roster.csv', { type: 'text/csv' })
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(body).buffer })
    fireEvent.change(await screen.findByLabelText('Chọn file Excel danh sách lời mời'), { target: { files: [file] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận sử dụng danh sách này' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
    await screen.findByRole('heading', { name: 'Mục đích sử dụng thông tin' })
    sendWithConsent('Gửi đăng ký')
    expect(await screen.findByText('Lần gửi trước chưa được xác nhận')).toBeInTheDocument()
    tour.rowVersion = nextVersion
    existing = true // The first create may have committed before the response was lost.
    await act(async () => { await client.invalidateQueries({ queryKey: ['representative', 'form-owner'] }) })
    // The uncertain attempt locks the draft: the rules stay agreed and the retry sends without asking again.
    expect(screen.getByRole('button', { name: 'Đọc quy định về thông tin cá nhân' })).toBeDisabled()
    expect(screen.getByText('Bạn đã đọc và đồng ý quy định về cung cấp thông tin cá nhân.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Thử gửi lại' }))
    expect(await screen.findByRole('heading', { name: 'Hồ sơ đã lưu' })).toBeInTheDocument()
    expect(writes).toHaveLength(2)
    expect(writes[0]).toEqual(writes[1])
    expect(writes[0].key).toBeTruthy()
    expect((writes[0].body as RegistrationInput).expectedTourRowVersion).toBe(version)
  })
  it('opens the personal-data rules on send and sends only after the Representative agrees', async () => {
    renderAt('/dai-dien/dang-ky/registration/sua')
    await screen.findByLabelText(/Tên đoàn/)
    await moveToReview()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('Khi gửi, bạn sẽ đọc và xác nhận quy định về cung cấp thông tin cá nhân.')).toBeInTheDocument()
    const send = screen.getByRole('button', { name: 'Lưu thay đổi' })
    send.focus()
    fireEvent.click(send)
    const dialog = screen.getByRole('dialog', { name: 'Quy định về cung cấp thông tin cá nhân' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription(/thông tin cá nhân của người liên hệ và của học sinh/)
    expect(within(dialog).getByRole('region', { name: 'Nội dung quy định' })).toHaveFocus()
    for (const heading of ['Căn cứ tham chiếu', 'Mục đích thu thập', 'Cam kết của Đại diện', 'Quyền của chủ thể dữ liệu', 'Thời gian lưu trữ'])
      expect(within(dialog).getByRole('heading', { name: heading })).toBeInTheDocument()
    expect(dialog.textContent).not.toMatch(/[–—]/)
    const agree = within(dialog).getByRole('button', { name: 'Đồng ý và lưu thay đổi' })
    expect(agree).toBeDisabled()
    // Escape closes without sending and returns focus to the send button.
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(send).toHaveFocus()
    expect(writes).toHaveLength(0)
    // The rules can be read ahead from the review step; the close button dismisses them.
    fireEvent.click(screen.getByRole('button', { name: 'Đọc quy định về thông tin cá nhân' }))
    fireEvent.click(screen.getByRole('button', { name: 'Đóng quy định' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(writes).toHaveLength(0)
    sendWithConsent('Lưu thay đổi')
    expect(await screen.findByRole('heading', { name: 'Hồ sơ đã lưu' })).toBeInTheDocument()
    expect(writes).toHaveLength(1)
  })
  it('whitelists unchanged accepted rows, preserves snapshot versions and requires explicit reload after 409', async () => {
    updateFailure = true
    tour.scheduledStartAt = new Date(Date.now() + 24 * 3_600_000).toISOString()
    registration.summary.tourScheduledStartAt = tour.scheduledStartAt
    const client = renderAt('/dai-dien/dang-ky/registration/sua')
    fireEvent.change(await screen.findByLabelText(/Tên đoàn/), { target: { value: 'Bản nháp giữ lại' } })
    await moveToReview()
    registration.rowVersion = nextVersion
    registration.tourRowVersion = nextVersion
    await act(async () => { await client.invalidateQueries({ queryKey: ['representative', 'form-owner', 'registration', 'registration'] }) })
    sendWithConsent('Lưu thay đổi')
    const reload = await screen.findByRole('button', { name: 'Tải lại dữ liệu và bắt đầu lại' })
    expect(screen.getByText('Bản nháp giữ lại')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lưu thay đổi' })).toBeDisabled()
    expect(writes).toHaveLength(1)
    expect(writes[0].body).toEqual({ expectedRowVersion: version, input: {
      schoolName: registration.summary.schoolName, groupName: 'Bản nháp giữ lại', contactName: registration.contactName, contactEmail: registration.contactEmail,
      expectedTourRowVersion: version, roster: [{ rowId: 'stable-row', rowNumber: 2, rowType: 'INDIVIDUAL', displayName: 'Người nhận', email: 'person@example.test', className: '12A' }],
    } })
    fireEvent.click(reload)
    await waitFor(() => expect(screen.getByLabelText(/Tên đoàn/)).toHaveValue('Đoàn đăng ký'))
    expect(writes).toHaveLength(1)
  })
})

function upload(body: string) {
  const file = new File([body], 'roster.csv', { type: 'text/csv' })
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(body).buffer })
  fireEvent.change(screen.getByLabelText('Chọn file Excel danh sách lời mời'), { target: { files: [file] } })
}
const csvHeader = 'LoaiDong,HoTen,Email,Lop\n'
const csvLines = (count: number) => Array.from({ length: count }, (_, i) => `CA_NHAN,Người ${i + 1},p${i + 1}@example.test,10A1`).join('\n')

describe('registration form roster capacity feedback (workflow B retest)', () => {
  async function toRosterStep() {
    fireEvent.change(await screen.findByLabelText(/Tên trường/), { target: { value: 'Trường mới' } })
    fireEvent.change(screen.getByLabelText(/Tên đoàn/), { target: { value: 'Đoàn mới' } })
    fireEvent.change(screen.getByLabelText(/Người liên hệ/), { target: { value: 'Liên hệ mới' } })
    fireEvent.change(screen.getByLabelText(/Email liên hệ/), { target: { value: 'new@example.test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
    await screen.findByLabelText('Chọn file Excel danh sách lời mời')
  }
  it('flags an over-capacity file in its preview and clears the seat error once a fitting roster is confirmed', async () => {
    tour.remainingSeats = 4
    renderAt('/dai-dien/buoi/tour/dang-ky')
    await toRosterStep()
    upload(csvHeader + csvLines(5))
    expect(await screen.findByText('Tệp đúng định dạng nhưng có 5 dòng, Tour chỉ còn 4 chỗ cho đoàn của bạn. Bớt dòng rồi chọn lại tệp.')).toBeInTheDocument()
    expect(screen.queryByText(/Tệp hợp lệ/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận sử dụng danh sách này' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Danh sách có 5 dòng, nhưng Tour chỉ còn 4 chỗ')
    upload(csvHeader + csvLines(3))
    expect(await screen.findByText(/Tệp hợp lệ: 3 dòng lời mời/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận sử dụng danh sách này' }))
    await waitFor(() => expect(screen.queryByText(/Danh sách có 5 dòng/)).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
    expect(await screen.findByRole('button', { name: 'Đọc quy định về thông tin cá nhân' })).toBeInTheDocument()
  })
  it('clears the seat error when the Representative drops the file just chosen', async () => {
    tour.remainingSeats = 1
    renderAt('/dai-dien/buoi/tour/dang-ky')
    await toRosterStep()
    upload(csvHeader + csvLines(2))
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận sử dụng danh sách này' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Danh sách có 2 dòng')
    upload(csvHeader + csvLines(1))
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ tệp vừa chọn' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('counts the seats this registration already holds when editing', async () => {
    tour.remainingSeats = 1
    renderAt('/dai-dien/dang-ky/registration/sua')
    fireEvent.click(await screen.findByRole('button', { name: 'Tiếp tục' }))
    await screen.findByLabelText('Chọn file Excel danh sách lời mời')
    const kept = 'CA_NHAN,Người nhận,person@example.test,12A\n'
    upload(csvHeader + kept + csvLines(2))
    expect(await screen.findByText('Tệp đúng định dạng nhưng có 3 dòng, Tour chỉ còn 2 chỗ cho đoàn của bạn. Bớt dòng rồi chọn lại tệp.')).toBeInTheDocument()
    upload(csvHeader + kept + csvLines(1))
    expect(await screen.findByText(/Tệp hợp lệ: 2 dòng lời mời/)).toBeInTheDocument()
  })
  it('updates seats and clears an obsolete capacity error without losing the accepted roster or contact draft', async () => {
    tour.capacity = 4
    tour.remainingSeats = 1
    const client = renderAt('/dai-dien/buoi/tour/dang-ky')
    await toRosterStep()
    upload(csvHeader + csvLines(2))
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận sử dụng danh sách này' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tour chỉ còn 1 chỗ')

    tour = { ...tour, capacity: 8, remainingSeats: 5, rowVersion: nextVersion }
    await act(async () => { await client.invalidateQueries({ queryKey: ['representative', 'form-owner', 'tour', 'tour'] }) })
    expect(await screen.findByText('Còn 5/8 chỗ')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(/Đã xác nhận 2 dòng lời mời/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
    expect(await screen.findByText('Trường mới')).toBeInTheDocument()
    expect(screen.getByText('Đoàn mới')).toBeInTheDocument()
    expect(screen.getByText('new@example.test')).toBeInTheDocument()
    expect(screen.getByText('p1@example.test')).toBeInTheDocument()
  })
  it('refreshes the pending file preview when Staff reduces the capacity', async () => {
    tour.capacity = 6
    tour.remainingSeats = 4
    const client = renderAt('/dai-dien/buoi/tour/dang-ky')
    await toRosterStep()
    upload(csvHeader + csvLines(3))
    expect(await screen.findByText(/Tệp hợp lệ: 3 dòng lời mời/)).toBeInTheDocument()
    tour = { ...tour, capacity: 4, remainingSeats: 2, rowVersion: nextVersion }
    await act(async () => { await client.invalidateQueries({ queryKey: ['representative', 'form-owner', 'tour', 'tour'] }) })
    expect(await screen.findByText('Tệp đúng định dạng nhưng có 3 dòng, Tour chỉ còn 2 chỗ cho đoàn của bạn. Bớt dòng rồi chọn lại tệp.')).toBeInTheDocument()
    expect(screen.getByText('Còn 2/4 chỗ')).toBeInTheDocument()
    expect(screen.getByText('p1@example.test')).toBeInTheDocument()
  })
  it('tells the Representative what stays editable after sending', async () => {
    renderAt('/dai-dien/buoi/tour/dang-ky')
    expect(await screen.findByText(/Sau khi gửi, bạn vẫn sửa được danh sách tới hạn thêm dòng\. Dòng đã duyệt muốn đổi email thì gửi yêu cầu đổi email\./)).toBeInTheDocument()
  })
  it('links to the email change request only while an active registration has an accepted row', async () => {
    renderAt('/dai-dien/dang-ky/registration/sua')
    fireEvent.click(await screen.findByRole('button', { name: 'Tiếp tục' }))
    await screen.findByLabelText('Chọn file Excel danh sách lời mời')
    expect(screen.getByRole('link', { name: 'Yêu cầu đổi email dòng đã chấp nhận' })).toHaveAttribute('href', '/dai-dien/dang-ky/registration?tab=email-change')
  })
  it('does not offer an email change when resubmitting a cancelled registration', async () => {
    registration.summary.state = 'CANCELLED'
    registration.roster = registration.roster.map(row => ({ ...row, participationState: 'REMOVED', canRemove: false, canRequestEmailChange: false }))
    registration.allowedActions = { edit: { allowed: false, reason: 'Đăng ký đã hủy.' }, resubmit: { allowed: true, reason: null }, cancel: { allowed: false, reason: 'Đăng ký đã hủy.' } }
    renderAt('/dai-dien/dang-ky/registration/sua')
    expect(await screen.findByRole('heading', { name: 'Đăng ký lại' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }))
    await screen.findByLabelText('Chọn file Excel danh sách lời mời')
    expect(screen.queryByRole('link', { name: 'Yêu cầu đổi email dòng đã chấp nhận' })).toBeNull()
  })
  it('does not offer an email change while no row is accepted yet', async () => {
    registration.summary.state = 'SUBMITTED'
    registration.roster = registration.roster.map(row => ({ ...row, participationState: 'PENDING', canRequestEmailChange: false }))
    renderAt('/dai-dien/dang-ky/registration/sua')
    fireEvent.click(await screen.findByRole('button', { name: 'Tiếp tục' }))
    await screen.findByLabelText('Chọn file Excel danh sách lời mời')
    expect(screen.queryByRole('link', { name: 'Yêu cầu đổi email dòng đã chấp nhận' })).toBeNull()
  })
})
