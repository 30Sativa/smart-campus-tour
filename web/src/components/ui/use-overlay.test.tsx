import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Modal } from './Drawer'
import { ConfirmationDialog } from './ConfirmationDialog'
import { RouteAnnouncer } from './RouteAnnouncer'
import { usePageTitle } from './use-page-title'

function ModalWithConfirm() {
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Mở</button>
      <Modal open={open} title="Hộp thoại" onClose={() => setOpen(false)} footer={<button type="button" onClick={() => setAsking(true)}>Hỏi lại</button>}>
        <button type="button" onClick={() => setAsking(true)}>Hỏi trong nội dung</button>
        {asking && <ConfirmationDialog open title="Chắc chưa?" description="Mô tả" confirmLabel="Đồng ý" withReason={false} onConfirm={() => setAsking(false)} onCancel={() => setAsking(false)} />}
      </Modal>
    </>
  )
}

describe('useOverlay', () => {
  it('moves focus in, keeps Tab inside, locks the page scroll and gives focus back on close', () => {
    render(<ModalWithConfirm />)
    const opener = screen.getByRole('button', { name: 'Mở' })
    opener.focus()
    fireEvent.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Hộp thoại' })
    expect(document.activeElement).toBe(dialog)
    expect(document.body.style.overflow).toBe('hidden')

    const last = screen.getByRole('button', { name: 'Hỏi lại' })
    last.focus()
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Đóng' }))
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')
    expect(document.activeElement).toBe(opener)
  })

  it('places a nested confirmation outside the modal and restores focus without closing the modal', () => {
    render(<ModalWithConfirm />)
    fireEvent.click(screen.getByRole('button', { name: 'Mở' }))
    const modal = screen.getByRole('dialog', { name: 'Hộp thoại' })
    const opener = screen.getByRole('button', { name: 'Hỏi trong nội dung' })
    opener.focus()
    fireEvent.click(opener)
    const confirmation = screen.getByRole('dialog', { name: 'Chắc chưa?' })
    expect(modal).not.toContainElement(confirmation)
    expect(confirmation).toHaveFocus()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Chắc chưa?' })).not.toBeInTheDocument()
    expect(modal).toBeInTheDocument()
    expect(opener).toHaveFocus()
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')
  })
})

function Page({ title }: { title: string }) {
  usePageTitle(title)
  return null
}

describe('RouteAnnouncer', () => {
  it('stays quiet for the first page and names each page opened after it', () => {
    function App() {
      const [page, setPage] = useState('Tổng quan')
      return (
        <>
          <Page key={page} title={page} />
          <button type="button" onClick={() => setPage('Tour hôm nay')}>Đi</button>
          <RouteAnnouncer />
        </>
      )
    }
    render(<App />)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('')
    fireEvent.click(screen.getByRole('button', { name: 'Đi' }))
    expect(status).toHaveTextContent('Đã mở trang Tour hôm nay')
  })

  it('does not announce the page underneath when a page on top closes', () => {
    function App() {
      const [detail, setDetail] = useState(false)
      return (
        <>
          <Page title="Danh sách" />
          {detail && <Page title="Chi tiết" />}
          <button type="button" onClick={() => setDetail((value) => !value)}>Đổi</button>
          <RouteAnnouncer />
        </>
      )
    }
    render(<App />)
    const status = screen.getByRole('status')
    fireEvent.click(screen.getByRole('button', { name: 'Đổi' }))
    expect(status).toHaveTextContent('Đã mở trang Chi tiết')
    fireEvent.click(screen.getByRole('button', { name: 'Đổi' }))
    expect(status).toHaveTextContent('Đã mở trang Chi tiết')
  })
})
