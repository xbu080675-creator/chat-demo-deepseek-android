import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// Presentation only: the store retains the complete received text. Never
// delay network consumption or manufacture text that has not arrived.
const BASE_INTERVAL = 24
const FINISH_WINDOW = 700

// Advance by Unicode code points, never split a surrogate pair.
export const revealPrefix = (text: string, offset: number, count: number): string => {
  let end = offset
  for (let i = 0; i < count && end < text.length; i++) {
    const code = text.codePointAt(end)
    end += code !== undefined && code > 0xffff ? 2 : 1
  }
  return text.slice(0, end)
}

export const useThrottleMarkdownRender = (content: string, enable: boolean, finishImmediately = false, animateOnMount = false, playbackWindowMs = FINISH_WINDOW) => {
  const [output, setOutput] = useState(() => enable || animateOnMount ? '' : content)
  const shown = useRef(output)
  const latest = useRef({ content, enable, finishImmediately, playbackWindowMs })
  latest.current = { content, enable, finishImmediately, playbackWindowMs }
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wasLive = useRef(enable || animateOnMount)
  const finishBy = useRef(0)
  const renderStarted = useRef<number | null>(null)
  const renderCost = useRef(0)

  useLayoutEffect(() => {
    if (renderStarted.current !== null) {
      renderCost.current = renderCost.current * 0.65 + (performance.now() - renderStarted.current) * 0.35
      renderStarted.current = null
    }
  }, [output])

  useEffect(() => {
    const cancel = () => {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
    }
    const paint = (next: string) => {
      if (next === shown.current) return
      shown.current = next
      renderStarted.current = performance.now()
      setOutput(next)
    }
    if (enable) {
      wasLive.current = true
      finishBy.current = 0
    } else if (wasLive.current && !finishBy.current) {
      finishBy.current = performance.now() + playbackWindowMs
    }
    const bypass = () => document.visibilityState === 'hidden' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (finishImmediately || bypass() || (!enable && !wasLive.current)) {
      cancel()
      wasLive.current = enable
      paint(content)
      return
    }
    // Keep one playback timer alive even when network chunks arrive rapidly.
    const tick = () => {
      timer.current = null
      const target = latest.current
      const now = performance.now()
      const remaining = target.content.length - shown.current.length
      if (target.finishImmediately || bypass() ||
          !target.content.startsWith(shown.current) ||
          (!target.enable && finishBy.current > 0 && now >= finishBy.current)) {
        paint(target.content)
      } else if (remaining > 0) {
        // Usually one character per tick; accelerate a burst or a large
        // backlog instead of letting playback fall seconds behind the model.
        const interval = Math.min(120, Math.max(BASE_INTERVAL, renderCost.current * 2.5))
        const budget = target.enable ? Math.max(800, target.playbackWindowMs) : Math.max(interval, finishBy.current - now)
        const count = Math.max(1, Math.ceil(remaining * interval / budget))
        paint(revealPrefix(target.content, shown.current.length, count))
      }
      if (shown.current !== target.content) {
        const interval = Math.min(120, Math.max(BASE_INTERVAL, renderCost.current * 2.5))
        timer.current = setTimeout(tick, interval)
      } else if (!target.enable) {
        wasLive.current = false
      }
    }
    if (timer.current === null) tick()
  }, [content, enable, finishImmediately, playbackWindowMs])

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }, [])

  // Historical messages, interruption and stop render immediately.
  return finishImmediately || (!enable && !wasLive.current) ? content : output
}
