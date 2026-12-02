import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AiPromptBox } from './AiPromptBox'

type HarnessProps = { onSubmit: (text: string) => void; answering?: boolean; voice?: { listening: boolean; onToggle: () => void } }

function Harness({ onSubmit, answering = false, voice }: HarnessProps) {
  const [value, setValue] = useState('')
  return <AiPromptBox value={value} onChange={setValue} onSubmit={text => { onSubmit(text); setValue('') }} answering={answering}
    label="Câu hỏi cho Trợ lý AI" placeholder="Đặt câu hỏi" maxLength={500} voice={voice} />
}

it('sends on Enter and keeps Shift+Enter as a new line', () => {
  const onSubmit = vi.fn()
  render(<Harness onSubmit={onSubmit} />)
  const field = screen.getByRole('textbox', { name: 'Câu hỏi cho Trợ lý AI' })

  fireEvent.change(field, { target: { value: 'Thư viện mở cửa lúc mấy giờ?' } })
  fireEvent.keyDown(field, { key: 'Enter', shiftKey: true })
  expect(onSubmit).not.toHaveBeenCalled()

  fireEvent.keyDown(field, { key: 'Enter' })
  expect(onSubmit).toHaveBeenCalledWith('Thư viện mở cửa lúc mấy giờ?')
  expect(field).toHaveValue('')
})

it('cannot send an empty question or while the assistant answers', () => {
  const onSubmit = vi.fn()
  const { rerender } = render(<Harness onSubmit={onSubmit} />)
  const send = screen.getByRole('button', { name: 'Gửi câu hỏi' })
  expect(send).toBeDisabled()

  fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } })
  expect(send).toBeDisabled()

  rerender(<Harness onSubmit={onSubmit} answering />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Câu hỏi' } })
  expect(send).toBeDisabled()
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
  expect(onSubmit).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox').closest('.u452')).toHaveClass('is-gen')
})

it('offers the microphone only when voice is allowed', () => {
  const onToggle = vi.fn()
  const { rerender } = render(<Harness onSubmit={vi.fn()} />)
  expect(screen.queryByRole('button', { name: 'Nói câu hỏi qua Micro' })).toBeNull()

  rerender(<Harness onSubmit={vi.fn()} voice={{ listening: false, onToggle }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Nói câu hỏi qua Micro' }))
  expect(onToggle).toHaveBeenCalledOnce()
})
