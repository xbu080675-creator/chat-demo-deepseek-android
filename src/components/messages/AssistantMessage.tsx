import { queryRequestBill, billingError } from '../../services/api/billing.js'
import type { BillingRecord } from '../../services/billingAdapter.js'
import { billingOrigin } from '../../services/billingAdapter.js'
import { estimateTokenCost } from '../../services/tokenPricing.js'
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
import { Modal } from '../base/Modal.js'
import { Markdown } from '../markdown/Markdown.js'
import { OutputViewer } from '../markdown/OutputViewer.js'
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
  const [usageOpen, setUsageOpen] = useState(false)
  const [viewerOpen, setViewerOpen] = useState(false)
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
          article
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
          article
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
            <IconButton
              icon={<TokenUsageIcon />}
              tooltip={zh ? '本轮 Token 用量' : 'Token usage'}
              tooltipPlacement="bottom"
              onClick={() => setUsageOpen(true)}
            />
            {copyText ? <CopyButton text={copyText} /> : null}
            {responseText && !refused ? <IconButton icon={<FullscreenOutputIcon />} tooltip={zh ? '全屏查看输出' : 'Fullscreen output'} tooltipPlacement="bottom" onClick={() => setViewerOpen(true)} /> : null}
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
      {viewerOpen && responseText && !refused ? <OutputViewer source={responseText}
        markdown={[answer?.markdown, notice?.presentation === 'response' ? notice.text : null].filter(Boolean).join('\n\n')}
        sources={view.sources} onClose={() => setViewerOpen(false)} /> : null}
      {usageOpen ? <TokenUsageDialog message={message} zh={zh} onClose={() => setUsageOpen(false)} /> : null}
    </div>
  )
})

const FullscreenOutputIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 2H2v4M10 2h4v4M2 10v4h4M14 10v4h-4" />
  </svg>
)

/** Stacked token icon, not a currency amount. */
const TokenUsageIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <ellipse cx="8" cy="4" rx="5.2" ry="2.2" />
    <path d="M2.8 4v4c0 1.2 2.3 2.2 5.2 2.2S13.2 9.2 13.2 8V4M2.8 8v4c0 1.2 2.3 2.2 5.2 2.2s5.2-1 5.2-2.2V8" />
  </svg>
)

