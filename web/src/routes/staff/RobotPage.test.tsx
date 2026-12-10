import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../stores/auth-store'
import RobotPage from './RobotPage'

afterEach(() => { vi.unstubAllGlobals(); useAuthStore.getState().logout() })

describe('Robot & thiết bị', () => {
  it('opens the Digital Twin from the header only, not from every row', async () => {
    useAuthStore.getState().setAuth('test-token', { userId: 'u', username: 'staff', role: 'Staff' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: [
      { id: '1', robotCode: 'amr_01', displayName: 'AMR 01', connectionStatus: 'CONNECTED', lastSyncReceivedAt: '2026-11-15T02:00:00Z' },
    ] }), { status: 200 })))
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><RobotPage /></MemoryRouter></QueryClientProvider>)
    expect(await screen.findByText('amr_01')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Mở Digital Twin/ })).toHaveLength(1)
    expect(screen.getByRole('link', { name: /^Mở Digital Twin$/ })).toHaveAttribute('href', '/staff/digital-twin')
  })

  it('says Sai bản đồ in amber for a robot whose reports name another map', async () => {
    useAuthStore.getState().setAuth('test-token', { userId: 'u', username: 'staff', role: 'Staff' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: [
      { id: '1', robotCode: 'amr_01', displayName: 'AMR 01', connectionStatus: 'WRONG_MAP', lastSyncReceivedAt: '2026-11-15T02:00:00Z' },
    ] }), { status: 200 })))
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><RobotPage /></MemoryRouter></QueryClientProvider>)
    expect(await screen.findByText('Sai bản đồ')).toHaveClass('text-[#8a5a06]')
  })
})
