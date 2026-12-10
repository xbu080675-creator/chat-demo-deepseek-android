/** Minimal declarations for the pinned upstream public GlassRenderer export. */
export class GlassRenderer {
  constructor(canvas: HTMLCanvasElement, stage: HTMLElement, options?: {
    scene?: string
    refraction?: number
    blur?: number
    dispersion?: number
    brightness?: number
    motion?: boolean
    artwork?: (ctx: CanvasRenderingContext2D, size: { width: number; height: number; dpr: number; scene: string }) => void
  })
  invalidate(duration?: number, geometry?: boolean): void
  destroy(): void
}
