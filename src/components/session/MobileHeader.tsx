import { IconMenuOutline20, IconNewChatOutline20, IconPlayMediaOutline16 } from '../base/icons.js'
import { useOpticalStage } from '../../app/useOpticalStage.js'
import { useTranslate } from '../../i18n/index.js'
import { newChat } from '../../services/chat/store.js'
import { useSettings } from '../../services/settings.js'
import { stopReadAloud, useReadAloud } from '../../services/speech/readAloud.js'
import { IconButton } from '../base/IconButton.js'
import { openMobileSider } from '../sider/mobileSiderState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import styles from './MobileHeader.module.css'

export const MobileHeader = ({ title }: { title?: string }) => {
  const t = useTranslate()
  const { stageRef, canvasRef } = useOpticalStage()
  const model = useSettings((state) => state.provider.model)
  const reading = useReadAloud((state) => state.status !== 'idle')
  return (
    <div ref={stageRef} className={styles.header + ' lens-stage'}>
      <canvas ref={canvasRef} className="lens-canvas" hidden aria-hidden="true" />
      <IconButton data-glass="small" size="xl" tone="primary" icon={<IconMenuOutline20 />} aria-label={t('expandSiderbarButton')} onClick={openMobileSider} />
      <button type="button" className={styles.title} onClick={() => openSettings('data')} aria-label="Model / API">
        {title && <span>{title}</span>}
        <small>{model} ▾</small>
      </button>
      {reading ? <IconButton data-glass="small" size="xl" tone="primary" icon={<IconPlayMediaOutline16 />} aria-label={t('ttsStop')} onClick={stopReadAloud} /> : null}
      <IconButton data-glass="small" size="xl" tone="primary" icon={<IconNewChatOutline20 />} aria-label={t('newChat')} onClick={newChat} />
    </div>
  )
}
