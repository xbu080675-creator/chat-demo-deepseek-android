import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useOverlayBack, useSwipeDismiss } from '../../app/overlays.js'
import { useTranslate } from '../../i18n/index.js'
import { IconPanelLeftOutline16, IconSettingsOutline16, NewChatIcon } from '../base/icons.js'
import { setSiderCollapsed,useSettings,usesSystemKeyVault } from '../../services/settings.js'
import { readHarnessPlatform,type HarnessPlatformInfo } from '../../services/harness/platform.js'
import { useUnreadSessions } from '../../services/chat/unread.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import styles from './Sider.module.css'

/** 展开的侧边栏：名称与收起按钮、开启新对话、按时间分组的会话列表、底部设置；移动端放在抽屉里，收起按钮关闭抽屉 */
export const Sider = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const [now, setNow] = useState(Date.now)
  const zh=useSettings(s=>s.locale==='zh-CN')
  const streams=useChatStore(s=>s.streaming)
  const unread=useUnreadSessions(s=>s.ids)
  const [query,setQuery]=useState(''),[filter,setFilter]=useState<'all'|'running'|'approval'|'unread'>('all')
  const [runtime,setRuntime]=useState<HarnessPlatformInfo|null>(null)
  const android=usesSystemKeyVault()
  useEffect(()=>{if(!mobile||!android)return;let live=true;const poll=()=>void readHarnessPlatform().then(v=>{if(live)setRuntime(v)}).catch(()=>{if(live)setRuntime(null)});poll();const id=window.setInterval(poll,1500);return()=>{live=false;clearInterval(id)}},[mobile,android])
  const waiting=runtime?.chatState==='running'&&runtime.toolState==='awaiting-approval'?runtime.lastConversation:undefined
  const filtered=useMemo(()=>sessions.filter(s=>s.title.toLowerCase().includes(query.trim().toLowerCase())&&(filter==='all'||filter==='running'&&(Object.hasOwn(streams,s.id)||(runtime?.chatState==='running'&&runtime.lastConversation===s.id))||filter==='approval'&&s.id===waiting||filter==='unread'&&unread.includes(s.id))),[sessions,query,filter,streams,runtime,waiting,unread])
  const groups = useMemo(() => groupSessions(filtered, now, t), [filtered, now, t])
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.appName}>{t('appName')}</div>
        <IconButton
          size="m"
          icon={<IconPanelLeftOutline16 />}
          tooltip={t('collapseSiderbarButton')}
          tooltipPlacement="bottom"
          onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
        />
      </div>
      <button
        type="button"
        className={styles.newChat}
        onClick={() => {
          newChat()
          closeMobileSider()
        }}
      >
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      {mobile?<><input type="search" className={styles.search} placeholder={zh?'搜索对话…':'Search conversations…'} aria-label={zh?'搜索对话':'Search conversations'} value={query} onChange={e=>setQuery(e.currentTarget.value)}/><div className={styles.filters}>{(['all','running','approval','unread'] as const).map(f=><button key={f} type="button" aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f==='all'?(zh?'全部':'All'):f==='running'?(zh?'运行中':'Running'):f==='approval'?(zh?'待确认':'Approval'):(zh?'未读':'Unread')}</button>)}</div></>:null}
      <div className={styles.listWrap}>
        <div className={styles.list}>
          {groups.length===0?<p className={styles.empty}>{zh?'没有匹配的对话':'No matching conversations'}</p>:null}
          {groups.map((group) => (
            <div key={group.key} className={styles.section}>
              <div className={styles.sectionHeader}>{group.label}</div>
              {group.sessions.map((session) => (
                <SessionItem
                  key={session.id}
                  session={session}
                  active={session.id === activeId}
                  indicator={session.id===waiting?'approval':Object.hasOwn(streams,session.id)||(runtime?.chatState==='running'&&runtime.lastConversation===session.id)?'running':unread.includes(session.id)?'unread':undefined}
                  onDelete={() => setDeleting(session)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className={styles.bottom}>
        {mobile&&android?<button type="button" className={styles.host} onClick={()=>{closeMobileSider();openSettings('harness')}}><strong>{zh?'本机':'Local'}</strong><small>{runtime?.chatState==='running'?(zh?'运行中':'Running'):runtime?.runtimeState==='smoke-passed'?(zh?'就绪':'Ready'):(zh?'引擎详情':'Engine details')}</small></button>:null}
        <button type="button" className={styles.settings} onClick={() => openSettings('general')}>
          <span className={styles.settingsIcon}>
            <IconSettingsOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('settings')}</span>
        </button>
      </div>
      {deleting ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeSession(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
    </div>
  )
}

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = () => {
  const open = useMobileSider(state => state.open)
  const drawer = useRef<HTMLDivElement>(null)
  const mask = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(open)
  useEffect(() => {
    if (open) { setMounted(true); return }
    const timer = window.setTimeout(() => setMounted(false), 240)
    return () => window.clearTimeout(timer)
  }, [open])
  useEffect(() => { if (drawer.current) drawer.current.inert = !open }, [open, mounted])
  useOverlayBack(open, closeMobileSider, 30)
  useSwipeDismiss(drawer, open && mounted, 'left', closeMobileSider, mask)
  if (!mounted && !open) return null
  return <>
    <div ref={mask} className={styles.drawerMask} data-open={open} onClick={closeMobileSider} />
    <div ref={drawer} className={styles.drawer} data-open={open} aria-hidden={!open}>
      <Sider mobile />
    </div>
  </>
}
