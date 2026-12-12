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
import { dragAxis, dragPose, heldPose, signedDistance, shouldRelease, type Direction } from './swipeDismiss.js'

let gestureOwner: HTMLElement | undefined

/** One finger, one owner, one release. Reverse motion never starts an animation. */
export function useSwipeDismiss<T extends HTMLElement>(
  ref: RefObject<T | null>, open: boolean, direction: Direction | (() => Direction),
  close: () => void, maskRef?: RefObject<HTMLElement | null>,
) {
  const latest = useRef({ direction, close })
  latest.current = { direction, close }
  useEffect(() => {
    const el = ref.current
    if (!open || !el) return
    type Drag = { id: number; x: number; y: number; d: Direction; extent: number; exit: number;
      locked: boolean; raw: number; time: number; velocity: number; reduced: boolean }
    let drag: Drag | undefined
    let animation: Animation | undefined
    let restoreTimer: number | undefined
    const mask = maskRef?.current
    const origin = (d: Direction) => d === 'down' ? 'center top' : d === 'up' ? 'center bottom' : d === 'left' ? 'right center' : 'left center'
    const releaseOwner = () => { if (gestureOwner === el) gestureOwner = undefined }
    const resetPose = () => {
      el.style.removeProperty('transform')
      el.style.removeProperty('transform-origin')
      el.style.removeProperty('opacity')
      mask?.style.removeProperty('--jelly-scrim')
      el.removeAttribute('data-jelly-dragging')
      mask?.removeAttribute('data-jelly-scrim-moving')
      // data-jelly-interacted is intentionally retained for this open lifetime.
      // Clearing it here would replay the CSS entrance keyframes.
    }
    const paint = (a: Drag) => {
      const pose = heldPose(a.raw, a.extent, a.d, a.reduced)
      el.style.transform = pose.transform
      el.style.opacity = String(pose.opacity)
      mask?.style.setProperty('--jelly-scrim', String(pose.scrim))
      return pose
    }
    const settle = (commit: boolean, immediate = false) => {
      const a = drag
      drag = undefined
      releaseOwner()
      if (!a?.locked) return
      const from = paint(a)
      const to = commit ? { ...dragPose(Math.max(a.exit, a.raw), a.extent, a.d, true), opacity: 0, scrim: 0 } :
        { transform: 'translate3d(0,0,0) scale(1,1)', opacity: 1, scrim: 1 }
      // Keep all entrance animation disabled for the rest of this open lifetime.
      mask?.removeAttribute('data-jelly-scrim-moving')
      mask?.style.setProperty('--jelly-scrim', String(to.scrim))
      const finish = () => {
        const completed = animation
        animation = undefined
        el.style.transform = to.transform; el.style.opacity = String(to.opacity)
        completed?.cancel()
        if (commit) {
          latest.current.close()
          // Guarded dialogs can decline dismissal; reset only if still open.
          restoreTimer = window.setTimeout(() => { restoreTimer = undefined; resetPose() }, 100)
        } else resetPose()
      }
      if (immediate || a.reduced || typeof el.animate !== 'function') { finish(); return }
      animation = el.animate([{ transform: from.transform, opacity: from.opacity }, { transform: to.transform, opacity: to.opacity }], {
        duration: commit ? Math.max(100, Math.min(240, (a.exit-Math.max(0,a.raw)) / Math.max(.7,a.velocity))) : 240,
        easing: commit ? 'cubic-bezier(.2,.7,.3,1)' : 'cubic-bezier(.18,.92,.25,1.12)',
        fill: 'forwards',
      })
      animation.onfinish = finish
    }
    const down = (e: TouchEvent) => {
      if (gestureOwner || drag || animation || restoreTimer !== undefined) return
      const t = e.touches[0], target = e.target
      if (e.touches.length !== 1 || !t || !(target instanceof Element) ||
          target.closest('input,textarea,select,[contenteditable=true],button,a,[role=slider]')) return
      const d = typeof latest.current.direction === 'function' ? latest.current.direction() : latest.current.direction
      const vertical = d === 'up' || d === 'down'
      const grip = target.closest('[data-jelly-grip]')
      // A dedicated grip always owns its drag; scrollable content otherwise retains normal scrolling.
      if (!grip || !el.contains(grip)) for (let node: Element | null = target; node; node = node.parentElement) {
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
      gestureOwner = el
      drag = { id: t.identifier, x: t.clientX, y: t.clientY, d, extent: Math.max(1, extent),
        exit: Math.max(extent, exit) + 12, locked: false, raw: 0, time: performance.now(),
        velocity: 0, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches }
    }
    const move = (e: TouchEvent) => {
      const a = drag
      if (!a || gestureOwner !== el) return
      // Ignore other fingers; never reinitialize the original gesture mid-flight.
      const t = Array.from(e.touches).find(touch => touch.identifier === a.id)
      if (!t) return
      const dx = t.clientX - a.x, dy = t.clientY - a.y
      if (!a.locked) {
        const axis = dragAxis(dx, dy, a.d)
        if (axis === 'wait') return
        if (axis === 'reject' || !e.cancelable || window.getSelection()?.toString()) {
          drag = undefined; releaseOwner(); return
        }
        a.locked = true
        el.setAttribute('data-jelly-interacted', '')
        mask?.setAttribute('data-jelly-interacted', '')
        el.setAttribute('data-jelly-dragging', '')
        el.style.transformOrigin = origin(a.d)
        mask?.setAttribute('data-jelly-scrim-moving', '')
      }
      if (e.cancelable) e.preventDefault()
      const now = performance.now(), raw = signedDistance(dx, dy, a.d), dt = now-a.time
      if (dt > 0) a.velocity = dt > 100 ? 0 : (raw-a.raw)/dt
      a.raw = raw; a.time = now
      paint(a)
    }
    const end = (e: TouchEvent) => {
      const a = drag
      if (!a) return
      const t = Array.from(e.changedTouches).find(touch => touch.identifier === a.id)
      if (!t) return
      if (!a.locked) { drag = undefined; releaseOwner(); return }
      if (e.cancelable) e.preventDefault()
      a.raw = signedDistance(t.clientX-a.x,t.clientY-a.y,a.d)
      const velocity = performance.now()-a.time > 100 ? 0 : a.velocity
      settle(shouldRelease(Math.max(0,a.raw),a.extent,velocity))
    }
    const cancel = (e: TouchEvent) => {
      if (drag && Array.from(e.changedTouches).some(t => t.identifier === drag?.id)) settle(false, true)
    }
    const suspend = () => { if (drag) settle(false, true) }
    el.addEventListener('touchstart', down, { passive: true })
    // Listen outside the moving element; the original identifier remains stable even
    // when the finger crosses the transformed edge or reverses beyond the rest pose.
    window.addEventListener('touchmove', move, { capture: true, passive: false })
    window.addEventListener('touchend', end, { capture: true, passive: false })
    window.addEventListener('touchcancel', cancel, true)
    window.addEventListener('blur', suspend)
    return () => {
      el.removeEventListener('touchstart', down)
      window.removeEventListener('touchmove', move, true); window.removeEventListener('touchend', end, true)
      window.removeEventListener('touchcancel', cancel, true); window.removeEventListener('blur', suspend)
      releaseOwner()
      if (animation) { animation.onfinish = null; animation.cancel() }
      if (restoreTimer !== undefined) window.clearTimeout(restoreTimer)
      resetPose()
      el.removeAttribute('data-jelly-interacted')
      mask?.removeAttribute('data-jelly-interacted')
    }
  }, [ref, open, maskRef])
}
export function useAnimatedClose<T extends HTMLElement>(ref: RefObject<T | null>, close: () => void, direction: Direction | 'center' = 'center') {
  const latest = useRef(close); latest.current = close
  const active = useRef<Animation | null>(null)
  useEffect(() => () => { active.current?.cancel(); active.current = null }, [])
  return () => {
    if (active.current || ref.current?.hasAttribute('data-jelly-dragging')) return
    const node = ref.current
    if (!node || typeof node.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) { latest.current(); return }
    const transform = direction === 'down' ? 'translateY(36px)' : direction === 'up' ? 'translateY(-24px)' : direction === 'left' ? 'translateX(-36px)' : direction === 'right' ? 'translateX(36px)' : 'scale(.97) translateY(8px)'
    const a = node.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform }], { duration: 210, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'forwards' })
    active.current = a
    a.onfinish = () => {
      latest.current()
      // Keep the exit pose through the close commit. Guarded dialogs may
      // decline dismissal, in which case the surface returns to its rest pose.
      requestAnimationFrame(()=>{if(active.current===a){active.current=null;a.cancel()}})
    }
    a.oncancel = () => { active.current = null }
  }
}
