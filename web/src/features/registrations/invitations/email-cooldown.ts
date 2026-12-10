import type { InvitationItem } from './api'

/** Backend cooldown between two queued emails for one invitation (ADR-0015, GetInvitationsQuery). */
export const EMAIL_COOLDOWN_SECONDS = 60

/** Whole seconds left before another email may be queued; 0 when none was queued or the minute has passed. */
export function cooldownRemaining(lastEmailAt: string | null, nowMs: number): number {
  if (!lastEmailAt) return 0
  const left = Math.ceil((Date.parse(lastEmailAt) + EMAIL_COOLDOWN_SECONDS * 1000 - nowMs) / 1000)
  // A browser clock behind the server must not show more than the backend cooldown.
  return Number.isFinite(left) ? Math.min(EMAIL_COOLDOWN_SECONDS, Math.max(0, left)) : 0
}

/**
 * Explains why "Gửi lại email" / "Thu hồi và cấp mã mới" are disabled right after an email was queued
 * (for example just after approval). Revoke has no cooldown, so it is never named here.
 */
export function cooldownHint(item: InvitationItem, nowMs: number): string | null {
  const seconds = cooldownRemaining(item.lastEmailAt, nowMs)
  if (seconds === 0 || (item.canSend && item.canReissue)) return null
  const actions = item.revokedAt ? 'Cấp mã mới' : 'Gửi lại email và cấp mã mới'
  return `${actions} mở lại sau ${seconds} giây (mỗi người nhận cách nhau ít nhất 1 phút).`
}
