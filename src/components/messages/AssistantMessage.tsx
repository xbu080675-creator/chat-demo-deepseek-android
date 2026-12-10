import { useSettings } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { IconRefreshOutline16, IconWarningOutline16 } from '../base/icons.js'
import { describeReply } from '../../services/chat/describe.js'
import { canContinueReply } from '../../services/chat/reply.js'
import { continueReply, regenerateReply } from '../../services/chat/store.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import type { AssistantMessage as AssistantMessageType } from '../../services/chat/types.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { IconButton } from '../base/IconButton.js'
import { Button } from '../base/Button.js'
import { Markdown } from '../markdown/Markdown.js'
import { SiteThumbnails } from '../search/SiteLogo.js'
import { toggleSearchPanel, useSearchPanel } from '../search/searchPanelState.js'
import { ReadAloudButton } from './ReadAloudButton.js'
import { CopyButton } from './CopyButton.js'
import { ReplyArea, getStepPlaybackText } from './ReplyArea.js'
import { useReplyView } from './useReplyView.js'
import {
  BranchSwitcher,
  type MessageVersions,
  type SelectMessageVersion,
} from './BranchSwitcher.js'
import styles from './AssistantMessage.module.css'

const TOP_UP_URL = 'https://platform.deepseek.com/top_up'

