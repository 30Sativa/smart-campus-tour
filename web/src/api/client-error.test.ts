import { describe, expect, it } from 'vitest'
import { ApiError, apiErrorTraceId, apiServerErrorText } from './client'
import { errorText } from '../features/technical/technical-format'
import { readAdminError } from '../features/administration/admin-status'
import { readRepError } from '../features/representative/rep-format'
import { accountFormError } from '../features/administration/accounts/errors'
import { poiRequestError } from '../features/administration/pois/errors'
import { routeAvailabilityError } from '../features/administration/routes/route-messages'
import { scheduleBlockError } from '../features/administration/schedule/schedule-blocks'

describe('500 error formatting with traceId', () => {
  it('formats traceId from JSON body or X-Trace-Id header and never shows raw unexpected message', () => {
    const withBodyTrace = new ApiError(500, JSON.stringify({
      success: false,
      message: 'An unexpected error occurred.',
      traceId: 'abc123',
    }))
    const withHeaderTrace = new ApiError(500, JSON.stringify({
      success: false,
      message: 'An unexpected error occurred.',
    }), 'hdr-999')
    const withoutTrace = new ApiError(500, JSON.stringify({
      success: false,
      message: 'An unexpected error occurred.',
    }))

    expect(apiErrorTraceId(withBodyTrace)).toBe('abc123')
    expect(apiErrorTraceId(withHeaderTrace)).toBe('hdr-999')
    expect(apiErrorTraceId(withoutTrace)).toBeNull()

    expect(apiServerErrorText(withBodyTrace)).toBe('Lỗi hệ thống, mã abc123, thử lại hoặc báo kỹ thuật')
    expect(errorText(withBodyTrace)).toBe('Lỗi hệ thống, mã abc123, thử lại hoặc báo kỹ thuật')
    expect(errorText(withHeaderTrace)).toBe('Lỗi hệ thống, mã hdr-999, thử lại hoặc báo kỹ thuật')
    expect(errorText(withoutTrace)).toBe('Lỗi hệ thống, thử lại hoặc báo kỹ thuật')
    expect(errorText(withoutTrace)).not.toContain('An unexpected error occurred')
  })

  it('wires 500 traceId formatting across admin, rep, accounts, POI, route, and schedule formatters', () => {
    const err = new ApiError(500, JSON.stringify({
      success: false,
      message: 'An unexpected error occurred.',
      traceId: 'tr-42',
    }))
    const expected = 'Lỗi hệ thống, mã tr-42, thử lại hoặc báo kỹ thuật'

    expect(readAdminError(err).message).toBe(expected)
    expect(readRepError(err).message).toBe(expected)
    expect(accountFormError(err).message).toBe(expected)
    expect(poiRequestError(err, 'fallback')).toBe(expected)
    expect(routeAvailabilityError(err)).toBe(expected)
    expect(scheduleBlockError(err).message).toBe(expected)
  })
})
