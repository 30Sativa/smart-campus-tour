import type { TwinFocus } from './twin-scene-types'

/**
 * How far (metres) the camera stops from a point it flies to when the caller names no distance: far enough that the
 * robot sits in its surroundings (the corridor, the next stop) instead of filling the view. Straight down needs more,
 * since the floor around the robot is all there is to read.
 */
export const FOCUS_DISTANCE = 8
export const FOCUS_DISTANCE_OVERHEAD = 11

export function focusDistance(focus: Pick<TwinFocus, 'distance'>, overhead: boolean): number {
  return focus.distance ?? (overhead ? FOCUS_DISTANCE_OVERHEAD : FOCUS_DISTANCE)
}
