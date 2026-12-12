import clsx from 'clsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  IconDarkOutline16,
  IconDownloadOutline16,
  IconFollowsystemOutline16,
  IconLightOutline16,
  IconLoadingOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import {
  BackupError,
  clearHistory,
  exportHistory,
  importHistory,
} from '../../services/chat/backup.js'
import { useChatStore } from '../../services/chat/store.js'
import { regionCodes, getRegionName, getLocationParts, provinces } from '../../services/location.js'
import {
  setLocale,
  setChatFontSize,
  setLocation,
  setThemePreference,
  setTtsVoice,
  useSettings,
  type ThemePreference,
} from '../../services/settings.js'
import { useTranslate, type TranslationKey, type TranslationMessage } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import { ProviderSettings } from './ProviderSettings.js'
import { DeviceAccessSettings } from './DeviceAccessSettings.js'
import { AppearanceSettings } from './AppearanceSettings.js'
import { APP_VERSION } from '../../services/updates.js'
import { openSettings } from './settingsDialogState.js'
import './settings-hub.css'
import { StorageSettings } from './StorageSettings.js'
import { HarnessSettings } from './HarnessSettings.js'
import { RuntimeSetupProgress } from './RuntimeSetup.js'
import { UpdateSettings } from './UpdateSettings.js'
import styles from './Settings.module.css'

/**
 * 设置弹窗：分「通用设置」（主题、语言、朗读音色、位置）与「数据管理」（API Key、导入、导出、删除）。
 * 桌面端为居中弹窗、左侧导航；移动端为底部弹层、导航横排在内容上方
 */
export const SettingsDialog = () => {
  const open = useSettingsDialog((state) => state.open)
  const historyImport = useHistoryImport()
  return open ? <SettingsContent historyImport={historyImport} /> : null
}

