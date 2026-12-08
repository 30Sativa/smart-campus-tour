import { afterEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { StudentHeader } from './StudentHeader'
import { useThemeStore } from '../../../stores/theme-store'

afterEach(() => useThemeStore.setState({ theme: 'light' }))

describe('Student header theme', () => {
  // ADR-0088 viewer layout: the Viewer page has a light and a dark theme, on the app-wide theme store.
  it('switches between the light and the dark theme', () => {
    render(<StudentHeader session={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang giao diện tối' }))
    expect(useThemeStore.getState().theme).toBe('dark')
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang giao diện sáng' }))
    expect(useThemeStore.getState().theme).toBe('light')
  })
})
