import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './Welcome.module.css'

/** 新对话：问候语 + 输入框。桌面端居中；移动端输入框吸底 */
export const Welcome = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  return (
    <div className={styles.container}>
      {isMobile ? <MobileHeader /> : null}
      <div className={styles.welcome}>
        <div className={styles.greeting}>
          {isMobile ? <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true" fill="none"><rect x="4" y="4" width="40" height="40" rx="15" fill="currentColor"/><path d="M14 21a10 10 0 0 1 10-10h1a10 10 0 0 1 0 20h-4l-7 5v-9a10 10 0 0 1 0-6Z" stroke="white" strokeWidth="2.5" strokeLinejoin="round"/><path d="M20 21h9M20 25h5" stroke="white" strokeWidth="2" strokeLinecap="round"/></svg> : null}
          <span>{t('welcomeMessageChat250808')}</span>
        </div>
        <ChatInput sessionId={null} />
        {isMobile ? <div className={styles.caveat}>{t('contentCaveat')}</div> : null}
      </div>
    </div>
  )
}
