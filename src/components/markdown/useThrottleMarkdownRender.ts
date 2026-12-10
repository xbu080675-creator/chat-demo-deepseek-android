import { useEffect, useRef, useState } from 'react'

// Bound the render cadence even during a continuous burst of SSE chunks.
// Keep one pending timer, rather than postponing it on every incoming token.
export const useThrottleMarkdownRender = (content: string, enable: boolean) => {
  const latest = useRef(content)
  latest.current = content
  const [output, setOutput] = useState(content)
  const interval = useRef(90)
  const started = useRef<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (started.current !== null) {
      interval.current = Math.min(350, Math.max(90, (performance.now() - started.current) * 2))
      started.current = null
    }
  }, [output])

  useEffect(() => {
    if (!enable) return
    if (content === output || timer.current !== null) return
    timer.current = setTimeout(() => {
      timer.current = null
      started.current = performance.now()
      setOutput(latest.current)
    }, interval.current)
  }, [content, enable, output])

  useEffect(() => {
    if (!enable) {
      setOutput(latest.current)
      started.current = null
    }
    return () => {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
    }
  }, [enable])

  return enable ? output : content
}
