import { useEffect, useRef, type RefObject } from 'react'
type Entry = { priority: number; close: () => void }
const entries: Entry[] = []
export function bindOverlayBack() {
  const closeTop = () => {
    let top: Entry | undefined
    for (const item of entries) if (!top || item.priority >= top.priority) top = item
    if (!top) return false
    top.close(); return true
  }
  const back = (event: Event) => { if (closeTop()) event.preventDefault() }
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && closeTop()) { event.preventDefault(); event.stopImmediatePropagation() }
  }
  window.addEventListener('chat-demo:back', back)
  document.addEventListener('keydown', key, true)
  return () => {
    window.removeEventListener('chat-demo:back', back)
    document.removeEventListener('keydown', key, true)
  }
}
export function useOverlayBack(open: boolean, close: () => void, priority = 100) {
  const ref = useRef(close)
  ref.current = close
  useEffect(() => {
    if (!open) return
    const item = { priority, close: () => ref.current() }
    entries.push(item)
    return () => { const i = entries.indexOf(item); if (i >= 0) entries.splice(i, 1) }
  }, [open, priority])
}
export type Direction = 'up' | 'down' | 'left' | 'right'
export function useSwipeDismiss<T extends HTMLElement>(ref: RefObject<T | null>, open: boolean, direction: Direction | (() => Direction), close: () => void) {
  const latest = useRef({ direction, close })
  latest.current = { direction, close }
  useEffect(() => {
    const el = ref.current
    if (!open || !el) return
    let start: { x: number; y: number; d: Direction } | undefined
    const down = (e: TouchEvent) => {
      start = undefined
      const touch = e.touches[0], target = e.target
      if (e.touches.length !== 1 || !touch || !(target instanceof Element) || target.closest('input,textarea,select,[contenteditable=true]')) return
      const d = typeof latest.current.direction === 'function' ? latest.current.direction() : latest.current.direction
      const vertical = d === 'up' || d === 'down'
      for (let node: Element | null = target; node; node = node.parentElement) {
        const css = getComputedStyle(node)
        if (vertical && /auto|scroll/.test(css.overflowY) && node.scrollHeight > node.clientHeight + 2 &&
          (d === 'down' ? node.scrollTop > 2 : node.scrollTop + node.clientHeight < node.scrollHeight - 2)) return
        if (!vertical && /auto|scroll/.test(css.overflowX) && node.scrollWidth > node.clientWidth + 2) return
        if (node === el) break
      }
      start = { x: touch.clientX, y: touch.clientY, d }
    }
    const end = (e: TouchEvent) => {
      const a = start; start = undefined
      const t = e.changedTouches[0]
      if (!a || !t || e.touches.length || window.getSelection()?.toString()) return
      const vertical = a.d === 'up' || a.d === 'down'
      const dx = t.clientX - a.x, dy = t.clientY - a.y
      const axis = vertical ? dy : dx, cross = vertical ? dx : dy
      if ((a.d === 'up' || a.d === 'left' ? -axis : axis) >= 64 && Math.abs(axis) > Math.abs(cross) * 1.4) {
        if (e.cancelable) e.preventDefault()
        latest.current.close()
      }
    }
    const cancel = () => { start = undefined }
    el.addEventListener('touchstart', down, { passive: true })
    el.addEventListener('touchend', end, { passive: false })
    el.addEventListener('touchcancel', cancel)
    return () => { el.removeEventListener('touchstart', down); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', cancel) }
  }, [ref, open])
}
export function useAnimatedClose<T extends HTMLElement>(ref: RefObject<T | null>, close: () => void, direction: Direction | 'center' = 'center') {
  const latest = useRef(close); latest.current = close
  const active = useRef<Animation | null>(null)
  useEffect(() => () => { active.current?.cancel(); active.current = null }, [])
  return () => {
    if (active.current) return
    const node = ref.current
    if (!node || typeof node.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) { latest.current(); return }
    const transform = direction === 'down' ? 'translateY(36px)' : direction === 'up' ? 'translateY(-24px)' : direction === 'left' ? 'translateX(-36px)' : direction === 'right' ? 'translateX(36px)' : 'scale(.97) translateY(8px)'
    const a = node.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform }], { duration: 170, easing: 'cubic-bezier(.2,.7,.2,1)' })
    active.current = a
    a.onfinish = () => { active.current = null; latest.current() }
    a.oncancel = () => { active.current = null }
  }
}
