import { memo, useEffect, useMemo, useState } from 'react'
import { ensureKatex, type Katex } from '../../services/markdown/katex.js'

type MathHtmlResult =
  | { html: string; renderMode: 'katex' }
  | { html: string; renderMode: 'fallback' }

/** Render only the current formula. A partial/invalid formula must never
 * display an earlier formula from a reused React component. */
const useMathHtml = (input: string, isInline: boolean): MathHtmlResult => {
  const [katex, setKatex] = useState<Katex | null>(() => {
    const renderer = ensureKatex()
    // Attach a rejection handler immediately; the effect handles the result.
    if (renderer instanceof Promise) { void renderer.catch(() => {}); return null }
    return renderer
  })
  useEffect(() => {
    let active = true
    Promise.resolve(ensureKatex()).then(
      value => { if (active) setKatex(value) },
      () => { /* preserve the original text when the renderer cannot load */ }
    )
    return () => { active = false }
  }, [])
  return useMemo<MathHtmlResult>(() => {
    if (!katex) return { html: input, renderMode: 'fallback' }
    try {
      // Preserve the complete KaTeX-generated wrapper and MathML accessibility.
      const html = katex.renderToString(input, {
        throwOnError: true, strict: false, trust: false, displayMode: !isInline,
        maxExpand: 1000, maxSize: 20,
      })
      return { html, renderMode: 'katex' }
    } catch {
      return { html: input, renderMode: 'fallback' }
    }
  }, [input, isInline, katex])
}

export const MathBlock = memo(function MathBlock({ value }: { value: string }) {
  const { html, renderMode } = useMathHtml(value, false)
  if (renderMode === 'fallback') {
    return <span className="ds-markdown-math ds-math-fallback" style={{ display: 'block' }}>{html}</span>
  }
  return <span className="katex-display ds-markdown-math" dangerouslySetInnerHTML={{ __html: html }} />
})

export const InlineMath = memo(function InlineMath({ value, display = false }: { value: string; display?: boolean }) {
  const { html, renderMode } = useMathHtml(value, !display)
  if (renderMode === 'fallback') {
    return <span className="ds-math-fallback">{html}</span>
  }
  return <span className={display ? 'katex-display ds-markdown-math' : undefined} dangerouslySetInnerHTML={{ __html: html }} />
})
