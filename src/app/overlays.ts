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
import { dragAxis, dragPose, signedDistance, shouldRelease, type Direction } from './swipeDismiss.js'

/** Live drag with axis lock, scroll ownership, velocity and elastic return. */
export function useSwipeDismiss<T extends HTMLElement>(
  ref: RefObject<T | null>, open: boolean, direction: Direction | (() => Direction),
  close: () => void, maskRef?: RefObject<HTMLElement | null>,
) {
  const latest = useRef({ direction, close })
  latest.current = { direction, close }
  useEffect(() => {
    const el = ref.current
    if (!open || !el) return
    let start: { id: number; x: number; y: number; d: Direction; extent: number; exit: number;
      locked: boolean; last: number; time: number; velocity: number; reduced: boolean } | undefined
    let animation: Animation | undefined
    let restoreTimer: number | undefined
    const mask = maskRef?.current
    const reset = () => {
      el.removeAttribute('data-jelly-dragging')
      el.style.removeProperty('transform')
      el.style.removeProperty('transform-origin')
      el.style.removeProperty('opacity')
      mask?.removeAttribute('data-jelly-scrim-moving')
      mask?.style.removeProperty('--jelly-scrim')
    }
    const origin = (d: Direction) => d === 'down' ? 'center top' : d === 'up' ? 'center bottom' : d === 'left' ? 'right center' : 'left center'
    const settle = (commit: boolean) => {
      const a = start
      start = undefined
      if (!a?.locked) return
      const from = dragPose(a.last, a.extent, a.d, a.reduced)
      const to = commit ? { ...dragPose(Math.max(a.exit, a.last), a.extent, a.d, true), opacity: 0, scrim: 0 } :
        { transform: 'translate3d(0,0,0) scale(1)', opacity: 1, scrim: 1 }
      mask?.removeAttribute('data-jelly-scrim-moving')
      mask?.style.setProperty('--jelly-scrim', String(to.scrim))
      const finish = () => {
        animation = undefined
        el.style.transform = to.transform
        el.style.opacity = String(to.opacity)
        if (commit) {
          latest.current.close()
          // If a guarded dialog refuses to close, restore it instead of leaving it invisible.
          restoreTimer = window.setTimeout(() => { restoreTimer = undefined; reset() }, 80)
        } else reset()
      }
      if (a.reduced || typeof el.animate !== 'function') { finish(); return }
      animation = el.animate([{ transform: from.transform, opacity: from.opacity },
        { transform: to.transform, opacity: to.opacity }], {
        duration: commit ? Math.max(100, Math.min(250, (a.exit - a.last) / Math.max(.7, a.velocity))) : 300,
        easing: commit ? 'cubic-bezier(.2,.7,.3,1)' : 'cubic-bezier(.18,.92,.25,1.18)',
      })
      animation.onfinish = finish
    }
    const down = (e: TouchEvent) => {
      if (animation || restoreTimer !== undefined) return
      start = undefined
      const t = e.touches[0], target = e.target
      if (e.touches.length !== 1 || !t || !(target instanceof Element) ||
          target.closest('input,textarea,select,[contenteditable=true],button,a,[role=slider]')) return
      const d = typeof latest.current.direction === 'function' ? latest.current.direction() : latest.current.direction
      const vertical = d === 'up' || d === 'down'
      // A scrollable child owns the gesture until it reaches its relevant edge.
      for (let node: Element | null = target; node; node = node.parentElement) {
        const css = getComputedStyle(node)
        if (vertical && /auto|scroll/.test(css.overflowY) && node.scrollHeight > node.clientHeight + 2 &&
          (d === 'down' ? node.scrollTop > 2 : node.scrollTop + node.clientHeight < node.scrollHeight - 2)) return
        if (!vertical && /auto|scroll/.test(css.overflowX) && node.scrollWidth > node.clientWidth + 2) return
        if (node === el) break
      }
      const rect = el.getBoundingClientRect()
      const extent = vertical ? el.offsetHeight : el.offsetWidth
      const exit = d === 'down' ? window.innerHeight - rect.top : d === 'up' ? rect.bottom :
        d === 'left' ? rect.right : window.innerWidth - rect.left
      start = { id: t.identifier, x: t.clientX, y: t.clientY, d, extent: Math.max(1, extent),
        exit: Math.max(extent, exit) + 12, locked: false, last: 0, time: performance.now(),
        velocity: 0, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches }
    }
    const move = (e: TouchEvent) => {
      const a = start
      if (!a) return
      if (e.touches.length !== 1) { settle(false); return }
      const t = Array.from(e.touches).find(touch => touch.identifier === a.id)
      if (!t) { settle(false); return }
      const dx = t.clientX - a.x, dy = t.clientY - a.y
      if (!a.locked) {
        const axis = dragAxis(dx, dy, a.d)
        if (axis === 'wait') return
        if (axis === 'reject' || window.getSelection()?.toString()) { start = undefined; return }
        if (!e.cancelable) { start = undefined; return }
        a.locked = true
        el.setAttribute('data-jelly-dragging', '')
        el.style.transformOrigin = origin(a.d)
        mask?.setAttribute('data-jelly-scrim-moving', '')
      }
      if (e.cancelable) e.preventDefault()
      const now = performance.now()
      const distance = Math.max(0, signedDistance(dx, dy, a.d))
      const dt = now - a.time
      if (dt > 0) a.velocity = dt > 100 ? 0 : (distance - a.last) / dt
      a.last = distance; a.time = now
      const pose = dragPose(distance, a.extent, a.d, a.reduced)
      el.style.transform = pose.transform
      el.style.opacity = String(pose.opacity)
      mask?.style.setProperty('--jelly-scrim', String(pose.scrim))
    }
    const end = (e: TouchEvent) => {
      const a = start
      if (!a?.locked) { start = undefined; return }
      if (e.cancelable) e.preventDefault()
      const t = Array.from(e.changedTouches).find(touch => touch.identifier === a.id)
      const distance = t ? Math.max(0, signedDistance(t.clientX-a.x, t.clientY-a.y, a.d)) : a.last
      const velocity = performance.now() - a.time > 100 ? 0 : a.velocity
      // Release is measured at the actual finger position, not at touchstart.
      a.last = distance
      const pose = dragPose(distance, a.extent, a.d, a.reduced)
      el.style.transform = pose.transform; el.style.opacity = String(pose.opacity)
      settle(!e.touches.length && shouldRelease(distance, a.extent, velocity))
    }
    const cancel = () => settle(false)
    el.addEventListener('touchstart', down, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end, { passive: false })
    el.addEventListener('touchcancel', cancel)
    return () => {
      el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', cancel)
      if (animation) { animation.onfinish = null; animation.cancel() }
      if (restoreTimer !== undefined) window.clearTimeout(restoreTimer)
      reset()
    }
  }, [ref, open, maskRef])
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