type Page = Exclude<SettingsSection,'home'|'data'|'general'>
const groups: {id:Page; zh:string; en:string; sub:string; enSub:string; icon:string}[]=[
  {id:'provider',zh:'模型与 API',en:'Models & API',sub:'连接档案、模型、协议与费用',enSub:'Profiles, models, protocols and costs',icon:'api'},
  {id:'harness',zh:'本机引擎',en:'Local engine',sub:'执行引擎、运行环境与诊断',enSub:'Engine, runtime and diagnostics',icon:'agent'},
  {id:'appearance',zh:'个性化',en:'Appearance',sub:'主题、大肥鱼与美化资源包',enSub:'Theme, mascot and art packs',icon:'art'},
  {id:'preferences',zh:'通用偏好',en:'Preferences',sub:'语言、朗读和位置',enSub:'Language, voice and location',icon:'settings'},
  {id:'privacy',zh:'安全与设备',en:'Security & device',sub:'系统密钥库、Shizuku、后台保护',enSub:'Vault, Shizuku and background protection',icon:'shield'},
  {id:'storage',zh:'存储管理',en:'Storage',sub:'运行时大小、旧版本与缓存统计',enSub:'Runtime size, old versions and cache',icon:'data'},
  {id:'history',zh:'数据与备份',en:'Data & backups',sub:'聊天记录、导入导出与清理',enSub:'History, import, export and cleanup',icon:'data'},
  {id:'about',zh:'关于与更新',en:'About & updates',sub:'版本、诊断、开源及素材许可',enSub:'Version, diagnostics and licenses',icon:'info'},
]
const glyphs:Record<string,string>={api:'M4 5h16v14H4z M8 9h8 M8 13h5',agent:'M4 6h16v12H4z M8 10l3 2-3 2 M13 14h3',art:'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-3.5 1.5 1.5 0 0 1 1-2.5h2a4 4 0 0 0 4-4c0-4-4-8-9-8z M7 10h.01 M12 7h.01 M17 10h.01',settings:'M4 7h16 M4 12h16 M4 17h16 M9 4v6 M15 9v6 M8 14v6',shield:'M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6z M8 12l3 3 5-6',data:'M4 6c0-4 16-4 16 0v12c0 4-16 4-16 0z M4 6c0 4 16 4 16 0 M4 12c0 4 16 4 16 0',info:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 11v6 M12 7h.01'}
const HubIcon=({name}:{name:string})=><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={glyphs[name]}/></svg>
const SettingsContent = ({historyImport}:{historyImport:ReturnType<typeof useHistoryImport>}) => {
  const t=useTranslate()
  const zh=useSettings(s=>s.locale==='zh-CN')
  const route=useSettingsDialog(s=>s.section)
  const section=route==='data'?'provider':route==='general'?'home':route
  const page=groups.find(g=>g.id===section)
  const [query,setQuery]=useState('')
  const searchTerms:Partial<Record<Page,string>>={provider:'key token api 模型 价格 用量 缓存 费用',harness:'ubuntu node harness agent sdk shell 引擎 工具 自测 诊断',appearance:'字体 字号 大肥鱼 theme mascot font',privacy:'adb shizuku 授权 权限 后台',storage:'apk 空间 清理 文件 体积 runtime cache 存储',history:'历史 备份 导入 导出',about:'更新 版本 update',preferences:'语言 位置 朗读 locale'}
  const filtered=groups.filter(g=>[g.zh,g.en,g.sub,g.enSub,searchTerms[g.id]??''].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const engine=useSettings(s=>s.chatEngine)
  const model=useSettings(s=>s.provider.model)
  const hasKey=useSettings(s=>Boolean(s.apiKey))
  const chatFontSize=useSettings(s=>s.chatFontSize)
  const historyDelete=useHistoryDelete()
  const replacingHistory=useChatStore(s=>s.importingHistory)
  const historyBusy=historyImport.busy||historyDelete.busy||replacingHistory
  const contentRef=useRef<HTMLDivElement>(null)
  useEffect(()=>{contentRef.current?.scrollTo(0,0)},[section])
  const dismiss=()=>{if(!historyDelete.busy){historyImport.dismiss();closeSettings()}}
  return <>
    <Modal title={page?(zh?page.zh:page.en):t('settings')} closable className={clsx(styles.dialog,'settings-hub')} mainClassName={styles.dialogMain} onClose={dismiss} onBack={section==='home'?undefined:()=>{if(!historyDelete.busy)openSettings('home')}}>
      <div ref={contentRef} className={clsx(styles.content,'settings-hub-content')}>
        <RuntimeSetupProgress />
        {section==='home'?<>
          <div className="settings-overview"><div className="settings-overview-mark"><HubIcon name="agent"/></div><div><strong>{zh?'AI 工作站':'AI workstation'}</strong><small>{engine==='harness'?'Harness · '+(zh?'Agent':'Agent'):(zh?'普通聊天':'Direct chat')} · v{APP_VERSION}</small><small>{hasKey?model:(zh?'尚未配置 API':'API not configured')}</small></div></div>
          <input className="settings-search" type="search" aria-label={zh?'搜索设置':'Search settings'} placeholder={zh?'搜索设置…':'Search settings…'} value={query} onChange={e=>setQuery(e.currentTarget.value)}/>
          {filtered.length===0?<p role="status">{zh?'没有匹配的设置':'No matching settings'}</p>:null}
          <div className="settings-menu">{filtered.map(g=><button key={g.id} type="button" className="settings-entry" onClick={()=>openSettings(g.id)}><span className="settings-entry-icon"><HubIcon name={g.icon}/></span><span className="settings-entry-text"><strong>{zh?g.zh:g.en}</strong><small>{zh?g.sub:g.enSub}</small></span><span aria-hidden="true" className="settings-chevron">›</span></button>)}</div>
        </>:<>
          <button className="settings-return" type="button" onClick={()=>openSettings('home')}>‹ {zh?'全部设置':'All settings'}</button>
          {page?<p className="settings-page-desc">{zh?page.sub:page.enSub}</p>:null}
          {section==='provider'?<ProviderSettings/>:null}
          {section==='harness'?<HarnessSettings/>:null}
          {section==='appearance'?<><ThemeSetting/><section className="settings-note"><strong>{zh?'聊天正文字号':'Message font size'} · {chatFontSize}px</strong><label><input aria-label={zh?'聊天正文字号':'Message font size'} type="range" min={14} max={22} step={1} value={chatFontSize} onChange={e=>setChatFontSize(Number(e.currentTarget.value))}/></label><small style={{fontSize:chatFontSize,lineHeight:1.5}}>{zh?'这是一段聊天正文预览。':'This is a message preview.'}</small></section><AppearanceSettings/></>:null}
          {section==='preferences'?<><LocaleSetting/><TtsVoiceSetting/><LocationSetting/><LocationPrivacyNote/></>:null}
          {section==='privacy'?<><div className="settings-note"><strong>{zh?'凭据保护':'Credential protection'}</strong><small>{zh?'Android Keystore 加密保存；卸载或清除数据可能丢失密钥。':'Android Keystore encrypted storage; uninstall or data clearing may remove keys.'}</small></div><DeviceAccessSettings zh={zh}/><UpdateSettings part="background"/></>:null}
          {section==='storage'?<StorageSettings zh={zh}/>:null}
          {section==='history'?<><ImportHistory historyImport={historyImport} disabled={historyBusy}/><ExportHistory disabled={historyBusy}/><div className="settings-danger-zone"><SettingCell label={t('deleteAllSessions')} status={null} action={<Button variant="dangerOutlined" size="m" className={styles.cellButton} disabled={historyBusy} onClick={historyDelete.open}>{t('delete')}</Button>}/></div></>:null}
          {section==='about'?<><UpdateSettings part="about"/><div className="settings-note"><strong>{zh?'美术资源与许可':'Artwork & licenses'}</strong><small>{zh?'大肥鱼为非官方社区形象，内置素材遵循 CC BY-NC-SA 4.0；第三方资源包适用其独立授权。':'Unofficial community mascot, bundled art under CC BY-NC-SA 4.0. Imported packs retain their own licenses.'}</small><a href="./mascot/ATTRIBUTION.md" target="_blank" rel="noreferrer">{zh?'内置素材完整署名':'Bundled artwork attribution'}</a></div></>:null}
        </>}
      </div>
    </Modal>
    {historyImport.file?<ImportConfirm historyImport={historyImport}/>:null}
    {historyDelete.opened?<DeleteAllConfirm historyDelete={historyDelete}/>:null}
  </>
}

/** 删除确认保留在设置之上；失败可重试，成功只关闭确认弹窗。 */
const DeleteAllConfirm = ({
  historyDelete,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('deleteAllSessionsModalTitle')}
      className={styles.deleteConfirm}
      onClose={historyDelete.cancel}
      footer={
        <div className={styles.deleteActions} aria-busy={historyDelete.busy}>
          <Button
            variant="outlined"
            autoFocus
            disabled={historyDelete.busy}
            onClick={historyDelete.cancel}
          >
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={historyDelete.busy}
            onClick={() => void historyDelete.confirm()}
          >
            {t(historyDelete.busy ? 'historyDeleting' : 'deleteAllSessions')}
          </Button>
        </div>
      }
    >
      {t('deleteAllSessionsModalDescription')}
    </Modal>
  )
}

const useHistoryDelete = () => {
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const deleting = useRef(false)

  const confirm = async () => {
    if (deleting.current) {
      return
    }
    deleting.current = true
    setBusy(true)
    try {
      await clearHistory()
      setOpened(false)
      showToast({ key: 'historyDeleted' })
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  return {
    opened,
    busy,
    open: () => setOpened(true),
    cancel: () => {
      if (!deleting.current) {
        setOpened(false)
      }
    },
    confirm,
  }
}

const LocationSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const province =
    location?.region === 'CN'
      ? provinces.find((item) => item.code === location.province)
      : undefined

  const zh = locale === 'zh-CN'
  return (
    <SettingCell
      label={t('settingsLocation')}
      status={null}
      className={styles.locationCell}
      action={
        <div className={styles.locationSelectors}>
          <Select
            ariaLabel={t('settingsLocationRegion')}
            className={styles.regionSelect}
            value={location?.region ?? ''}
            placeholder={locale === 'zh-CN' ? '不提供位置' : 'No location'}
            options={[{ value: '', label: locale === 'zh-CN' ? '不提供位置' : 'No location' }, ...regionCodes
              .map(code => ({ value: code, label: getRegionName(code, locale) }))
              .sort((a, b) => a.label.localeCompare(b.label, locale))]}
            onChange={value => setLocation(value ? { region: value } : null)}
          />
          {location?.region === 'CN' ? (
            <>
              <Select
                ariaLabel={t('settingsLocationProvince')}
                className={styles.provinceSelect}
                value={province?.code ?? ''}
                placeholder={t('settingsLocationProvince')}
                options={provinces.map((item) => ({ value: item.code, label: item.name }))}
                onChange={(value) => {
                  if (value !== province?.code) {
                    setLocation({ region: 'CN', province: value || undefined })
                  }
                }}
              />
              <Select
                ariaLabel={t('settingsLocationCity')}
                className={styles.citySelect}
                value={province ? (location?.city ?? '') : ''}
                disabled={!province?.cities.length}
                placeholder={t('settingsLocationCity')}
                options={
                  province?.cities.map((item) => ({ value: item.code, label: item.name })) ?? []
                }
                onChange={(value) => {
                  if (province) {
                    setLocation({ region: 'CN', province: province.code, city: value || undefined })
                  }
                }}
              />
            </>
          ) : null}
          {location ? (
            <div className={styles.locationDetails}>
              {location.region !== 'CN' ? (
                <>
                  <LocationTextField key={location.region + '-province'} label={zh ? '州 / 省 / 都道府县（选填）' : 'State / province (optional)'} value={location.province}
                    onSave={value => setLocation({ ...location, province: value, city: undefined, district: undefined })} />
                  <LocationTextField key={location.region + '-city-' + (location.province ?? '')} label={zh ? '城市（选填）' : 'City (optional)'} value={location.city}
                    onSave={value => setLocation({ ...location, city: value, district: undefined })} />
                </>
              ) : null}
              <LocationTextField key={[location.region, location.province, location.city, 'district'].join(':')} label={zh ? '区 / 县 / 镇（选填）' : 'District / county / town (optional)'} value={location.district}
                onSave={value => setLocation({ ...location, district: value })} />
              <span className={styles.locationPreview}>{getLocationParts(location, locale).join(' / ')}</span>
            </div>
          ) : null}
        </div>
      }
    />
  )
}

/** Commit on blur or Enter so IME composition and spaces aren't interrupted by normalization. */
const LocationTextField = ({ label, value, onSave }: { label: string; value?: string; onSave: (value: string | undefined) => void }) => (
  <label className={styles.locationField}>
    <span>{label}</span>
    <input type="text" maxLength={100} defaultValue={value ?? ''} onBlur={event => {
      const next = event.currentTarget.value.trim() || undefined
      if (next !== value) onSave(next)
    }} onKeyDown={event => {
      if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
        event.preventDefault()
        event.currentTarget.blur()
      }
    }} />
  </label>
)

const LocaleSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  return (
    <SettingCell
      label={t('settingsLocalePreference')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsLocalePreference')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settingsLocaleZhCN'), lang: 'zh-CN' },
            { value: 'en-US', label: t('settingsLocaleEnUS'), lang: 'en' },
          ]}
          onChange={setLocale}
        />
      }
    />
  )
}

