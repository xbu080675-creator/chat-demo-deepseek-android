import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSettings } from '../../services/settings.js'
import { useIsMobile } from '../../app/viewport.js'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import { selectMessageVersion } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { AssistantMessage } from './AssistantMessage.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { UserMessage } from './UserMessage.js'
import { useEditState } from './editState.js'
import type { Message } from '../../services/chat/types.js'

/**
 * 会话共用可重试的附件上传失败入口，覆盖当前提问与历史消息中的附件。
 * 点击后按失败的回答重新补传附件并请求。
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}
import styles from './MessageList.module.css'

/** 距底部小于该值时视为在底部，流式内容增长时跟随 */
const STICKY_THRESHOLD = 40
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }

export const MessageList = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer: React.ReactNode
}) => {
  const isMobile = useIsMobile()
  const editing = useEditState(state => state?.sessionId === session.id)
  const zh = useSettings(state => state.locale === 'zh-CN')
  const chatFontSize=useSettings(state=>state.chatFontSize)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const stickyRef = useRef(true)
  const [following, setFollowingState] = useState(true)
  const interactionRef = useRef(false)
  const followFrame = useRef<number | null>(null)
  const cancelFollow = useCallback(() => {
    if (followFrame.current !== null) cancelAnimationFrame(followFrame.current)
    followFrame.current = null
  }, [])
  const setFollowing = useCallback((value: boolean) => {
    if (stickyRef.current !== value) {
      stickyRef.current = value
      setFollowingState(value)
    }
    if (!value) cancelFollow()
  }, [cancelFollow])
  const scrollTopRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  const messages = getVisibleMessages(session)
  const [previousVersions, setPreviousVersions] = useState(() =>
    buildMessageVersions(session, new Map())
  )
  const versions = useMemo(
    () => buildMessageVersions(session, previousVersions),
    [session, previousVersions]
  )
  if (versions !== previousVersions) {
    setPreviousVersions(versions)
  }
  const lastMessageId = messages.at(-1)?.id
  // Layout and Markdown updates share one scheduled follow operation.
  // Never write scrollTop while a hand, wheel or scrollbar owns the viewport.
  const scrollToBottom = useCallback(() => {
    if (useEditState.getState() || !stickyRef.current || interactionRef.current || followFrame.current !== null) return
    followFrame.current = requestAnimationFrame(() => {
      followFrame.current = null
      const el = scrollRef.current
      if (!el || useEditState.getState() || !stickyRef.current || interactionRef.current) return
      const bottom = Math.max(0, el.scrollHeight - el.clientHeight)
      if (Math.abs(el.scrollTop - bottom) > 1) el.scrollTop = bottom
      scrollTopRef.current = el.scrollTop
    })
  }, [])
  const jumpToBottom = useCallback(() => {
    interactionRef.current = false
    setFollowing(true)
    scrollToBottom()
  }, [setFollowing, scrollToBottom])

  // 内容、键盘和输入框高度变化时，继续遵循当前跟随状态。
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    if (!content || !scroll) {
      return
    }
    const observer = new ResizeObserver(scrollToBottom)
    observer.observe(content)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [isMobile, scrollToBottom])

  // 切换版本后将选择器留在原位置，避免回答长短变化导致操作区跳出视口。
  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    if (anchor && scroll) {
      const switcher = scroll.querySelector<HTMLElement>(
        `[data-message-version="${CSS.escape(anchor.messageId)}"]`
      )
      if (switcher) {
        scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
      }
      scrollTopRef.current = scroll.scrollTop
      restoreScrollRef.current = null
      return
    }
    interactionRef.current = false
    setFollowing(true)
    scrollToBottom()
  }, [session.id, lastMessageId, scrollToBottom, setFollowing])

  useEffect(closeSearchPanel, [session.id, lastMessageId])

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      restoreScrollRef.current = { messageId, top: anchorTop }
      setFollowing(false)
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [session.id, streaming, setFollowing]
  )

  // Pause before native scrolling starts, then keep the pause through
  // inertial scrolling. Returning towards the bottom may re-enable follow,
  // but layout changes alone never do so.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (stickyRef.current) scrollToBottom()
    else el.scrollTop = scrollTopRef.current
    scrollTopRef.current = el.scrollTop

    let touching = false
    let dragging = false
    let lastX = 0
    let lastY = 0
    let direction = 0
    let moved = false
    let settleTimer: ReturnType<typeof setTimeout> | null = null
    const nearBottom = () => el.scrollHeight - el.scrollTop - el.clientHeight <= STICKY_THRESHOLD
    const clearSettle = () => {
      if (settleTimer !== null) clearTimeout(settleTimer)
      settleTimer = null
    }
    const begin = () => {
      clearSettle()
      if (!interactionRef.current) { direction = 0; moved = false }
      interactionRef.current = true
      cancelFollow()
    }
    const settle = () => {
      clearSettle()
      if (touching || dragging) return
      settleTimer = setTimeout(() => {
        settleTimer = null
        if (!interactionRef.current) return
        interactionRef.current = false
        if (moved && direction > 0 && nearBottom()) setFollowing(true)
        if (stickyRef.current) scrollToBottom()
      }, 200)
    }
    const pause = (towardBottom: number) => {
      moved = true
      direction = towardBottom
      setFollowing(false)
    }
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!touch) return
      begin()
      touching = true
      lastX = touch.clientX
      lastY = touch.clientY
    }
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!touch || !touching) return
      const dy = touch.clientY - lastY
      const dx = touch.clientX - lastX
      if (Math.abs(dy) >= 5 && Math.abs(dy) >= Math.abs(dx)) {
        pause(dy < 0 ? 1 : -1)
        lastX = touch.clientX
        lastY = touch.clientY
      }
    }
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length) return
      touching = false
      settle()
    }
    const onWheel = (event: WheelEvent) => {
      if (!event.deltaY || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return
      begin()
      pause(event.deltaY > 0 ? 1 : -1)
      settle()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || event.target !== el) return
      begin()
      dragging = true
    }
    const onPointerUp = () => {
      if (!dragging) return
      dragging = false
      settle()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input,textarea,select,[contenteditable=true],button,a')) return
      const up = ['ArrowUp', 'PageUp', 'Home'].includes(event.key) || (event.key === ' ' && event.shiftKey)
      const down = ['ArrowDown', 'PageDown', 'End'].includes(event.key) || (event.key === ' ' && !event.shiftKey)
      if (!up && !down) return
      begin()
      pause(down ? 1 : -1)
      settle()
    }
    const onScroll = () => {
      const delta = el.scrollTop - scrollTopRef.current
      scrollTopRef.current = el.scrollTop
      if (!interactionRef.current) return
      // Touch/wheel direction is authoritative; scrollTop can also change
      // because of reflow. Only a scrollbar drag needs scroll-based direction.
      if (dragging && Math.abs(delta) > 1) pause(delta > 0 ? 1 : -1)
      settle()
    }
    const passive = { passive: true } as const
    el.addEventListener('touchstart', onTouchStart, passive)
    el.addEventListener('touchmove', onTouchMove, passive)
    el.addEventListener('touchend', onTouchEnd, passive)
    el.addEventListener('touchcancel', onTouchEnd, passive)
    el.addEventListener('wheel', onWheel, passive)
    el.addEventListener('pointerdown', onPointerDown, passive)
    window.addEventListener('pointerup', onPointerUp, passive)
    window.addEventListener('pointercancel', onPointerUp, passive)
    el.addEventListener('keydown', onKeyDown)
    el.addEventListener('scroll', onScroll, passive)
    return () => {
      clearSettle()
      cancelFollow()
      interactionRef.current = false
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchEnd)
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
      el.removeEventListener('keydown', onKeyDown)
      el.removeEventListener('scroll', onScroll)
    }
  }, [isMobile, scrollToBottom, setFollowing, cancelFollow])

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div ref={isMobile ? undefined : scrollRef} className={styles.container + (!isMobile && following ? ' ' + styles.following : '')}>
        <div ref={isMobile ? scrollRef : undefined} className={styles.scroll + (isMobile && following ? ' ' + styles.following : '')}>
          <div ref={contentRef} className={styles.column} style={{fontSize:chatFontSize,'--chat-body-size':`${chatFontSize}px`} as React.CSSProperties}>
            {messages.map((message, index) =>
              message.role === 'user' ? (
                <UserMessage
                  key={message.id}
                  sessionId={session.id}
                  message={message}
                  retryUploadId={uploadRetryId}
                  isFirst={index === 0}
                  isLast={index === lastIndex || index === lastIndex - 1}
                  busy={streaming}
                  versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                  onSelectVersion={selectVersion}
                />
              ) : (
                <AssistantMessage
                  key={message.id}
                  sessionId={session.id}
                  message={message}
                  isLast={index === lastIndex}
                  streaming={streaming && index === lastIndex}
                  busy={streaming}
                  versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                  onSelectVersion={selectVersion}
                />
              )
            )}
          </div>
          {!following ? (
            <div className={styles.jumpLayer}>
              <button type="button" className={styles.jumpButton} onClick={jumpToBottom}
                aria-label={zh ? '回到最新消息' : 'Jump to latest message'}>
                <span aria-hidden="true">↓</span> {zh ? '回到最新' : 'Latest'}
              </button>
            </div>
          ) : null}
        </div>
        <div style={editing ? { display: 'none' } : { display: 'contents' }} aria-hidden={editing}>{footer}</div>
      </div>
    </ScrollToBottomContext.Provider>
  )
}