const TokenUsageDialog = ({ message, zh, onClose }: {
  message: AssistantMessageType; zh: boolean; onClose: () => void
}) => {
  const counts = message.usage?.reportedTokens
  const reference = message.billing?.reference
  const profile = useSettings(state => state.profiles.find(p => p.id === reference?.profileId))
  const [bill, setBill] = useState<BillingRecord | null>(null)
  const [billError, setBillError] = useState('')
  const [billBusy, setBillBusy] = useState(false)
  const adapter = profile?.provider.billingAdapter
  const sameOrigin = !!(reference && profile && billingOrigin(profile.provider.baseUrl) === reference.origin)
  const hasId = adapter === 'new-api' ? !!reference?.requestId : adapter === 'openrouter' ? !!reference?.generationId : false
  const canQuery = sameOrigin && hasId && !!profile?.apiKey
  const cost = estimateTokenCost(counts, message.billing?.pricing, message.billing?.protocol ?? '')
  const money = (n: number) => n === 0 ? '0.00' : n < 0.000001 ? n.toExponential(3) : n.toLocaleString(zh ? 'zh-CN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
  const format = (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
      ? new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US').format(value) : '—'
  const rows = [
    [zh ? '输入 Token（合计）' : 'Input tokens (total)', counts?.input],
    [zh ? '缓存命中' : 'Cached input', counts?.cached],
    [zh ? '缓存未命中 / 基础输入' : 'Uncached / base input', counts?.uncached],
    [zh ? '缓存写入' : 'Cache write', counts?.cacheWrite],
    [zh ? '输出 Token' : 'Output tokens', counts?.output],
    [zh ? '其中：推理 Token' : 'Of which: reasoning tokens', counts?.reasoning],
  ] as const
  return (
    <Modal title={zh ? '本轮 Token 用量' : 'Token usage'} closable onClose={onClose}
      className={styles.usageModal} mainClassName={styles.usageMain}>
      <div className={styles.usageModel}>{message.model ?? (zh ? '未知模型' : 'Unknown model')}</div>
      <div className={styles.usageTotal}>
        <span>{zh ? '总用量' : 'Total usage'}</span>
        <strong>{format(counts?.total)} <small>tokens</small></strong>
      </div>
      {message.billing?.profileName ? <div className={styles.usageModel}>{message.billing.profileName}</div> : null}
      <div className={styles.usageTotal}>
        <span>{zh ? '本次请求预估费用' : 'Estimated request cost'}</span>
        <strong>{cost ? '¥' + money(cost.cny) : '—'}</strong>
      </div>
      {cost && cost.currency !== 'CNY' ? <div className={styles.usageModel}>{money(cost.base)} {cost.currency} × {message.billing?.pricing?.exchangeRate}</div> : null}
      <p className={styles.usageFootnote}>{cost
        ? (zh ? '按请求时保存的单价与汇率估算，未设置缓存价按普通输入价计算。仅最近一次请求，不含额外工具费用；非实际账单。' : 'Estimated using request-time rates. Unspecified cache prices use regular input price. Latest request only; excludes extra tool fees. Not an invoice.')
        : (zh ? '未保存本次请求价格，或 API 未返回足够的用量明细。可在 API 档案中设置新请求的价格。' : 'No request-time pricing or insufficient reported usage. Set prices in API profiles for future requests.')}</p>
      <div className={styles.usageTotal}>
        <span>{zh ? '服务商账单（只读核对）' : 'Provider bill (read-only lookup)'}</span>
        <strong>{bill?.usd !== undefined ? '
        {rows.map(([label, value]) => (
          <div key={label} className={styles.usageRow}>
            <dt>{label}</dt>
            <dd>{format(value)}{format(value) !== '—' ? <small> tokens</small> : null}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.usageFootnote}>
        {zh ? '统计来自本轮 API 响应。— 表示未提供或无法确定，不代表 0。缓存与推理明细不重复计入总量。' :
          'From the API response. — means unavailable or unknown, not zero. Cache and reasoning details are not added twice.'}
      </p>
      {!counts ? <p className={styles.usageFootnote}>{zh
        ? (message.usage ? '此历史记录没有可核实的分项统计。' : '服务端未返回可用的 Token 统计。')
        : (message.usage ? 'This older record has no verified token breakdown.' : 'The provider returned no usable token counts.')}</p> : null}
      {message.status !== 'done' ? <p className={styles.usageFootnote}>{zh ? '请求未正常完成，用量可能不完整。' : 'Request did not finish normally; usage may be incomplete.'}</p> : null}
    </Modal>
  )
}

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
 + money(bill.usd) : '—'}</strong>
      </div>
      {bill ? <dl className={styles.usageRows}>
        {([
          [zh ? '账单输入 Token' : 'Billed input tokens', bill.input],
          [zh ? '账单输出 Token' : 'Billed output tokens', bill.output],
          [zh ? '账单缓存 Token' : 'Billed cached tokens', bill.cached],
          [zh ? '账单推理 Token' : 'Billed reasoning tokens', bill.reasoning],
          [zh ? '服务商原始额度点数' : 'Raw quota units', bill.quota],
        ] as const).map(([label, value]) => <div key={label} className={styles.usageRow}><dt>{label}</dt><dd>{format(value)}</dd></div>)}
      </dl> : null}
      {bill ? <p className={styles.usageFootnote}>{bill.source === 'new-api'
        ? (zh ? '已按原请求 ID 匹配消费记录。美元额度按站点当前 quota_per_unit 折算，非充值实付。未提供的字段仍显示 —。' : 'Matched by original request ID. USD quota equivalent uses the site’s current quota_per_unit, not cash paid.')
        : (zh ? '已按 OpenRouter 生成 ID 查询。金额取服务商返回的 total_cost。' : 'Matched OpenRouter generation ID; amount is provider total_cost.')}</p> : null}
      {bill?.usd !== undefined && message.billing?.pricing?.currency === 'USD' ? <p className={styles.usageFootnote}>{zh ? '按请求时设置的美元兑换率折算' : 'Converted using request-time USD rate'}: ¥{money(bill.usd * message.billing.pricing.exchangeRate)}</p> : null}
      {reference?.requestId || reference?.generationId ? <p className={styles.usageFootnote}>{zh ? '请求标识：' : 'Request ID: '}{reference.requestId ?? reference.generationId}</p> : null}
      <Button variant="outlined" size="m" disabled={!canQuery || billBusy} onClick={async () => {
        if (!canQuery || !profile || !reference || billBusy) return
        setBillBusy(true); setBillError(''); setBill(null)
        try { setBill(await queryRequestBill(profile, reference)) }
        catch (e) { setBillError(billingError(e, zh)) }
        finally { setBillBusy(false) }
      }}>{billBusy ? (zh ? '正在核对…' : 'Checking…') : (zh ? '查询本次服务商账单' : 'Look up provider bill')}</Button>
      {!canQuery ? <p className={styles.usageFootnote}>{!reference || !reference.requestId && !reference.generationId
        ? (zh ? '历史回复或服务商未提供可用请求 ID，无法核对。' : 'No usable request ID for this reply.')
        : (zh ? '请在原 API 档案启用对应账单适配器，保留原地址及可用密钥。' : 'Enable the matching adapter in the original API profile with the same origin and valid key.')}</p> : null}
      {billError ? <p className={styles.usageFootnote} role="status">{billError}</p> : null}
      <dl className={styles.usageRows}>
        {rows.map(([label, value]) => (
          <div key={label} className={styles.usageRow}>
            <dt>{label}</dt>
            <dd>{format(value)}{format(value) !== '—' ? <small> tokens</small> : null}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.usageFootnote}>
        {zh ? '统计来自本轮 API 响应。— 表示未提供或无法确定，不代表 0。缓存与推理明细不重复计入总量。' :
          'From the API response. — means unavailable or unknown, not zero. Cache and reasoning details are not added twice.'}
      </p>
      {!counts ? <p className={styles.usageFootnote}>{zh
        ? (message.usage ? '此历史记录没有可核实的分项统计。' : '服务端未返回可用的 Token 统计。')
        : (message.usage ? 'This older record has no verified token breakdown.' : 'The provider returned no usable token counts.')}</p> : null}
      {message.status !== 'done' ? <p className={styles.usageFootnote}>{zh ? '请求未正常完成，用量可能不完整。' : 'Request did not finish normally; usage may be incomplete.'}</p> : null}
    </Modal>
  )
}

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
