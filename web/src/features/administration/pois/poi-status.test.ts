import { describe, expect, it } from 'vitest'
import type { PoiProposal } from '../../technical/api/technical'
import { awaitingAgainText, isAwaitingResult, needsStaffWork, poiStatus } from './poi-status'

const proposal = (isSubmitted: boolean, navigationStatus: string | null) =>
  ({ revision: { isSubmitted, navigationStatus } }) as unknown as PoiProposal

describe('POI status', () => {
  it('tells a draft apart from a submitted POI waiting for the technical check', () => {
    expect(poiStatus(proposal(false, null))).toBe('DRAFT')
    expect(poiStatus(proposal(true, null))).toBe('WAIT')
    expect(poiStatus(proposal(true, 'PASS'))).toBe('PASS')
    expect(poiStatus(proposal(true, 'FAIL'))).toBe('FAIL')
  })

  it('counts only drafts and failed revisions as Staff work', () => {
    expect([proposal(false, null), proposal(true, null), proposal(true, 'PASS'), proposal(true, 'FAIL')].filter(needsStaffWork)).toHaveLength(2)
  })

  // A1: sent again at the same position after a FAIL, the fingerprint still reads FAIL until its own check.
  it('reads a revision the server marks awaitingResult as waiting, not failed, and not Staff work', () => {
    const resent = { revision: { isSubmitted: true, navigationStatus: 'FAIL', awaitingResult: true } } as unknown as PoiProposal
    expect(poiStatus(resent)).toBe('WAIT')
    expect(needsStaffWork(resent)).toBe(false)
    expect(isAwaitingResult(resent.revision)).toBe(true)
    expect(isAwaitingResult({ isSubmitted: false, awaitingResult: true })).toBe(false)
    expect(isAwaitingResult({ isSubmitted: true, awaitingResult: false })).toBe(false)
  })

  it('words the earlier FAIL of a revision sent again', () => {
    expect(awaitingAgainText({ previousResult: { recordedAt: '2026-11-28T03:00:00Z', reason: ' Robot mất định vị ' } }))
      .toBe('Đang chờ Kỹ thuật kiểm tra lại. Lần trước không đạt ngày 28/11: Robot mất định vị.')
    expect(awaitingAgainText({ previousResult: { recordedAt: '2026-11-28T03:00:00Z', reason: null } }))
      .toBe('Đang chờ Kỹ thuật kiểm tra lại. Lần trước không đạt ngày 28/11.')
    expect(awaitingAgainText({ previousResult: null })).toBeNull()
  })
})
