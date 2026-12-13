import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ConsoleAccountMenu } from './ConsoleHeader'

describe('ConsoleAccountMenu', () => {
  it('invokes single-device logout and logout-all separately', () => {
    const onLogout = vi.fn()
    const onLogoutAll = vi.fn()
    render(
      <MemoryRouter>
        <ConsoleAccountMenu
          name="tech.staff"
          role="Nhân viên kỹ thuật"
          profilePath="/technical/profile"
          onLogout={onLogout}
          onLogoutAll={onLogoutAll}
        />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Tài khoản tech.staff' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Đăng xuất' }))
    expect(onLogout).toHaveBeenCalledTimes(1)
    expect(onLogoutAll).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Tài khoản tech.staff' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Đăng xuất mọi thiết bị' }))
    expect(onLogoutAll).toHaveBeenCalledTimes(1)
    expect(onLogout).toHaveBeenCalledTimes(1)
  })
})
