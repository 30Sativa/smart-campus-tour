import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { AccessCodeField } from './AccessCodeField'
import { accessCodeChars, formatAccessCode } from './access-code'

function Harness({ invalid = false, errorKey = 0 }: { invalid?: boolean; errorKey?: number }) {
  const [code, setCode] = useState('')
  return <><label htmlFor="code">Mã truy cập</label><AccessCodeField id="code" value={code} onChange={setCode} invalid={invalid} errorKey={errorKey} /></>
}

it('keeps letters and digits, upper case, at most twenty', () => {
  expect(accessCodeChars(' abcde-fghij klmno_pqrst-xyz ')).toBe('ABCDEFGHIJKLMNOPQRST')
  expect(accessCodeChars('é1-2')).toBe('12')
})

it('groups the code in fives like the invitation email', () => {
  expect(formatAccessCode('abcdefghij')).toBe('ABCDE-FGHIJ')
  expect(formatAccessCode('ABCDE-')).toBe('ABCDE')
  expect(formatAccessCode('ABCDEFGHIJKLMNOPQRST')).toBe('ABCDE-FGHIJ-KLMNO-PQRST')
  expect(formatAccessCode('')).toBe('')
})

it('is one labelled field whose typed code shows in four boxes', () => {
  const { container } = render(<Harness />)
  const field = screen.getByLabelText('Mã truy cập')
  fireEvent.change(field, { target: { value: 'abcde fghij' } })

  expect(field).toHaveValue('ABCDE-FGHIJ')
  expect(container.querySelectorAll('.u406-b')).toHaveLength(4)
  expect(container.querySelectorAll('.u406-b.is-fill')).toHaveLength(2)
  expect([...container.querySelectorAll('.u406-g')].map(glyph => glyph.textContent).join('')).toBe('ABCDEFGHIJ')
})

it('marks a refused code and clears the mark once the student edits it, keeping the text', () => {
  const { container, rerender } = render(<Harness />)
  const field = screen.getByLabelText('Mã truy cập')
  fireEvent.change(field, { target: { value: 'ABCDE-FGHIJ-KLMNO-PQRST' } })
  rerender(<Harness invalid errorKey={1} />)

  expect(field).toHaveAttribute('aria-invalid', 'true')
  expect(field).toHaveValue('ABCDE-FGHIJ-KLMNO-PQRST')
  expect(container.querySelector('.u406-row')).toHaveClass('is-err')

  fireEvent.change(field, { target: { value: 'ABCDE-FGHIJ-KLMNO-PQRS' } })
  expect(container.querySelector('.u406-row')).not.toHaveClass('is-err')
})
