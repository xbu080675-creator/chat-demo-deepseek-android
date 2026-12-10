import { memo, useLayoutEffect, useMemo } from 'react'
import type { Source } from '../../services/chat/view.js'
import { toMdAst } from '../../services/markdown/parse.js'
import { useScrollToBottom } from '../messages/scrollContext.js'
import { MarkdownAstRenderer } from './MarkdownAstRenderer.js'
import { useThrottleMarkdownRender } from './useThrottleMarkdownRender.js'
import './markdown.css'
import './highlight.css'

/**
 * 渲染链路：节流 → 解析 AST → 渲染。
 * 传入 sources 时把正文里的 [citation:N] 渲染为角标。
 */
type MarkdownProps = {
  content: string
  loading: boolean
  cacheKey: string
  className?: string
  article?: boolean
  disableLink: boolean
  sources?: Source[]
  finishImmediately?: boolean
  animateOnMount?: boolean
  playbackWindowMs?: number
  onPlaybackComplete?: () => void
}

export const Markdown = memo(function Markdown(props: MarkdownProps) {
  return <MarkdownContent key={props.cacheKey} {...props} />
})

const MarkdownContent = memo(function MarkdownContent({
  content,
  loading,
  cacheKey,
  className,
  article = false,
  disableLink,
  sources,
  finishImmediately = false,
  animateOnMount = false,
  playbackWindowMs,
  onPlaybackComplete,
}: MarkdownProps) {
  const scrollToBottom = useScrollToBottom()
  const visibleMarkdown = useThrottleMarkdownRender(content, loading, finishImmediately, animateOnMount, playbackWindowMs)
  // Notify only after React commits the complete visible text, not when the network ends.
  useLayoutEffect(() => {
    if (visibleMarkdown === content) onPlaybackComplete?.()
  }, [visibleMarkdown, content, onPlaybackComplete])
  const ast = useMemo(
    () => (visibleMarkdown ? toMdAst(visibleMarkdown, { sources, disableLink }) : null),
    [visibleMarkdown, sources, disableLink]
  )
  return ast ? (
    <MarkdownAstRenderer
      key={cacheKey}
      className={[className, article ? 'ds-article-output' : ''].filter(Boolean).join(' ')}
      ast={ast}
      loading={loading || visibleMarkdown !== content}
      onUpdate={scrollToBottom}
    />
  ) : null
})
