/**
 * ADR-0091: how a route stop looks and answers a tap in the Viewer Twin. Pure, so the WebGL-free tests can read it;
 * TwinScene draws it. Every prop it feeds is optional: the Staff Twins pass none and look as before.
 */
import { CylinderGeometry, MeshBasicMaterial, MeshStandardMaterial } from 'three'
import type { StopTwinState } from '../tour-vote/vote'

/** A press that moved this far is an orbit or a pan of the camera, not a tap on the stop. */
export const TAP_SLOP_PX = 6

export type ScreenPoint = { x: number; y: number }

/** A tap: no recorded press (keyboard Enter/Space), or a press released less than TAP_SLOP_PX from where it started. */
export function isTap(down: ScreenPoint | null, up: ScreenPoint): boolean {
  if (!down) return true
  return Math.hypot(up.x - down.x, up.y - down.y) < TAP_SLOP_PX
}

/** Colour and the words printed beside the marker: colour never carries the state alone (web/AGENTS.md). */
export const STOP_STATE_LOOK: Record<StopTwinState, { color: string; note: string }> = {
  CURRENT: { color: '#2f62b8', note: 'Đang ở đây' },
  LOCKED: { color: '#b45309', note: 'Tạm khóa' },
  VOTABLE: { color: '#0e7490', note: 'Đang bầu' },
  NEXT: { color: '#1f314d', note: 'Điểm tiếp theo' },
  VISITED: { color: '#2f8f6b', note: 'Đã tham quan' },
  SKIPPED: { color: '#c3cad6', note: 'Đã bỏ qua' },
  REMAINING: { color: '#9aa8bd', note: '' },
}

/** The vote column's height in metres: a stub at no vote, the tallest at the leader, never taller than 1.4 m. */
export function voteColumnHeight(votes: number, mostVotes: number): number {
  if (!(votes > 0) || !(mostVotes > 0)) return 0.06
  return 0.2 + 1.2 * Math.min(1, votes / mostVotes)
}

/** The countdown ring's arc in radians, in 1/60 steps so a ticking clock rebuilds its geometry at most 60 times. */
export function countdownArc(fraction: number): number {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0))
  return (Math.round(clamped * 60) / 60) * Math.PI * 2
}

/** Shared by every vote column: one geometry with its base at the floor (scaled in height) and one material. */
export const VOTE_COLUMN_GEOMETRY = new CylinderGeometry(0.12, 0.12, 1, 16).translate(0, 0.5, 0)
export const VOTE_COLUMN_MATERIAL = new MeshStandardMaterial({ color: STOP_STATE_LOOK.VOTABLE.color, transparent: true, opacity: 0.85 })
export const COUNTDOWN_MATERIAL = new MeshBasicMaterial({ color: '#0e7490', transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, toneMapped: false })
