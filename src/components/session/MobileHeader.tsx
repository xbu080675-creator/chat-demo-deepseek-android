import { IconMenuOutline20, IconNewChatOutline20, IconPlayMediaOutline16 } from '../base/icons.js'
import { openSessionControls,closeSessionControls } from './sessionControlsState.js'
import { useTranslate } from '../../i18n/index.js'
import { newChat } from '../../services/chat/store.js'
import { useSettings } from '../../services/settings.js'
import { stopReadAloud, useReadAloud } from '../../services/speech/readAloud.js'
import { IconButton } from '../base/IconButton.js'
import { openMobileSider } from '../sider/mobileSiderState.js'
import styles from './MobileHeader.module.css'

export const MobileHeader = ({ title }: { title?: string }) => {
  const t = useTranslate()
  const model = useSettings((state) => state.provider.model)
  const engine=useSettings(s=>s.chatEngine)
  const zh=useSettings(s=>s.locale==='zh-CN')
  const workspace=useSettings(s=>s.harnessWorkspaceEnabled)
  const reading = useReadAloud((state) => state.status !== 'idle')
  return (
    <div className={styles.header}>
      <IconButton data-glass="small" size="xl" tone="primary" icon={<IconMenuOutline20 />} aria-label={t('expandSiderbarButton')} onClick={()=>{closeSessionControls();openMobileSider()}} />
      <button type="button" className={styles.title} onClick={openSessionControls} aria-label={zh?'当前会话信息':'Current conversation info'}>
        <span>{title||(zh?'新对话':'New conversation')}</span>
        <small>{engine==='harness'?(zh?'本机 · ':'Local · ')+(workspace?(zh?'工作区开启':'Workspace on'):'Agent'):model} ▾</small>
      </button>
      {reading ? <IconButton data-glass="small" size="xl" tone="primary" icon={<IconPlayMediaOutline16 />} aria-label={t('ttsStop')} onClick={stopReadAloud} /> : null}
      <IconButton size="xl" tone="primary" icon={<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16M18 9h1M18 13h1"/></svg>} aria-label={zh?'会话控制':'Session controls'} onClick={openSessionControls}/>
      <IconButton data-glass="small" size="xl" tone="primary" icon={<IconNewChatOutline20 />} aria-label={t('newChat')} onClick={newChat} />
    </div>
  )
}