/** 朗读音色：stella（海星，女声）/ tide（暗潮，男声） */
const TtsVoiceSetting = () => {
  const t = useTranslate()
  const ttsVoice = useSettings((state) => state.ttsVoice)
  const nativeTools = useSettings(state => state.provider.mode === 'deepseek')
  const zh = useSettings(state => state.locale === 'zh-CN')
  if (!nativeTools) return <SettingCell label={t('settingsTtsVoice')} status={null}
    action={<span style={{ fontSize: 12, color: 'var(--dsw-alias-label-secondary)' }}>{zh ? '当前 API 未接入朗读服务' : 'No TTS service configured for this API'}</span>} />
  return (
    <SettingCell
      label={t('settingsTtsVoice')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsTtsVoice')}
          value={ttsVoice}
          options={[
            { value: 'stella', label: t('settingsTtsVoiceStella') },
            { value: 'tide', label: t('settingsTtsVoiceTide') },
          ]}
          onChange={setTtsVoice}
        />
      }
    />
  )
}

/** 覆盖导入的二次确认，叠在设置弹窗上 */
const ImportConfirm = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('historyImportConfirmTitle')}
      className={styles.importConfirm}
      onClose={historyImport.cancel}
      footer={
        <>
          <Button variant="outlined" size="m" autoFocus onClick={historyImport.cancel}>
            {t('cancel')}
          </Button>
          <Button variant="dangerOutlined" size="m" onClick={() => void historyImport.confirm()}>
            {t('historyImportConfirm')}
          </Button>
        </>
      }
    >
      <div className={styles.importConfirmText}>{t('historyImportConfirmDescription')}</div>
    </Modal>
  )
}

