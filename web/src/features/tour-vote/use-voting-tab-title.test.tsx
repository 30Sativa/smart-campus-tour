import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useVotingTabTitle } from './use-voting-tab-title'

describe('useVotingTabTitle (ADR-0091)', () => {
  afterEach(() => { document.title = '' })

  it('marks the browser tab while votes are taken and puts the title back after', () => {
    document.title = 'Tham quan Campus · CampusTour'
    const { rerender, unmount } = renderHook(({ active }) => useVotingTabTitle(active, 'Tham quan Campus'), { initialProps: { active: false } })
    expect(document.title).toBe('Tham quan Campus · CampusTour')
    rerender({ active: true })
    expect(document.title).toBe('(Đang bầu) Tham quan Campus · CampusTour')
    rerender({ active: false })
    expect(document.title).toBe('Tham quan Campus · CampusTour')
    rerender({ active: true })
    unmount()
    expect(document.title).toBe('Tham quan Campus · CampusTour')
  })

  it('leaves a title another page set meanwhile', () => {
    document.title = 'A · CampusTour'
    const { unmount } = renderHook(() => useVotingTabTitle(true, 'A'))
    document.title = 'B · CampusTour'
    unmount()
    expect(document.title).toBe('B · CampusTour')
  })
})
