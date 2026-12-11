import { useEffect, useRef } from 'react'
import { useTheme } from './theme.js'

/** Limit optical rendering to small control rows, never the scrolling conversation.
 * Uses the MIT upstream GlassRenderer; each local scene is synthetic artwork,
 * not a capture of chat contents. Native DOM keeps all text and actions.
 */
export function useOpticalStage(enabled=true) {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const theme = useTheme()
  useEffect(() => {
    const stage = stageRef.current, canvas = canvasRef.current
    if (!enabled || !stage || !canvas || !('WebGL2RenderingContext' in window)) return
    const dark = theme === 'dark'
    let disposed = false
    let renderer: { destroy(): void; invalidate(duration?: number, geometry?: boolean): void } | undefined
    const clear = () => {
      stage.classList.remove('webgl-ready')
      stage.classList.add('fallback')
      canvas.hidden = true
    }
    clear()
    // Asynchronous local chunk; no external request or runtime CDN.
    void import('../vendor/lens/internal/renderer.js').then(({ GlassRenderer }) => {
      if (disposed || !stage.isConnected) return
      try {
        renderer = new GlassRenderer(canvas, stage, {
          scene: dark ? 'ocean' : 'aurora',
          refraction: .90, blur: .24, dispersion: .65,
          brightness: 1, motion: false,
          artwork: (ctx, { width, height }) => {
            ctx.fillStyle = dark ? '#191d25' : '#f8f9fc'
            ctx.fillRect(0, 0, width, height)
            // A narrow, quiet source of light gives the lens edge something to refract.
            const light = ctx.createLinearGradient(0,0,width,height)
            light.addColorStop(0, dark ? '#2b3b52' : '#e0ecf7')
            light.addColorStop(.45, dark ? '#202937' : '#f8faff')
            light.addColorStop(1, dark ? '#2c3248' : '#e9e9f7')
            ctx.fillStyle = light
            ctx.globalAlpha = .65
            ctx.fillRect(0,0,width,height)
            ctx.globalAlpha = 1
          },
        })
      } catch { clear() }
    }).catch(() => { if (!disposed) clear() })
    const press = () => renderer?.invalidate(350)
    stage.addEventListener('pointerdown', press, { passive: true })
    stage.addEventListener('pointerup', press, { passive: true })
    stage.addEventListener('pointercancel', press, { passive: true })
    return () => {
      disposed = true
      stage.removeEventListener('pointerdown', press)
      stage.removeEventListener('pointerup', press)
      stage.removeEventListener('pointercancel', press)
      try { renderer?.destroy() } finally { clear() }
    }
  }, [theme,enabled])
  return { stageRef, canvasRef }
}
