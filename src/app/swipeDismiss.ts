export type Direction = 'up' | 'down' | 'left' | 'right'
export function isDismissSwipe(dx: number, dy: number, direction: Direction): boolean {
  const vertical = direction === 'up' || direction === 'down'
  const axis = vertical ? dy : dx
  const cross = vertical ? dx : dy
  return Number.isFinite(axis) && Number.isFinite(cross) &&
    (direction === 'up' || direction === 'left' ? -axis : axis) >= 64 &&
    Math.abs(axis) > Math.abs(cross) * 1.4
}

/** Screen-space motion; no CSS easing between the finger and the surface. */
export const signedDistance = (dx: number, dy: number, direction: Direction) => {
  const axis = direction === 'up' || direction === 'down' ? dy : dx
  return direction === 'up' || direction === 'left' ? -axis : axis
}
export function dragAxis(dx: number, dy: number, direction: Direction): 'wait' | 'reject' | 'drag' {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 'reject'
  if (Math.hypot(dx, dy) < 8) return 'wait'
  const axis = signedDistance(dx, dy, direction)
  const cross = direction === 'up' || direction === 'down' ? dx : dy
  return axis > Math.abs(cross) * 1.25 ? 'drag' : 'reject'
}
export function dragPose(distance: number, extent: number, direction: Direction, reduced = false) {
  const d = Math.max(0, Number.isFinite(distance) ? distance : 0)
  const progress = Math.min(1, d / Math.max(1, extent))
  const stretch = reduced ? 0 : Math.min(.028, progress * .055)
  const vertical = direction === 'up' || direction === 'down'
  const shift = direction === 'up' || direction === 'left' ? -d : d
  return {
    transform: vertical ? 'translate3d(0,' + shift + 'px,0) scale(' + (1-stretch*.6) + ',' + (1+stretch) + ')' :
      'translate3d(' + shift + 'px,0,0) scale(' + (1+stretch) + ',' + (1-stretch*.6) + ')',
    opacity: 1 - progress * .22,
    scrim: 1 - progress,
  }
}
export function shouldRelease(distance: number, extent: number, velocity: number): boolean {
  if (![distance, extent, velocity].every(Number.isFinite) || extent <= 0) return false
  const threshold = Math.min(128, Math.max(48, extent * .24))
  return distance >= threshold || (distance >= 24 && velocity >= .65)
}

/** A held finger owns the position even after crossing the original rest point. */
export function heldDistance(distance: number): number {
  if (!Number.isFinite(distance)) return 0
  return distance < 0 ? -Math.min(14, -distance * .18) : distance
}
export function heldPose(raw: number, extent: number, direction: Direction, reduced = false) {
  const distance = heldDistance(raw)
  if (distance >= 0) return dragPose(distance, extent, direction, reduced)
  const shift = direction === 'up' || direction === 'left' ? -distance : distance
  const vertical = direction === 'up' || direction === 'down'
  return { transform: vertical ? 'translate3d(0,' + shift + 'px,0) scale(1,1)' :
    'translate3d(' + shift + 'px,0,0) scale(1,1)', opacity: 1, scrim: 1 }
}
