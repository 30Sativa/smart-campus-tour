/**
 * ADR-0091 full-screen Twin: how far, in CSS pixels, the page's floating parts (header, side panel, event strip, phone
 * sheet) cover each edge of the Twin's canvas.
 */
export type TwinViewInset = { top: number; right: number; bottom: number; left: number }

/** The visible part never shrinks below this share of the canvas: a cover larger than that is not followed further. */
const MIN_VISIBLE = 0.35

/**
 * The camera view offset that puts the scene's centre in the middle of the part of the canvas left uncovered, for
 * `PerspectiveCamera.setViewOffset(width, height, x, y, width, height)`. The image keeps its size and its field of view;
 * it only slides, so the robot the camera looks at is drawn where the viewer can see it.
 */
export function viewInsetShift(width: number, height: number, inset: TwinViewInset): [number, number] {
  if (width <= 0 || height <= 0) return [0, 0]
  const axis = (start: number, end: number, size: number) => {
    const a = Math.max(0, start), b = Math.max(0, end)
    const covered = a + b
    const limit = size * (1 - MIN_VISIBLE)
    const scale = covered > limit ? limit / covered : 1
    return Math.round((b - a) * scale / 2)
  }
  return [axis(inset.left, inset.right, width), axis(inset.top, inset.bottom, height)]
}

/** The width over height of the part of the canvas left uncovered, for framing several points at once. */
export function visibleAspect(width: number, height: number, inset: TwinViewInset | null | undefined): number {
  const w = Math.max(width * MIN_VISIBLE, width - Math.max(0, inset?.left ?? 0) - Math.max(0, inset?.right ?? 0))
  const h = Math.max(height * MIN_VISIBLE, height - Math.max(0, inset?.top ?? 0) - Math.max(0, inset?.bottom ?? 0))
  return h > 0 ? w / h : 1
}