export const AssistantMessage = memo(function AssistantMessage({
  sessionId,
  message,
  isLast,
  streaming,
  busy,
  versions,
  onSelectVersion,
}: {
  sessionId: string
  message: AssistantMessageType
  isLast: boolean
  streaming: boolean
  busy: boolean
  versions: MessageVersions
  onSelectVersion: SelectMessageVersion
}) {
  const t = useTranslate()
  const zh = useSettings(state => state.locale === 'zh-CN')
  const canUsePrefill = useSettings(state => state.provider.mode === 'deepseek')
  const view = useReplyView(message, streaming)
  const panelEntry = useSearchPanel((state) => state.entry)
  const notice = streaming ? null : describeReply(message)
  // 安全拒绝：已下发的思考与正文按协议丢弃，只显示模板答复。
  const refused = message.stopReason === 'refusal'
  const answer = refused ? null : view.answer
  // The network can receive the final answer while a reasoning Markdown
  // component still has buffered characters to reveal. Gate presentation only.
  const live = useRef({ id: message.id, seen: streaming })
  if (live.current.id !== message.id) live.current = { id: message.id, seen: streaming }
  else if (streaming) live.current.seen = true
  const [stepPlayback, setStepPlayback] = useState<{
    id: string; open: boolean; skip: boolean; skipAll: boolean; done: Record<string, string>
  }>(() => ({ id: message.id, open: true, skip: false, skipAll: false, done: {} }))
  const currentPlayback = stepPlayback.id === message.id ? stepPlayback : { id: message.id, open: true, skip: false, skipAll: false, done: {} as Record<string, string> }
  const onStepComplete = useCallback((key: string, text: string) => {
    setStepPlayback(previous => {
      const state = previous.id === message.id ? previous : { id: message.id, open: true, skip: false, skipAll: false, done: {} as Record<string, string> }
      return state.done[key] === text ? state : { ...state, done: { ...state.done, [key]: text } }
    })
  }, [message.id])
  const onOpenChange = useCallback((open: boolean) => {
    setStepPlayback(previous => {
      const state = previous.id === message.id ? previous : { id: message.id, open: true, skip: false, skipAll: false, done: {} as Record<string, string> }
      return { ...state, open, skip: state.skip || !open }
    })
  }, [message.id])
  const skipAnimation = useCallback(() => {
    setStepPlayback(previous => {
      const state = previous.id === message.id ? previous : { id: message.id, open: true, skip: false, skipAll: false, done: {} as Record<string, string> }
      return { ...state, skip: true, skipAll: true }
    })
  }, [message.id])
  const answerMarkdown = answer?.markdown ?? ''
  const onAnswerComplete = useCallback(() => onStepComplete('$answer', answerMarkdown), [onStepComplete, answerMarkdown])
  const interrupted = message.status === 'stopped' || message.status === 'error'
  const finishImmediately = interrupted || currentPlayback.skipAll
  const animateReply = live.current.seen && !finishImmediately
  const hasPendingSteps = animateReply && !currentPlayback.skip &&
    view.steps.some(step => {
      if (step.type !== 'thinking' && step.type !== 'text') return false
      const text = getStepPlaybackText(step)
      return !!text && currentPlayback.done[step.key] !== text
    })
  const waitingForPlayback = !!answer && hasPendingSteps
  const hasPendingAnswer = animateReply && !!answerMarkdown && currentPlayback.done['$answer'] !== answerMarkdown
  const playing = !refused && (hasPendingSteps || hasPendingAnswer)
  const waitingForContent = streaming && !view.answer && view.steps.length === 0
  const buffered = message.deliveryMode === 'buffered'
  const responseText = [answer?.text, notice?.presentation === 'response' ? notice.text : null]
    .filter(Boolean)
    .join('\n\n')
  const copyText = responseText || notice?.text
  const waiting = streaming && view.steps.length === 0 && !view.answer && !message.thinking
  const summaryEntry = `${message.id}-summary`
  return (
    <div className={styles.message}>
      {buffered || waitingForContent ? (
        <div className={styles.deliveryNotice}>
          {waitingForContent ? (
            <WaitingStatus startedAt={message.createdAt} buffered={buffered} zh={zh} />
          ) : buffered ? (
            interrupted ? (zh ? '兼容模式 · 请求已中止或失败' : 'Compatibility · Request stopped or failed') :
              playing ? (zh ? '兼容模式 · 完整回复已接收，正在本地播放（非实时流式）' : 'Compatibility · Complete response received, local playback (not live)') :
                (zh ? '兼容模式 · 完整回复（非实时流式）' : 'Compatibility · Complete response (not live)')
          ) : null}
        </div>
      ) : null}
      {refused ? null : (
        <ReplyArea
          message={message}
          view={view}
          streaming={streaming}
          hasResponse={!!responseText}
          open={currentPlayback.open}
          onOpenChange={onOpenChange}
          animateOnMount={animateReply && !currentPlayback.skip}
          finishStepPlayback={finishImmediately || currentPlayback.skip}
          waitingForPlayback={waitingForPlayback}
          onStepComplete={onStepComplete}
        />
      )}
      {answer && !waitingForPlayback ? (
        <Markdown
          className="ds-assistant-message-main-content"
          content={answer.markdown}
          loading={streaming}
          finishImmediately={finishImmediately}
          animateOnMount={animateReply}
          playbackWindowMs={buffered ? Math.min(2500, Math.max(700, answerMarkdown.length * 24)) : undefined}
          onPlaybackComplete={animateReply ? onAnswerComplete : undefined}
          cacheKey={message.id}
          disableLink={false}
          sources={view.sources}
        />
      ) : null}
      {waiting ? (
        <div className={styles.waiting}>
          {[0, 1, 2].map((index) => (
            <span key={index} className={styles.waitingDot} />
          ))}
        </div>
      ) : null}
      {notice?.presentation === 'response' ? (
        <Markdown
          className="ds-assistant-message-main-content"
          content={notice.text}
          loading={false}
          cacheKey={`${message.id}-template`}
          disableLink={false}
        />
      ) : notice ? (
        <div className={styles.notice}>
          <IconWarningOutline16 />
          <span>
            {notice.text}
            {notice.action === 'apiKey' ? (
              <>
                {' '}
                <button
                  type="button"
                  className={styles.noticeAction}
                  onClick={() => openSettings('data')}
                >
                  {t('changeApiKey')}
                </button>
              </>
            ) : null}
            {notice.action === 'topUp' && canUsePrefill ? (
              <>
                {' '}
                <a
                  className={styles.noticeAction}
                  href={TOP_UP_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('topUp')}
                </a>
              </>
            ) : null}
          </span>
        </div>
      ) : null}
      {!streaming && !refused && view.searchResults.length > 0 ? (
        <div
          className={clsx(styles.summary, panelEntry === summaryEntry && styles.summaryActive)}
          onClick={() => toggleSearchPanel(summaryEntry, view.searchResults)}
        >
          <SiteThumbnails sources={view.searchResults} />
          <span>
            {t(
              view.searchResults.length === 1 ? 'messageSearchSummary' : 'messageSearchSummaries',
              { count: view.searchResults.length }
            )}
          </span>
        </div>
      ) : null}
      {playing ? (
        <div className={styles.playbackActions}>
          <Button size="s" variant="outlined" onClick={skipAnimation}>
            {zh ? '跳过动画' : 'Skip animation'}
          </Button>
        </div>
      ) : null}
      {streaming || playing ? null : (
        <div className={styles.bottom}>
          <BranchSwitcher versions={versions} disabled={busy} onSelect={onSelectVersion} />
          <div className={clsx(styles.actions, isLast && styles.alwaysShow)}>
            {copyText ? <CopyButton text={copyText} /> : null}
            {responseText && !refused && canUsePrefill ? (
              <ReadAloudButton messageId={message.id} text={responseText} />
            ) : null}
            <IconButton
              icon={<IconRefreshOutline16 />}
              tooltip={t('regenerate')}
              tooltipPlacement="bottom"
              disabled={busy || refused}
              onClick={() => {
                stopReadAloud()
                regenerateReply(sessionId, message.id)
              }}
            />
          </div>
          {isLast && canUsePrefill && canContinueReply(message) ? (
            <Button
              variant="outlined"
              size="s"
              className={styles.continueButton}
              disabled={busy}
              onClick={() => {
                stopReadAloud()
                continueReply(sessionId, message.id)
              }}
            >
              {t('continueGenerating')}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
})

/** Elapsed waiting time, not an estimate of model completion. */
const WaitingStatus = ({ startedAt, buffered, zh }: { startedAt: number; buffered: boolean; zh: boolean }) => {
  const elapsed = () => Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
  const [seconds, setSeconds] = useState(elapsed)
  useEffect(() => {
    const timer = setInterval(() => setSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))), 1000)
    return () => clearInterval(timer)
  }, [startedAt])
  return <span>{zh
    ? (buffered ? '兼容模式 · 等待服务端返回完整回复（非实时流式）' : '等待服务端返回内容') + ' · 已等待 ' + seconds + ' 秒'
    : (buffered ? 'Compatibility · Waiting for complete response (not live)' : 'Waiting for server response') + ' · ' + seconds + 's elapsed'}</span>
}
