import { useRef } from 'react'
import { useOverlayBack, useSwipeDismiss, useAnimatedClose } from '../../app/overlays.js'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { IconCloseOutline16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { closeSearchPanel, useSearchPanel } from './searchPanelState.js'
import { SourceCard } from './SourceCard.js'
import styles from './SearchPanel.module.css'

/** 右侧「搜索结果」面板 */
export const SearchPanel = () => {
  const t = useTranslate()
  const entry = useSearchPanel((state) => state.entry)
  const sources = useSearchPanel((state) => state.sources)
  const mobile = useIsMobile()
  const ref = useRef<HTMLElement>(null)
  const close = useAnimatedClose(ref, closeSearchPanel, 'right')
  useOverlayBack(!!entry, close, 40)
  useSwipeDismiss(ref, !!entry && mobile, 'right', closeSearchPanel)
  if (!entry) {
    return null
  }
  return (
    <aside ref={ref} className={styles.panel}>
      <div className={styles.header}>
        <div role="heading" className={styles.title}>
          {t('searchResult')}
        </div>
        <IconButton
          icon={<IconCloseOutline16 />}
          aria-label={t('close')}
          onClick={close}
        />
      </div>
      <div className={styles.content}>
        {sources.map((source) => (
          <SourceCard key={source.url} source={source} className={styles.item} />
        ))}
      </div>
    </aside>
  )
}
