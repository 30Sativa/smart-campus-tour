export type RosterRow = { rowNumber: number; rowType: 'INDIVIDUAL' | 'SHARED_VIEWING'; displayName: string; email: string; className: string | null }

/** Lower-case, accent-free text so a roster search for "nguyen" finds "Nguyễn" (and "d" finds "đ"). */
export const foldRosterText = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase()