const themeOptions: { value: ThemePreference; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'avatarMenuSettingsDialogThemeSelectLightOption',
    icon: <IconLightOutline16 />,
  },
  {
    value: 'dark',
    label: 'avatarMenuSettingsDialogThemeSelectDarkOption',
    icon: <IconDarkOutline16 />,
  },
  {
    value: 'system',
    label: 'avatarMenuSettingsDialogThemeSelectSystemOption',
    icon: <IconFollowsystemOutline16 />,
  },
]

/**
 * 主题项：标题下方浅色 / 深色 / 跟随系统三个选块。
 * 与下方语言选项连续排列。
 */
const ThemeSetting = () => {
  const t = useTranslate()
  const themePreference = useSettings((state) => state.themePreference)
  const label = t('avatarMenuSettingsDialogThemeItemLabel')
  return (
    <div className={styles.theme}>
      {label}
      <div role="radiogroup" aria-label={label} className={styles.themeOptions}>
        {themeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={themePreference === option.value}
            className={clsx(
              styles.themeOption,
              themePreference === option.value && styles.themeOptionSelected
            )}
            onClick={() => setThemePreference(option.value)}
          >
            {option.icon}
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** `reason` 为失败原因的文案 key，展示时按当前语言翻译后填入 `message` 参数。 */
type Status = (TranslationMessage & { error?: boolean; reason?: TranslationKey }) | null

/** 导出失败附带原因：预期的错误用对应文案作原因，其他错误用错误信息。 */
const errorStatus = (key: TranslationKey, error: unknown): Status => ({
  key,
  ...(error instanceof BackupError
    ? { reason: error.key }
    : { params: { message: error instanceof Error ? error.message : String(error) } }),
  error: true,
})

const SettingCell = ({
  label,
  description,
  status,
  action,
  className,
}: {
  label: string
  description?: string
  status: Status
  action: ReactNode
  className?: string
}) => {
  const t = useTranslate()
  return (
    <div className={clsx(styles.cell, styles.row, className)}>
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {status || description ? (
          <div className={clsx(styles.description, status?.error && styles.error)}>
            {status
              ? t(status.key, status.reason ? { message: t(status.reason) } : status.params)
              : description}
          </div>
        ) : null}
      </div>
      {action}
    </div>
  )
}

/** 选文件后先提示覆盖；确认后才检查文件并执行导入，任何错误都提示导入失败。 */
const useHistoryImport = () => {
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<{ processed: number; total?: number } | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const importing = useRef(false)

  const confirm = async () => {
    if (!file || importing.current) {
      return
    }
    importing.current = true
    setFile(null)
    setProgress({ processed: 0 })
    setStatus(null)
    try {
      const count = await importHistory(file, (processed, total) =>
        setProgress({ processed, total })
      )
      setStatus({ key: count === 1 ? 'historyImportedOne' : 'historyImported', params: { count } })
    } catch {
      setStatus({ key: 'historyImportFailed', error: true })
    } finally {
      importing.current = false
      setProgress(null)
    }
  }

  return {
    file,
    busy: progress !== null,
    progress,
    status,
    select: setFile,
    cancel: () => setFile(null),
    dismiss: () => {
      setFile(null)
      setStatus(null)
    },
    confirm,
  }
}

/** 导入 = 覆盖：用选中文件替换本地全部会话与附件。 */
const ImportHistory = ({
  historyImport,
  disabled,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
  disabled: boolean
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)
  const { progress } = historyImport

  return (
    <SettingCell
      className={progress ? styles.importing : undefined}
      label={t('historyImport')}
      description={t('historyImportDescription')}
      status={historyImport.status}
      action={
        <>
          <Button
            variant="outlined"
            size="m"
            className={clsx(styles.cellButton, styles.uploadButton)}
            aria-busy={historyImport.busy}
            aria-label={historyImport.busy ? t('historyImport') : undefined}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {progress ? (
              <IconLoadingOutline16 />
            ) : (
              <>
                <IconUploadOutline14 />
                {t('upload')}
              </>
            )}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                historyImport.select(file)
              }
            }}
          />
          {progress?.total !== undefined && (
            <div className={styles.importProgress}>
              <div
                className={styles.importTrack}
                role="progressbar"
                aria-label={t('historyImport')}
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.processed}
              >
                <span
                  style={{
                    width: `${progress.total ? (progress.processed / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <span>
                {progress.processed} / {progress.total}
              </span>
            </div>
          )}
        </>
      }
    />
  )
}

/** 将全部会话及图片导出为 ZIP 文件并下载 */
const ExportHistory = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const empty = useChatStore((state) => state.sessions.length === 0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  const onExport = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportHistory()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCell
      label={t('exportAllLabel')}
      description={t('historyExportDescription')}
      status={status}
      action={
        <Button
          variant="outlined"
          size="m"
          className={styles.cellButton}
          disabled={disabled || busy || empty}
          onClick={() => void onExport()}
        >
          <IconDownloadOutline16 />
          {t('exportAllDownload')}
        </Button>
      }
    />
  )
}

const LocationPrivacyNote = () => {
  const zh = useSettings(state => state.locale === 'zh-CN')
  return <p style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' }}>{zh ? '手动位置会随对话发送给当前 API 服务，可选择不提供。设备时间与时区不代表真实位置。' : 'The selected place is sent to the active API. Choose No location to opt out. Device time and timezone do not prove physical location.'}</p>
}
