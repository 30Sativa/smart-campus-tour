export type RosterRow = { rowNumber: number; rowType: 'INDIVIDUAL' | 'SHARED_VIEWING'; displayName: string; email: string; className: string | null }

/** Lower-case, accent-free text so a roster search for "nguyen" finds "Nguyễn" (and "d" finds "đ"). */
export const foldRosterText = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase()

/** A Representative's request to change one row's email; the Staff queue reviews the same record. */
export type RosterEmailChange = {
  id: string; registrationId: string; rowId: string; rowNumber: number; currentEmail: string; proposedEmail: string
  state: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED'; requestedByUserId: string; createdAt: string
  reviewedAt: string | null; reviewedByUserId: string | null; reviewReason: string | null
  rowVersion: string; tourRowVersion: string; registrationRowVersion: string; rosterRowVersion: string; canReview: boolean
}
