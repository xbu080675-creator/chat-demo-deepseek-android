export type Direction = 'up' | 'down' | 'left' | 'right'
export function isDismissSwipe(dx: number, dy: number, direction: Direction): boolean {
  const vertical = direction === 'up' || direction === 'down'
  const axis = vertical ? dy : dx
  const cross = vertical ? dx : dy
  return Number.isFinite(axis) && Number.isFinite(cross) &&
    (direction === 'up' || direction === 'left' ? -axis : axis) >= 64 &&
    Math.abs(axis) > Math.abs(cross) * 1.4
}
